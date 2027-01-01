// Night monsters. Each browser spawns and runs a few near its own player and shows the ones
// the other browsers run (deploy/free-play/PROTOCOL.md, "Night monsters"). Only caught ones are
// kept, by the browser that caught them (monster-cage.js).
import * as THREE from 'three';
import { isWithinMeshedView } from '../environmentFrame.js';
import { bombById } from './catalogue.js';
import { weaponById } from './weapons.js';
import { SPRING_ID, STICKY_ID, CAGE_ID, FIRE_CAGE_ID, TRICK_FLOOR_ID } from './trap-blocks.js';
import { MONSTERS, MOOD, VANISH, attackOf, monsterRow, validMonsters } from './monster-kinds.js';
import { MonsterModels } from './monster-models.js';
import { MonsterVictim } from './monster-player.js';
import { CaughtStore, MAX_KEPT, rowsToShare } from './monster-cage.js';
import { TOO_FAR, flingMonster, hurtMonster, scareFolk, spawnSpot, stepMonster } from './monster-brain.js';
import { calm, cannotLeave, frighten } from './monster-morning.js';

const CAP = { plain: 4, fine: 6 }, SILENT = 3, SEND = .2, HEARTBEAT = 1;
const TRAP_HURT = new Map([[SPRING_ID, 2], [STICKY_ID, 1], [TRICK_FLOOR_ID, 1]]);

export class FreeplayMonsters {
  constructor(game) {
    this.game = game; this.models = new MonsterModels(); this.victim = new MonsterVictim(game);
    this.group = new THREE.Group(); this.group.name = 'freeplay-monsters'; game.scene.add(this.group);
    this.own = []; this.others = new Map(); this.clock = 0; this.next = 1; this.wait = 5; this.sendIn = 0; this.folkIn = 0; this.lastSent = '';
    this.moan = 6; this.caught = new CaughtStore(game.connection.auth?.acct); this.restored = false;
  }

  get list() { const all = [...this.own]; for (const o of this.others.values()) all.push(...o.monsters.values()); return all; }

  show(m) {
    m.rig = this.models.acquire(m.kind); m.rig.group.position.copy(m.pos); m.rig.group.rotation.y = m.yaw; this.group.add(m.rig.group); return m;
  }
  gone(m) { m.rig?.group.removeFromParent(); m.rig = null; }

  add(kind, spot) {
    const { h, hw, health } = MONSTERS[kind];
    const m = this.show({
      n: this.next++, kind, monster: true, role: MONSTERS[kind].id, animal: false, pos: new THREE.Vector3(spot.x, spot.y, spot.z),
      vel: { x: 0, y: 0, z: 0 }, yaw: Math.random() * 6, h, hw, health, onGround: true, passGate: true, mood: MOOD.wander, seed: Math.random(),
      think: 0, idle: 0, gloat: 0, stun: 0, recovery: 0, moved: 0, launch: null, path: null, goal: null, fleeing: null, left: 0,
    });
    this.own.push(m); this.puff(m, 10); return m;
  }

  // Put back whatever this player had caught before closing the page or reconnecting.
  restore() {
    this.restored = true;
    for (const [kind, x, y, z, yaw, health] of this.caught.load(this.game.connection.epoch)) {
      Object.assign(this.add(kind, { x, y, z }), { yaw, health, held: true, mood: MOOD.caged });
    }
  }

  puff(m, count) { this.game.activeBlocks.traps.puff(m.pos.x, m.pos.y + .4, m.pos.z, MONSTERS[m.kind].puff, count, 2.4); }

