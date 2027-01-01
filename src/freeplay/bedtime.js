// At night villagers go to a room with a sign on it, lie down and sleep until morning. A
// villager's name on the sign makes it their own room; any other words let anybody in.
// Folk walk separately in every browser, and sleeping changes nothing in the shared world.
import { isNightAt } from './day-clock.js';
import { npcRoleById } from './npc-catalogue.js';
import { findVoxelPath, isStandable } from './npc-pathfind.js';
import { SIGN_ID } from './sign-block.js';
import { findRoom, findBeds, namedOn, keepsOut, cellKey } from './bedrooms.js';
import { walkPath } from './path-walk.js';
import { hold, resetDiner } from './table-props.js';

const SIGN_RANGE = 80, OWN_RANGE = 80, ANY_RANGE = 32, NAME_RANGE = 96; // blocks
const SCAN = .2, PICK = .4, WALK_LIMIT = 120, LEGS = 10;
const GOODNIGHT = ['Night night!', 'Ooh, I’m ready for my bed!', 'Sleep tight!', 'What a day! Goodnight!', 'Don’t let the boggarts bite!'];
const MORNING = ['Good morning!', 'What a lovely sleep!', 'Is it morning already?', 'I dreamt about pie!', 'Up with the lark!'];
const SNORES = ['Zzz…', 'Zzzzz…', 'Snoooore…', 'Zzz… pie… zzz…', 'Honk… shoo…'];
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class FreeplayBedtime {
  constructor(game, random = Math.random) { this.game = game; this.random = random; this.clear(); }
  clear() {
    for (const m of this.sleepers?.() || []) this.leave(m);
    this.signs = new Map(); this.queue = []; this.rooms = []; this.clock = 0; this.scanIn = 0; this.pickIn = 0; this.hush = 0;
  }
  night() { return isNightAt(this.game.connection.dayClock.total() % 1); }
  folk() { return this.game.population.allMembers().filter(m => !m.animal && !m.spawner && m.profile?.ageGroup !== 'baby'); }
  sleepers() { return this.game.population?.allMembers().filter(m => m.bed) || []; }
  say(list) { return list[Math.floor(this.random() * list.length)]; }

  // One sign at a time, round and round, so a big town never holds the game up.
  scan(pos) {
    const { world } = this.game;
    if (!this.queue.length) {
      const near = [...world.overrides.find(SIGN_ID)].filter(([x, , z]) => Math.hypot(x - pos.x, z - pos.z) < SIGN_RANGE), keys = new Set(near.map(at => cellKey(...at)));
      for (const key of this.signs.keys()) if (!keys.has(key)) this.signs.delete(key);
      this.queue = near;
    }
    const at = this.queue.shift();
    if (at) { const [x, y, z] = at, room = findRoom(world, { x, y, z }); if (room !== undefined) this.signs.set(cellKey(x, y, z), room); }
    this.sortRooms();
  }
  // Rooms with everything their signs say. A name on any of them beats the other words.
  sortRooms() {
    const rooms = new Map(), folk = this.folk();
    for (const [key, found] of this.signs) {
      if (!found) continue;
      if (!rooms.has(found.id)) rooms.set(found.id, { ...found, texts: [], owners: new Set() });
      rooms.get(found.id).texts.push(this.game.signs?.words.get(key)?.text || '');
    }
    for (const room of rooms.values()) room.middle = [...room.cells.values()].reduce((sum, [x, y, z], i, all) => ({ x: sum.x + (x + .5) / all.length, y: sum.y + y / all.length, z: sum.z + (z + .5) / all.length }), { x: 0, y: 0, z: 0 });
    this.rooms = [...rooms.values()].filter(room => {
      const near = folk.filter(m => flat(m.pos || m.home, room.middle) < NAME_RANGE);
      for (const text of room.texts) for (const m of namedOn(text, near)) room.owners.add(m);
      // Nobody beds down in a restaurant, or where a sign says to keep out, unless it is theirs.
      return room.owners.size || !room.table && !room.texts.some(keepsOut);
    });
  }
  welcome(room, m) { return !room.owners.size || room.owners.has(m); }
  roomOf(m) { return this.rooms.find(room => room.cells.has(m.bed.spot.keys[0])); }

  sleepy(m) {
    if (m.talking) { m.bedRest = this.clock + 25; return false; } // time to do what the player asked
    return m.rig && m.pos && !m.bed && !m.dining && !m.launch && !m.recovery && !(m.huffTimer > 0) && !(m.bedRest > this.clock)
      && !npcRoleById(m.role)?.mounted && m.rig.legs.length >= 4 && !this.peckish(m);
  }
  // Food on a table, or a meal they have ordered, still comes before bed.
  peckish(m) {
    const tables = this.game.tableFolk;
    return !!tables && (tables.waiter.orders.has(m) || tables.invited(m) && tables.parties.some(p => p.foods.length && flat(p, m.pos) < 24 && tables.free(p).length));
  }
  ownRoomReady(m, free) { return !this.roomOf(m)?.owners.has(m) && this.rooms.some(r => r.owners.has(m) && free.get(r).length && flat(r.middle, m.pos) < OWN_RANGE && !(m.noWay?.get(r.id) > this.clock)); }
  // One more villager sets off: their own room first, otherwise the nearest with space.
  pick() {
    const taken = new Set(this.sleepers().flatMap(m => m.bed.spot.keys)), free = new Map(this.rooms.map(room => [room, findBeds(this.game.world, room, taken)]));
    let best = null;
    for (const m of this.folk()) {
      if (!this.sleepy(m) && !(m.bed && this.ownRoomReady(m, free))) continue;
      for (const room of this.rooms) {
        const own = room.owners.has(m), d = flat(room.middle, m.pos);
        if (!this.welcome(room, m) || !free.get(room).length || d > (own ? OWN_RANGE : ANY_RANGE) || m.noWay?.get(room.id) > this.clock) continue;
        const score = d - (own ? 1000 : 0);
        if (!best || score < best.score) best = { m, room, score };
      }
    }
    if (!best) return;
    const { m, room } = best;
    if (m.bed) this.leave(m); // somebody has just given them a room of their own
    const spot = free.get(room)[0], path = this.route(m, room, spot);
    if (!path) { (m.noWay ||= new Map()).set(room.id, this.clock + 25); return; } // no way there just now
    m.goal = m.path = m.partner = m.routeQueue = null; m.state = 'pause'; m.timer = 1;
    m.bed = { spot, phase: 'walk', legs: LEGS, snore: 4 + this.random() * 8, lag: this.random() * 5,
      trip: { path, left: WALK_LIMIT, spot: { ...m.pos }, still: 0 } };
    m.currentActivity = room.owners.has(m) ? 'off to bed in their own room' : 'off to bed';
  }
  // Straight to the bed if there is a way, otherwise as far as the door, a stretch at a time.
  route(m, room, spot) {
    const { world } = this.game, go = to => findVoxelPath(world, m.pos, to, { allowDoors: true, maxNodes: 1200 }), reaches = (path, to) => path?.length && flat(path.at(-1), to) < .1;
    const direct = flat(m.pos, spot.way) < 30 ? go(spot.way) : null;
    if (reaches(direct, spot.way)) return direct;
    for (const door of room.doors.slice().sort((a, b) => flat(a, m.pos) - flat(b, m.pos)).slice(0, 2)) {
      const path = flat(door, m.pos) > .8 ? go(door) : null;
      if (path && (reaches(path, door) || flat(path.at(-1), door) < flat(m.pos, door) - 4)) return path;
    }
    return null;
  }

  // Runs before everybody walks.
  update(dt, pos) {
    this.clock += dt; this.hush -= dt;
    const night = this.night(), abed = this.sleepers();
    if (!night && !abed.length) return;
    if (night && !this.game.applying && (this.scanIn -= dt) <= 0) { this.scanIn = SCAN; this.scan(pos); }
    for (const m of abed) {
      const d = m.bed;
      if (!m.rig) m.bed = null; // too far off to draw
      else if (m.launch) this.leave(m, 8);
      else if (!night) { if (d.phase === 'walk' || (d.lag -= dt) <= 0) this.wake(m); }
      else { const room = this.roomOf(m); if (!room || !this.welcome(room, m)) this.leave(m, 2); else if (d.phase === 'there') this.snore(m, d, dt); }
    }
    if (night && (this.pickIn -= dt) <= 0) { this.pickIn = PICK; this.pick(); }
  }
  snore(m, d, dt) {
    if (m.talking || (d.snore -= dt) > 0) return;
    d.snore = 9 + this.random() * 9;
    if (this.hush <= 0) { this.hush = 2; this.murmur(m, this.say(SNORES), 3); }
  }
  // Said lying down, so the words sit just above the pillow.
  murmur(m, text, seconds) {
    if (flat(this.game.player.pos, m.pos) > 20) return;
    const chat = this.game.npcChat; chat?.speak(m, text, seconds);
    const bubble = m.bed?.spot.lie && chat?.bubbles?.get(m.id); if (bubble) bubble.sprite.position.y = 1.35;
  }
  wake(m) {
    const slept = m.bed.phase === 'there';
    this.leave(m); m.currentActivity = slept ? 'just up after a good night’s sleep' : 'out and about';
    if (slept) { m.expression = 'smile'; m.exprTimer = 6; if (this.hush <= 0) { this.hush = 1; this.murmur(m, this.say(MORNING), 4); } }
  }

  // True while bedtime is looking after this villager, so nothing else should move them.
  step(m, dt) {
    const d = m.bed;
    if (!d) return false;
    // A trap, hurt feelings, running from a monster or a player's request all come before sleep.
    if (m.recovery > 0 || m.huffTimer > 0 || m.goal) { this.leave(m, d.phase === 'walk' ? 6 : 30); return false; }
    if (d.phase === 'walk') {
      if (m.talking) return false; // stop and chat to the player, then carry on
      const went = walkPath(this.game, m, d.trip, dt);
      if (went === 'going') return true;
      if (went === 'there') {
        if (flat(m.pos, d.spot.way) < .6 && Math.abs(m.pos.y - d.spot.y) < 1) { this.lieDown(m, d); return true; }
        const room = this.roomOf(m), path = room && --d.legs > 0 && this.route(m, room, d.spot);
        if (path) { d.trip.path = path; return true; }
        if (room) (m.noWay ||= new Map()).set(room.id, this.clock + 25);
      }
      this.leave(m, 10); return false;
    }
    const pull = Math.min(1, dt * 7), turn = d.spot.yaw - m.yaw;
    m.pos.x += (d.spot.x - m.pos.x) * pull; m.pos.y += (d.spot.y - m.pos.y) * pull; m.pos.z += (d.spot.z - m.pos.z) * pull;
    m.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * pull;
    m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true;
    return true;
  }
  lieDown(m, d) {
    d.phase = 'there'; m.currentActivity = 'tucked up in bed, half asleep';
    if (this.hush <= 0) { this.hush = 1.5; this.murmur(m, this.say(GOODNIGHT), 3); }
  }
  leave(m, rest = 0) {
    const d = m.bed;
    if (!d) return;
    m.bed = null; m.bedRest = this.clock + rest; m.socialCool = 6;
    resetDiner(m.rig);
    if (m.rig?.inner) { m.rig.inner.rotation.set(0, 0, 0); m.rig.inner.position.set(0, 0, 0); }
    if (d.phase === 'there' && !m.launch) {
      const { x, y, z } = d.spot.way;
      if (isStandable(this.game.world, Math.floor(x), y, Math.floor(z))) { m.pos.x = x; m.pos.y = y; m.pos.z = z; }
    }
    if (!m.goal && !m.launch) { m.state = 'pause'; m.timer = .5 + this.random() * 2; }
  }

  // After the ordinary walking pose: flat on their back on a mattress, under a blanket.
  pose(m) {
    const d = m.bed, inner = m.rig?.inner;
    if (d?.phase !== 'there' || !d.spot.lie || !inner) return;
    const size = m.rig.scale || 1;
    inner.rotation.set(-Math.PI / 2, 0, 0); inner.position.set(0, .24 * size, .8 * size);
    hold(m.rig, 'bed');
  }

  stats() {
    return { rooms: this.rooms.map(r => ({ cells: r.cells.size, owners: [...r.owners].map(m => m.name), texts: r.texts })),
      folk: this.sleepers().map(m => ({ name: m.name, phase: m.bed.phase, x: m.pos.x, y: m.pos.y, z: m.pos.z, beds: m.bed.spot.keys })) };
  }
}
