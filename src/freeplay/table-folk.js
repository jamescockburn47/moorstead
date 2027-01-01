// At breakfast, dinner and supper villagers come to any table with food on it: they walk over, sit on free chairs (or stand
// round if there are few), and stay for the party (table-party.js) until the food has gone or
// the meal is over. Anybody a player serves as a waiter may eat at any time.
// Folk walk separately in every browser, so only the browser whose player is nearest changes
// the shared world: eating food up, and putting down a pie or cake somebody has brought.
import { mealAt, nextMeal } from './day-clock.js';
import { npcRoleById } from './npc-catalogue.js';
import { findVoxelPath, isStandable } from './npc-pathfind.js';
import { TABLE_ID, foodById } from './table-blocks.js';
import { findTables, cellKey } from './table-plan.js';
import { TableParty } from './table-party.js';
import { Talk } from './table-talk.js';
import { walkPath } from './path-walk.js';
import { TableWaiter } from './table-waiter.js';
import { TableStaff } from './table-staff.js';
import { poseDiner, resetDiner } from './table-props.js';

const TABLE_RANGE = 48; // from the player: nobody tucks in unseen across the moor
const COME_RANGE = 24, SEAT_RANGE = 16, LOOK = .5, WALK_LIMIT = 40, MAX_BROUGHT = 2, BRING_CHANCE = .35;
const TREATS = [243, 245]; // a pie or a cake
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class FreeplayTableFolk {
  constructor(game, random = Math.random) { this.game = game; this.random = random; this.talk = new Talk(random); this.parties = []; this.clock = 0; this.look = 0; this.eaten = 0; this.brought = 0; this.waiter = new TableWaiter(this); this.staff = new TableStaff(this); }

  time() { return this.game.connection.dayClock.total() % 1; }
  // Who may be at a table just now: everybody at mealtimes, otherwise only a waiter's customers.
  welcome(m) { return !!mealAt(this.time()) || this.waiter.orders.has(m) || m.servedUntil > this.clock; }
  // The meal is over: back to the village, or to bed. Customers stay to finish.
  mealOver(party) {
    const going = [...party.guests.keys()].filter(m => !this.welcome(m));
    if (!going.length) return false;
    if (going.length === party.guests.size) { this.goHome(party); return true; }
    for (const m of going) this.leave(m, { rest: 2 });
    return false;
  }
  // Somebody has put food out between meals: say when it will be eaten, so it does not look broken.
  noticeFood(pos) {
    const close = this.parties.filter(p => flat(p, pos) < 7).reduce((sum, p) => sum + p.foods.length, 0), more = close > (this.foodBy ?? close);
    this.foodBy = close;
    if (!more || mealAt(this.time()) || this.noticeRest > this.clock) return;
    this.noticeRest = this.clock + 45; const { name, when } = nextMeal(this.time());
    this.announce(`🍽️ Villagers will come for ${name} ${when}.`);
  }

  // Grown-ups and children. Babies come along in somebody's arms, and riders stay on their ponies.
  // Somebody the player is talking to can still be asked to sit down.
  invited(m, asked = false) {
    return m.rig && m.pos && !m.dining && !m.serving && !m.bed && !m.animal && !m.spawner && !m.launch && !m.recovery && (asked || !m.talking) && !(m.huffTimer > 0)
      && m.profile?.ageGroup !== 'baby' && !npcRoleById(m.role)?.mounted && m.rig.legs.length >= 4 && !(m.tableRest > this.clock);
  }
  people() { const g = this.game; return [{ name: g.player.name, x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z }, ...(g.peers?.locations?.() || [])]; }
  playerOn(place) { return this.people().some(p => flat(p, place) < .5 && Math.abs(p.y - place.y) < 1); }
  playersAt(party) { return this.people().filter(p => [...party.places.values()].some(place => place.seat && flat(p, place) < .2 && Math.abs(p.y - place.y) < .2)).map(p => p.name); }
  nearest(party) { const g = this.game, mine = flat(g.player.pos, party); return (g.peers?.locations?.() || []).every(p => flat(p, party) >= mine); }

  lookAround(pos) {
    const found = findTables(this.game.world, pos, TABLE_RANGE, [...this.parties, ...this.staff.sites]), kept = [];
    for (const party of this.parties) {
      // Tables can be joined, cut in two or taken away in the middle of a meal.
      const at = found.findIndex(table => [...party.cells.keys()].some(k => table.cells.has(k)));
      if (at < 0 || flat(pos, party) > TABLE_RANGE + 12) { this.end(party); continue; }
      party.set(found.splice(at, 1)[0]); kept.push(party);
    }
    this.parties = kept;
    for (const table of found) if (table.foods.length || this.staff.covers(table)) this.parties.push(new TableParty(this, table));
  }

  // One more villager sets off: the nearest to any table with food and room.
  invite() {
    if (!mealAt(this.time())) return;
    let best = null;
    const meal = this.staff.meal(), folk = this.game.population.allMembers().filter(m => this.invited(m) && !(m.job && this.staff.siteOf(m)));
    for (const party of this.parties) {
      // With a waiter at work the table can be bare, but everybody gets one sitting a meal, on a chair.
      const bare = !party.foods.length;
      if (bare && !this.staff.covers(party)) continue;
      const free = this.free(party).filter(place => place.seat || !bare);
      if (free.length) for (const m of folk) { if (bare && m.fed === meal) continue; const d = flat(m.pos, party); if (d < COME_RANGE && Math.abs(m.pos.y - party.y) < 12 && (!best || d < best.d)) best = { m, party, free, d }; }
    }
    if (!best) return;
    const { m, party, free } = best, chosen = this.route(m, free, this.staff.covers(party) && this.staff.siteAt(party));
    if (!chosen) { m.tableRest = this.clock + 15; return; } // no way there just now
    this.join(m, party, chosen, party.foods.length ? 'heading for the food on the table!' : 'off to the restaurant for a meal');
    if (party.foods.length && party.brought < MAX_BROUGHT && party.clear.length && !this.waiter.waiting(party).length && this.random() < BRING_CHANCE) { party.brought++; m.dining.carry = TREATS[Math.floor(this.random() * 2)]; }
  }
  free(party) { const taken = new Set(party.guests.values()); return [...party.places.values()].filter(place => !taken.has(place.key) && !this.playerOn(place)); }
  join(m, party, chosen, doing) {
    m.goal = m.path = m.partner = m.routeQueue = null; m.state = 'pause'; m.timer = 1;
    party.guests.set(m, chosen.place.key);
    m.dining = { party, phase: 'walk', path: chosen.path, left: WALK_LIMIT + chosen.path.length / 2, act: null, t: 0, carry: null, spot: { ...m.pos }, still: 0 };
    m.currentActivity = doing;
  }
  // Shows one villager to the nearest table with a free place, even if there is no food on it yet.
  seat(m) {
    if (m.dining) return true;
    if (m.bed) this.game.bedtime.leave(m); // up again, if somebody asks
    if (!this.invited(m, true)) return false;
    const cells = new Map([...this.game.world.overrides.find(TABLE_ID)].filter(([x, y, z]) => Math.hypot(x - m.pos.x, z - m.pos.z) < SEAT_RANGE && Math.abs(y - m.pos.y) < 4).map(at => [cellKey(...at), at]));
    const tables = findTables(this.game.world, m.pos, 0, [{ cells }]).sort((a, b) => flat(a, m.pos) - flat(b, m.pos)).slice(0, 3);
    for (const table of tables) {
      const known = this.parties.find(p => [...p.cells.keys()].some(k => table.cells.has(k))), free = this.free(known || { ...table, guests: new Map() });
      const chosen = free.length && this.route(m, free);
      if (!chosen) continue;
      const party = known || new TableParty(this, table);
      if (!known) this.parties.push(party);
      this.join(m, party, chosen, 'finding a seat at the table');
      return true;
    }
    return false;
  }
  route(m, free, site = null) {
    const places = free.sort((a, b) => b.seat - a.seat || flat(a, m.pos) - flat(b, m.pos)).slice(0, 2);
    if (site && Math.abs(m.pos.y - site.at[1]) >= 3) { // up or down the stairs to a restaurant
      for (const place of places) { const path = this.staff.wayIn(site, m.pos, place.ways[0]); if (path) return { place, path }; }
      return null;
    }
    for (const place of places) for (const way of place.ways.slice().sort((a, b) => flat(a, m.pos) - flat(b, m.pos))) {
      const path = findVoxelPath(this.game.world, m.pos, way, { allowDoors: true, maxNodes: 900 }), end = path?.at(-1);
      if (end && flat(end, way) < .1) return { place, path };
      if (flat(m.pos, way) > 3) break; // far off, the other sides of the same chair are no easier
    }
    return null;
  }

  // Said a moment later, once the "saved" message for the same change has been and gone.
  announce(text) { this.news = { text, left: 1 }; }

  // Runs before everybody walks.
  update(dt, pos) {
    this.clock += dt;
    if (this.news && (this.news.left -= dt) <= 0) { this.game.ui.message(this.news.text); this.news = null; }
    if ((this.look -= dt) <= 0) { this.look = LOOK; if (!this.game.applying) { this.lookAround(pos); this.noticeFood(pos); } this.invite(); }
    this.waiter.update(dt); this.staff.update(dt, pos);
    for (const party of [...this.parties]) {
      if (this.mealOver(party)) continue;
      for (const [m, key] of [...party.guests]) {
        const place = party.places.get(key);
        if (!m.rig || m.launch) this.leave(m, { rest: 8, stand: false });
        else if (!place || m.dining.phase === 'walk' && !party.foods.length && !this.waiter.orders.has(m) && !this.staff.covers(party)) this.leave(m, { rest: 2 });
        else if (place.seat && this.playerOn(place)) { if (m.dining.phase === 'there') party.say(m, this.talk.say('swap', {}), 'smile'); this.leave(m, { rest: 1 }); }
      }
      party.update(dt);
    }
  }

  // True while the table is looking after this villager, so nothing else should move them.
  step(m, dt) {
    const d = m.dining;
    if (!d) return this.staff.step(m, dt);
    // A monster, a trap, hurt feelings or a player's request all come before food.
    if (m.recovery > 0 || m.huffTimer > 0 || m.goal) { this.leave(m, { rest: 15 }); return false; }
    const place = d.party.places.get(d.party.guests.get(m));
    if (!place) { this.leave(m, { rest: 2 }); return false; }
    d.t += dt;
    if (d.phase === 'walk') return this.walk(m, d, dt);
    m.pos.x += (place.x - m.pos.x) * Math.min(1, dt * 9); m.pos.z += (place.z - m.pos.z) * Math.min(1, dt * 9); m.pos.y += (place.y - m.pos.y) * Math.min(1, dt * 9);
    m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true;
    // Face the table, leaning round towards whoever is talking.
    const home = Math.atan2(place.face.x, place.face.z), other = d.party.speaker;
    let turn = 0;
    if (other && other !== m && other.pos && !d.act) { turn = Math.atan2(other.pos.x - m.pos.x, other.pos.z - m.pos.z) - home; turn = Math.max(-.4, Math.min(.4, Math.atan2(Math.sin(turn), Math.cos(turn)))); }
    const gap = home + turn - m.yaw; m.yaw += Math.atan2(Math.sin(gap), Math.cos(gap)) * Math.min(1, dt * 5);
    return true;
  }
  walk(m, d, dt) {
    if (m.talking) return false; // stop and chat to the player, then carry on
    const went = walkPath(this.game, m, d, dt);
    if (went === 'there') this.arrive(m, d);
    else if (went === 'stuck') { this.leave(m, { rest: 12 }); return false; }
    return true;
  }
  arrive(m, d) {
    const { party } = d, food = d.carry && foodById(d.carry), facts = party.facts();
    d.phase = 'there'; d.t = 0; d.carry = null;
    const waits = this.waiter.orders.has(m);
    if (!waits) m.currentActivity = `having ${facts.food || 'a sit-down'} and tea at the table with friends`;
    if (food) { party.say(m, this.talk.say('bring', { food: food.name.toLowerCase() }), 'smile'); this.putDown(party, m, food); }
    else if (!party.round || this.random() < .4) party.say(m, this.talk.say('arrive', facts), 'smile');
    party.sound(300, 180, .08, .06, 'triangle');
  }
  // Shared changes wait their turn with the traps', and only one browser makes them.
  change(party, run) { if (!this.game.battle?.me && this.nearest(party)) this.game.activeBlocks?.traps.queue(0, run); }
  putDown(party, m, food) {
    const g = this.game, spot = () => party.clear.slice().sort((a, b) => Math.hypot(a[0] + .5 - m.pos.x, a[2] + .5 - m.pos.z) - Math.hypot(b[0] + .5 - m.pos.x, b[2] + .5 - m.pos.z))
      .find(([x, y, z]) => g.world.getBlock(x, y, z) === 0 && g.world.getBlock(x, y - 1, z) === TABLE_ID);
    this.change(party, () => {
      const at = spot();
      if (!at) return true;
      if (!g.send('edit', { edits: [[...at, food.id]] })) return false;
      this.brought++; this.announce(`${m.name || 'A villager'} brought a ${food.name.toLowerCase()} to share!`);
      return true;
    });
  }
  eatUp(party, { x, y, z, food }, m) {
    const g = this.game;
    this.change(party, () => {
      if (g.world.getBlock(x, y, z) !== food.id) return true; // somebody else had it
      if (!g.send('edit', { edits: [[x, y, z, 0]] })) return false;
      this.eaten++; this.announce(`😋 ${m?.name || 'The villagers'} and friends ate the ${food.name.toLowerCase()}!`);
      return true;
    });
  }
  // Two of them chat in their own words, if the village brain is awake. False if it is busy.
  natter(party, all) {
    const chat = this.game.npcChat;
    if (!chat?.banter || all.length < 2 || chat.banterBusy || Date.now() < chat.brainFailedUntil || party.near() > 22 || !party.foods.length) return false;
    const a = all[party.turn++ % all.length], b = all[party.turn % all.length], { food, player } = party.facts();
    const scene = `You are sitting next to ${b.name || 'a friend'} at a table, sharing ${food} and a pot of tea. ${player} laid the table.`;
    party.start('natter', all); party.round.beats = [[22]];
    const round = party.round;
    chat.banter(a, b, scene).catch(() => {}).finally(() => { if (party.round === round) round.beats = [[round.t + 3]]; });
    return true;
  }

  leave(m, { rest = 0, stand = true } = {}) {
    const d = m.dining;
    if (!d) return;
    const place = d.party.places.get(d.party.guests.get(m));
    d.party.guests.delete(m); d.party.top.clearMug(m); d.party.top.clearDish(m); m.dining = null; m.served = null; m.servedUntil = 0; m.tableRest = this.clock + rest; m.socialCool = 6;
    if (d.party.speaker === m) d.party.speaker = null;
    resetDiner(m.rig);
    if (stand && d.phase === 'there') {
      const way = place?.ways.find(w => isStandable(this.game.world, Math.floor(w.x), w.y, Math.floor(w.z)));
      if (way) { m.pos.x = way.x; m.pos.y = way.y; m.pos.z = way.z; }
    }
    if (!m.goal && !m.launch) { m.state = 'pause'; m.timer = .5 + this.random(); m.currentActivity = 'off for a stroll after tea'; }
  }
  goHome(party) {
    const all = [...party.guests.keys()];
    party.say(all[0], this.talk.say('bye', {}), 'smile');
    for (const m of all) this.leave(m, { rest: 2 });
    this.end(party); this.parties = this.parties.filter(p => p !== party);
  }
  end(party) { for (const m of [...party.guests.keys()]) this.leave(m, { rest: 1 }); party.dispose(); }

  // After the ordinary walking pose, so sitting and holding things win.
  pose(m) { const d = m.dining; this.staff.pose(m); if (d) poseDiner(m.rig, { seat: d.phase === 'there' && d.party.places.get(d.party.guests.get(m))?.seat, act: d.phase === 'there' ? d.act || (this.staff.dishes.has(m) ? 'eat' : null) : null, t: d.t, carry: d.carry }); }

  stats() {
    return { staff: this.staff.stats(), orders: [...this.waiter.orders].map(([m, o]) => ({ name: m.name, food: o.food })), eaten: this.eaten, brought: this.brought, tables: this.parties.map(p => ({ foods: p.foods.length, places: p.places.size, mugs: p.top.mugs.size, round: p.round?.kind || null, said: p.said || null,
      guests: [...p.guests].map(([m, key]) => ({ name: m.name, at: key, phase: m.dining.phase, act: m.dining.act, carry: m.dining.carry, x: m.pos.x, y: m.pos.y, z: m.pos.z })) })) };
  }
  clear() { for (const party of this.parties) this.end(party); this.parties = []; this.waiter.orders.clear(); this.staff.clear(); }
}
