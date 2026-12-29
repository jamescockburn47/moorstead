// Villagers and animals set traps off too. Folk walk separately in every browser, so being
// flung or stuck stays local, while anything that changes the shared world is sent only by
// the browser whose player is nearest: two players watching never doubles a blast or a flock.
import { TNT_ID, FUSE_ID } from './fuse-block.js';
import { nearbySurface } from './population-ground.js';
import { TRICK_FLOOR_ID, SPRING_ID, STICKY_ID, CAGE_ID, SHEEP_ID, FIRE_CAGE_ID } from './trap-blocks.js';
import { trapsUnderfoot, planCage, barsOf, TNT_DELAY, STICKY_SECONDS, JOB_PATIENCE } from './traps.js';

export const FOLK_RANGE = 48; // only near a player, so nothing goes off unseen across the moor
const SAME_TRAP_REST = 12, SHARED_REST = 20;
const TRAP_NAMES = new Map([[TNT_ID, 'a TNT trap'], [FUSE_ID, 'a fuse'], [217, 'the fireworks'], [TRICK_FLOOR_ID, 'a trick floor'],
  [SPRING_ID, 'a spring trap'], [STICKY_ID, 'a sticky trap'], [CAGE_ID, 'a cage trap'], [SHEEP_ID, 'a sheep trap'], [FIRE_CAGE_ID, 'a fire cage']]);
const SHOUTS = new Map([[SPRING_ID, 'Wheeee!'], [STICKY_ID, 'Ey up, I’m stuck!'], [CAGE_ID, 'Let me out!'], [FIRE_CAGE_ID, 'Me breeches are on fire!'],
  [SHEEP_ID, 'Is it raining sheep?'], [TRICK_FLOOR_ID, 'Whoa!'], [TNT_ID, 'What was that click?']]);

export class FolkTraps {
  constructor(traps) { this.traps = traps; this.clear(); }

  // `spots` remembers where each one stands: only arriving on a new spot sets a trap off,
  // so finishing a trap underneath somebody, or folk appearing on top of one, does not.
  clear() { this.spots = new WeakMap(); this.caught = new WeakMap(); this.rest = new Map(); this.time = 0; }

  update(dt, quiet) {
    const g = this.traps.active.game, p = g.player.pos;
    this.time += dt;
    for (const m of [...(g.population?.allMembers?.() || []), ...(g.monsters?.own || [])]) {
      if (!m.rig || !m.pos || m.spawner || m.carriedBy) { this.spots.delete(m); continue; }
      if (m.launch || !m.onGround || Math.hypot(m.pos.x - p.x, m.pos.z - p.z) > FOLK_RANGE) continue;
      const spot = `${Math.floor(m.pos.x)},${Math.floor(m.pos.y + 0.05)},${Math.floor(m.pos.z)}`, last = this.spots.get(m);
      if (spot === last) continue;
      this.spots.set(m, spot);
      if (last === undefined || quiet) continue;
      const under = trapsUnderfoot(g.world, m.pos);
      if (under.plate && under.traps.length) this.traps.active._beep(1400, 700, 0.06, 0.06, 'square');
      for (const [x, y, z, id] of under.traps) this.spring(m, id, x, y, z, under.feet);
    }
  }

  nearestPlayer(x, z) {
    const g = this.traps.active.game, mine = Math.hypot(g.player.pos.x - x, g.player.pos.z - z);
    return (g.peers?.locations?.() || []).every(o => Math.hypot(o.x - x, o.z - z) >= mine);
  }

  // One trap rests after going off, so a flock milling about on it cannot flood the server.
  ready(key, seconds) {
    if ((this.rest.get(key) ?? -1) > this.time) return false;
    if (this.rest.size > 256) this.rest.clear();
    this.rest.set(key, this.time + seconds);
    return true;
  }

  react(m, id) {
    const g = this.traps.active.game;
    if (m.monster) { g.monsters.trapped(m, id); return; }
    m.goal = m.path = m.partner = null; m.state = 'pause'; m.timer = 1.5;
    m.expression = 'surprised'; m.exprTimer = 5;
    const who = m.animal ? `A ${m.role}` : m.name || 'Somebody';
    g.ui.message(`${who} set off ${TRAP_NAMES.get(id)}!`);
    if (!m.animal && SHOUTS.has(id)) g.npcChat?.speak(m, SHOUTS.get(id), 4);
  }