  spawn(dt) {
    const g = this.game, p = g.player.pos;
    if ((this.wait -= dt) > 0) return;
    this.wait = 3;
    if (g.battle?.me || g.sleep.abed) return;
    // Two players side by side share one crowd rather than getting double.
    if (this.list.filter(m => m.mood !== MOOD.caged && Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < TOO_FAR).length >= CAP[g.settings.plain ? 'plain' : 'fine']) return;
    const spot = spawnSpot(g.world, p);
    if (!spot) return;
    if (!this.own.some(m => !m.held)) g.ui.message('👻 Something spooky is creeping about…');
    // Work through every kind in turn, from a random start, so each night has a mixture.
    this.turn = ((this.turn ?? Math.floor(Math.random() * MONSTERS.length)) + 1) % MONSTERS.length;
    this.add(this.turn, spot); this.wait = 7;
  }

  // Everyone a monster may chase: players who have not opted out, then folk and animals. Anybody
  // asleep in a room with a sign is left in peace.
  targets() {
    const g = this.game, found = [];
    if (!this.victim.safe()) found.push({ pos: g.player.pos, want: .6 });
    for (const peer of g.peers.locations()) if (this.others.get(peer.pid)?.safe === false) found.push({ pos: peer, want: .6 });
    for (const m of g.population.allMembers()) if (m.rig && m.pos && !m.spawner && !m.launch && !m.recovery && m.bed?.phase !== 'there' && m.profile?.ageGroup !== 'baby') found.push({ pos: m.pos, want: 1, folk: true });
    return found;
  }

  update(dt) {
    const g = this.game; this.clock += dt;
    if (g.ready && !g.applying) {
      if (!this.restored) this.restore();
      const night = g.sleep.night, p = g.player.pos;
      let kept = 0;
      if (night) this.spawn(dt); else this.wait = 5;
      const targets = this.own.length ? this.targets() : [], peers = g.peers.locations(), people = [p, ...peers];
      this.own = this.own.filter(m => {
        const near = Math.hypot(m.pos.x - p.x, m.pos.z - p.z) < TOO_FAR;
        // Nobody is there to see it, so a caught one simply waits.
        if (m.held && ++kept <= MAX_KEPT && !(near && g.world.isLoaded(m.pos.x, m.pos.z)) && m.mood < MOOD.hiding) return true;
        if (!night || g.battle?.me) frighten(m); else calm(m);
        if (m.fleeing && !m.held && m.mood < MOOD.hiding) {
          // Out of everyone's sight it has got away. One that could not get away waits there.
          const loaded = g.world.isLoaded(m.pos.x, m.pos.z);
          const seen = near && isWithinMeshedView(g.world, Math.floor(m.pos.x), Math.floor(m.pos.z), p, 0) || peers.some(o => Math.hypot(m.pos.x - o.x, m.pos.z - o.z) < TOO_FAR);
          if (!seen && !cannotLeave(m)) { this.gone(m); return false; }
          if (!seen || !loaded) return true;
        }
        const stays = stepMonster(g, m, dt, targets, people) && (near || !!m.fleeing);
        if (!stays) this.gone(m);
        return stays;
      });
      if ((this.folkIn -= dt) <= 0) { this.folkIn = .4; scareFolk(g, this.list, this.clock); }
      this.caught.save(g.connection.epoch, this.own, dt); this.share(dt);
    }
    this.follow(dt);
    const all = this.list;
    for (const m of all) this.pose(m, dt);
    this.victim.update(dt, all); this.victim.camera(); this.noise(dt, all);
  }

  share(dt) {
    if ((this.sendIn -= dt) > 0) return;
    this.sendIn = SEND;
    const c = this.game.connection, safe = this.victim.safe(), rows = rowsToShare(this.own, [this.game.player.pos, ...this.game.peers.locations()]).map(monsterRow);
    // Keep saying hello when nothing moves: the server only tells us about others if we do.
    const news = JSON.stringify([safe, rows, c.epoch]);
    if (news === this.lastSent && this.clock - this.sentAt < HEARTBEAT) return;
    if (c.monsters(safe, rows)) { this.lastSent = news; this.sentAt = this.clock; }
  }

  receive(value) {
    if (!validMonsters(value) || value.pid === 'a' + this.game.connection.auth.acct) return;
    let other = this.others.get(value.pid);
    if (!other) { if (this.others.size >= 16) return; this.others.set(value.pid, other = { monsters: new Map() }); }
    other.safe = value.safe; other.at = this.clock;
    const seen = new Set();
    for (const [n, kind, x, y, z, yaw, mood] of value.rows) {
      seen.add(n);
      let m = other.monsters.get(n);
      if (m && m.kind !== kind) { this.gone(m); m = null; }
      if (!m) other.monsters.set(n, m = this.show({ n, kind, pos: new THREE.Vector3(x, y, z), to: new THREE.Vector3(), yaw, seed: n * .37 % 1, moved: 0, mood, left: VANISH }));
      if (m.mood !== mood) m.left = VANISH;
      m.to.set(x, y, z); m.toYaw = yaw; m.mood = mood;
    }
    for (const [n, m] of other.monsters) if (!seen.has(n)) { this.gone(m); other.monsters.delete(n); }
  }

  follow(dt) {
    for (const [pid, other] of this.others) {
      if (this.clock - other.at > SILENT) { for (const m of other.monsters.values()) this.gone(m); this.others.delete(pid); continue; }
      for (const m of other.monsters.values()) {
        const x = m.pos.x, z = m.pos.z, t = Math.min(1, dt * 9);
        if (m.pos.distanceTo(m.to) > 12) m.pos.copy(m.to); else m.pos.lerp(m.to, t);
        m.moved += Math.hypot(m.pos.x - x, m.pos.z - z);
        m.yaw += Math.atan2(Math.sin(m.toYaw - m.yaw), Math.cos(m.toYaw - m.yaw)) * t;
        if (m.mood >= MOOD.hiding) m.left = Math.max(0, m.left - dt);
      }
    }
  }

  pose(m, dt) {
    const { group, inner, legs } = m.rig, kind = MONSTERS[m.kind], beat = this.clock * 6 + m.seed * 9, calm = this.game.settings.reducedMotion;
    group.visible = isWithinMeshedView(this.game.world, Math.floor(m.pos.x), Math.floor(m.pos.z), this.game.player.pos, 16);
    const moving = m.moved > (m.wasMoved ?? 0) + .0005; m.wasMoved = m.moved;
    group.position.copy(m.pos); group.rotation.y = m.yaw;
    const step = moving ? Math.sin(m.moved * 4.2) : 0;
    legs.forEach((leg, i) => { leg.rotation.x = step * .7 * (i % 2 ? 1 : -1); });
    inner.position.y = kind.floats ? .22 + Math.sin(beat * .4) * .1 : kind.hops && moving ? Math.abs(step) * .45 : moving ? Math.abs(step) * .06 : 0;
    // A wobble when hurt or stuck, a cackle after catching somebody.
    const shaken = m.mood === MOOD.hurt || m.mood === MOOD.caged || m.recovery > 0;
    inner.rotation.z = calm ? 0 : m.launch ? m.launch.age * 9 : shaken ? Math.sin(beat * 3) * .16 : kind.floats ? Math.sin(beat * .3) * .08 : step * .05;
    inner.rotation.x = m.gloat ? -.15 + Math.sin(beat * 3) * .08 : 0;
    let size = 1;
    if (m.mood >= MOOD.hiding) {
      size = Math.max(.02, m.left / VANISH);
      if (!m.said) {
        m.said = true; this.puff(m, m.mood === MOOD.beaten ? 22 : 10);
        if (m.mood === MOOD.beaten && this.distance(m) < 40) { this.game.ui.message('🎉 ' + kind.beaten); this.game.activeBlocks._beep(700, 90, .4, .1, 'triangle'); }
      }
    }
    inner.scale.set(size * (shaken ? 1.08 : 1), size, size * (shaken ? 1.08 : 1));
  }