  spring(m, id, x, y, z, feet) {
    const { traps } = this, { active } = traps, g = active.game, key = `${x},${y},${z}`;
    const caught = this.caught.get(m);
    if (caught?.key === key && caught.until > this.time) return;
    const catchIt = () => { this.caught.set(m, { key, until: this.time + SAME_TRAP_REST }); this.react(m, id); };

    // Square on the block, so bars miss them and a dropping floor leaves no ledge to stand on.
    const centre = () => { m.pos.x = feet[0] + 0.5; m.pos.z = feet[2] + 0.5; };

    if (id === SPRING_ID) {
      catchIt(); this.fling(m);
      active._beep(160, 900, 0.3, 0.08, 'triangle');
      traps.puff(m.pos.x, feet[1] + 0.1, m.pos.z, 0xf2c14e);
      return;
    }
    if (id === STICKY_ID) {
      catchIt(); m.recovery = STICKY_SECONDS; // standing still and wobbling, as after a blast
      active._beep(220, 90, 0.25, 0.07, 'sine');
      traps.puff(m.pos.x, feet[1] + 0.1, m.pos.z, 0xf0ad3a, 12, 1.6);
      return;
    }
    // From here on the shared world changes. In a war these would count as the player's own shots.
    // Only one browser runs each monster, so its traps need no other referee.
    if (g.battle?.me || (!m.monster && !this.nearestPlayer(x, z))) return;
    if (id === CAGE_ID || id === FIRE_CAGE_ID) {
      const cage = () => this.clearOfPlayers(planCage(g.world, ...feet, { tall: m.h > 2, small: m.h < 1, bars: barsOf(id) }));
      if (!cage().length || !this.ready(key, SHARED_REST)) return;
      catchIt(); centre(); m.recovery = JOB_PATIENCE; // held until the bars arrive, however busy the server is
      active._beep(900, 180, 0.35, 0.08, 'square');
      traps.queue(0, () => {
        // Gone before the bars arrived (flung by something else): leave no empty cage behind.
        if (!m.pos || Math.hypot(m.pos.x - feet[0] - 0.5, m.pos.z - feet[2] - 0.5) > 0.6) return true;
        const edits = cage();
        if (edits.length && !g.send('edit', { edits })) return false;
        if (id === FIRE_CAGE_ID) traps.fire.sprung(edits);
        m.recovery = 2;
        return true;
      });
      return;
    }
    if (!this.ready(key, SHARED_REST)) return;
    catchIt();
    if (id === TNT_ID) traps.queueTNT(x, y, z, TNT_DELAY);
    else if (id === FUSE_ID) traps.queueFuse(x, y, z);
    else if (id === TRICK_FLOOR_ID) { centre(); m.recovery = 1; traps.queueTrickFloor(x, y, z); }
    else if (id === SHEEP_ID) { m.recovery = 3; traps.queueSheep(feet); }
    else for (let i = 0; i < 3; i++) active.launchFirework(x, Math.max(y, feet[1]), z);
  }

  clearOfPlayers(edits) {
    const g = this.traps.active.game, people = [g.player.pos, ...(g.peers?.locations?.() || [])];
    return edits.filter(([x, y, z]) => !people.some(p => Math.abs(p.x - x - 0.5) < 0.85 && Math.abs(p.z - z - 0.5) < 0.85 && y + 1 > p.y && y < p.y + 1.85));
  }

  fling(m) {
    const w = this.traps.active.game.world, bx = -Math.sin(m.yaw), bz = -Math.cos(m.yaw);
    const target = nearbySurface(w, m.pos.x + bx * 9, m.pos.z + bz * 9, 4);
    if (target) m.launch = { from: m.pos.clone(), target, age: 0, duration: 1.8, height: 8, spin: bx + bz > 0 ? 1 : -1 };
    else { m.vel.y = 14.5; m.onGround = false; } // nowhere open to land: straight up and down
  }
}