  distance(m) { const p = this.game.player.pos; return Math.hypot(m.pos.x - p.x, m.pos.y - p.y, m.pos.z - p.z); }

  // A moan now and then from whatever is nearest, quieter with distance.
  noise(dt, all) {
    if ((this.moan -= dt) > 0) return;
    this.moan = 4 + Math.random() * 5;
    const near = all.filter(m => m.mood < MOOD.hiding).map(m => [this.distance(m), m]).sort((a, b) => a[0] - b[0])[0];
    if (!near || near[0] > 24 || this.game.sleep.abed) return;
    const [f0, f1, long, type] = [[150, 70, .5, 'sawtooth'], [95, 55, .7, 'sawtooth'], [900, 500, .12, 'square'], [240, 520, .35, 'triangle'], [80, 48, .8, 'sine'], [420, 250, 1, 'sine']][near[1].kind];
    this.game.activeBlocks._beep(f0, f1, long, .07 * (1 - near[0] / 26), type);
  }

  // The monster under the crosshair, as a block to shoot at. Shots would otherwise pass it by.
  aim(origin, dir, range) {
    let best = null, nearest = range;
    for (const m of this.list) {
      if (m.mood >= MOOD.hiding || !m.rig.group.visible) continue;
      const { h, hw } = MONSTERS[m.kind], x = m.pos.x - origin.x, y = m.pos.y + h / 2 - origin.y, z = m.pos.z - origin.z;
      const t = x * dir.x + y * dir.y + z * dir.z;
      if (t < .3 || t >= nearest) continue;
      if (Math.hypot(dir.x * t - x, dir.z * t - z) < hw + .35 && Math.abs(dir.y * t - y) < h / 2 + .3) { nearest = t; best = m; }
    }
    if (!best) return null;
    return { x: Math.floor(best.pos.x), y: Math.max(0, Math.min(62, Math.floor(best.pos.y + .05) - 1)), z: Math.floor(best.pos.z), face: [0, 1, 0], distance: nearest };
  }

  // Every browser sees each saved shot or blast; the one running a monster decides if it hurt.
  struck(transfer) {
    const attack = !transfer.snapshot && attackOf(transfer, bombById(transfer.bomb), weaponById(transfer.weapon));
    if (!attack) return;
    const [cx, cy, cz] = transfer.center, from = { x: cx + .5, y: cy, z: cz + .5 };
    for (const m of this.own) {
      if (Math.hypot(m.pos.x - from.x, m.pos.z - from.z) > attack.reach || Math.abs(m.pos.y - cy) > attack.reach + 1) continue;
      if (!hurtMonster(m, attack.hurt) && m.mood < MOOD.hiding && attack.reach > 5) flingMonster(this.game.world, m, from, attack.reach);
    }
  }

  // Called by trap-folk.js once a trap has caught one of ours.
  trapped(m, id) {
    const { name } = MONSTERS[m.kind];
    m.path = m.goal = null;
    this.game.ui.message(id === FIRE_CAGE_ID ? `🔥 Got it! The ${name} is on fire in a fire cage!` : id === CAGE_ID ? `🪤 Got it! The ${name} is stuck in a cage!` : `🪤 The ${name} set off a trap!`);
    if (TRAP_HURT.has(id)) hurtMonster(m, TRAP_HURT.get(id));
  }

  clear() {
    this.restored = false;
    for (const m of this.list) this.gone(m);
    this.own = []; this.others.clear(); this.wait = 5; this.victim.clear();
  }
  stats() {
    return { hearts: this.victim.hearts, safe: this.victim.safe(), own: this.own.length,
      list: this.list.map(m => ({ kind: MONSTERS[m.kind].id, mood: m.mood, x: m.pos.x, y: m.pos.y, z: m.pos.z, mine: !!m.monster })) };
  }
  dispose() { this.clear(); this.victim.dispose(); this.group.removeFromParent(); this.models.dispose(); }
}
