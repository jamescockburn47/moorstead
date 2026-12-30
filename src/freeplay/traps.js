// Free Play traps. Each browser springs the traps its own player steps on, and trap-folk.js
// does the same for villagers and animals; block changes, blasts and sheep then go through
// the shared server.
// Placing a trap never sets it off: only arriving on a new spot does (see stepOnto).
import { B, isSolid, isCutout } from '../defs.js';
import { planWaterFillAfterEdits } from '../waterFlow.js';
import { appendUnsupportedCutouts } from '../blockRules.js';
import { FUSE_ID, TNT_ID } from './fuse-block.js';
import {
  PLATE_ID, TRICK_FLOOR_ID, SPRING_ID, STICKY_ID, CAGE_ID, SHEEP_ID, BARS_ID, FIRE_CAGE_ID, FIRE_BARS_ID,
} from './trap-blocks.js';
import { FolkTraps } from './trap-folk.js';
import { TrapFire } from './trap-fire.js';

const FIREWORKS_ID = 217;
const STEP_TRAPS = new Set([TRICK_FLOOR_ID, SPRING_ID, STICKY_ID, CAGE_ID, SHEEP_ID, FIRE_CAGE_ID]);
const SET_OFF_BY_PLATE = new Set([TNT_ID, FUSE_ID, FIREWORKS_ID, ...STEP_TRAPS]);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const MAX_EDITS = 64;
export const TNT_DELAY = 0.45, STICKY_SECONDS = 5, COMMAND_GAP = 0.3, JOB_PATIENCE = 8;

// What a player whose feet are at `pos` is standing on: the traps under them and any plate,
// bare at their feet or hidden beneath the one block they stand on.
export function trapsUnderfoot(world, pos) {
  const x = Math.floor(pos.x), z = Math.floor(pos.z);
  const feet = Math.floor(pos.y + 0.05), under = Math.floor(pos.y - 0.14);
  const found = [];
  let plate = null;
  if (world.getBlock(x, feet, z) === PLATE_ID) plate = [x, feet, z];
  else if (isSolid(world.getBlock(x, under, z)) && world.getBlock(x, under - 1, z) === PLATE_ID) plate = [x, under - 1, z];
  const id = world.getBlock(x, under, z);
  if (STEP_TRAPS.has(id)) found.push([x, under, z, id]);
  if (plate) {
    const [px, py, pz] = plate;
    for (const [cx, cy, cz] of [[px, py - 1, pz], ...SIDES.map(([dx, dz]) => [px + dx, py, pz + dz])]) {
      const touching = world.getBlock(cx, cy, cz);
      if (SET_OFF_BY_PLATE.has(touching) && !found.some(f => f[0] === cx && f[1] === cy && f[2] === cz)) found.push([cx, cy, cz, touching]);
    }
  }
  return { plate, traps: found, feet: [x, feet, z] };
}

// Joined trick floor drops together, taking any plate and hiding block above it.
export function planTrickFloor(world, x, y, z) {
  const seen = new Set([`${x},${z}`]), queue = [[x, z]], edits = [];
  while (queue.length && edits.length + 3 <= MAX_EDITS) {
    const [cx, cz] = queue.shift();
    if (world.getBlock(cx, y, cz) !== TRICK_FLOOR_ID) continue;
    edits.push([cx, y, cz, B.AIR]);
    if (world.getBlock(cx, y + 1, cz) === PLATE_ID) {
      edits.push([cx, y + 1, cz, B.AIR]);
      if (y + 2 <= 63 && isSolid(world.getBlock(cx, y + 2, cz))) edits.push([cx, y + 2, cz, B.AIR]);
    }
    for (const [dx, dz] of SIDES) {
      const key = `${cx + dx},${cz + dz}`;
      if (!seen.has(key)) { seen.add(key); queue.push([cx + dx, cz + dz]); }
    }
  }
  if (!edits.length) return edits;
  return appendUnsupportedCutouts(world, planWaterFillAfterEdits(world, edits, { maxEdits: MAX_EDITS }), MAX_EDITS);
}

// Waist-high bars, corner posts and a roof: too small to climb out of, open at eye level.
// Only fills empty space, so it never eats somebody's build. `tall` lifts the roof for a
// rider on horseback; `small` closes the gap a baby could crawl through.
export const barsOf = trap => trap === FIRE_CAGE_ID ? FIRE_BARS_ID : BARS_ID;
export function planCage(world, x, y, z, { tall = false, small = false, bars = BARS_ID } = {}) {
  const edits = [], roof = tall ? 3 : 2;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = 0; dy <= roof; dy++) {
    const corner = dx !== 0 && dz !== 0, side = (dx !== 0) !== (dz !== 0);
    if (!(dy === roof || corner || (side && (dy === 0 || small)))) continue;
    const cy = y + dy;
    if (cy < 1 || cy > 63) continue;
    const id = world.getBlock(x + dx, cy, z + dz);
    if (id === B.AIR || (isCutout(id) && id !== PLATE_ID && id !== B.HOME_FLAG)) edits.push([x + dx, cy, z + dz, bars]);
  }
  return edits;
}

export class TrapController {
  constructor(active) {
    this.active = active;
    this.folk = new FolkTraps(this);
    this.fire = new TrapFire(this);
    this.clear();
  }

  clear() {
    this.jobs = []; this.gap = 0; this.pin = null; this.fling = null;
    this.spot = null; this.airborne = 0; this.ignore = null;
    this.quiet = 1; // arriving in the world on top of a trap does not count as stepping on it
    this.folk.clear(); this.fire.clear();
  }

  idle() {
    const g = this.active.game, c = g.connection;
    return !!(g.ready && !g.applying && !g.transactions?.length && c?.connected && !c.stage && !c.pending);
  }

  // The server takes one shared change at a time, so queue them and try again until it is free.
  queue(delay, run) { if (this.jobs.length < 12) this.jobs.push({ delay, run, waited: 0 }); }

  puff(x, y, z, hex, count = 12, speed = 4) {
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2;
      this.active.spawnParticle(x, y, z, Math.cos(a) * speed, 2 + Math.random() * 3, Math.sin(a) * speed, hex, 0.6, 9);
    }
  }

  // Runs before Player.update. True while a trap is moving the player.
  beforePlayer(dt) {
    const g = this.active.game, p = g.player;
    if (this.pin) {
      const pin = this.pin, jump = !!g.input?.keys?.Space;
      if (jump && !pin.jump) pin.left -= pin.wriggle;
      pin.jump = jump; pin.left -= dt;
      const moved = Math.hypot(p.pos.x - pin.x, p.pos.y - pin.y, p.pos.z - pin.z) > 2;
      if (pin.left <= 0 || moved || p.flying) this.pin = null;
      else { p.surfaceCarry = null; p.lastJumpPress = 0; return true; }
    }
    if (this.fling) {
      this.fling.left -= dt;
      if (this.fling.left <= 0 || p.flying) this.fling = null;
      else { p.surfaceCarry = { x: this.fling.x, z: this.fling.z }; return true; }
    }
    return false;
  }

  standing(p, keys) {
    if (!p.flying) return !!p.onGround;
    // Flying with your boots on a block counts as standing, as it does for conveyor belts.
    const under = Math.floor(p.pos.y - 0.14);
    return !keys?.Space && p.pos.y - (under + 1) < 0.15 && isSolid(this.active.game.world.getBlock(Math.floor(p.pos.x), under, Math.floor(p.pos.z)));
  }

  update(dt) {
    const g = this.active.game, p = g.player;
    if (!g.world || !p) return;
    this.quiet = Math.max(0, this.quiet - dt);
    if (this.ignore && (this.ignore.left -= dt) <= 0) this.ignore = null;
    if (g.vehicles?.driving) { this.pin = this.fling = this.spot = null; }
    else if (!g.paused && g.ready) {
      if (this.pin) { Object.assign(p.pos, { x: this.pin.x, y: this.pin.y, z: this.pin.z }); p.vel = { x: 0, y: 0, z: 0 }; this.airborne = 0; }
      else if (this.standing(p, g.input?.keys)) { this.airborne = 0; this.stepOnto(p); }
      else if ((this.airborne += dt) > 0.12) this.spot = null;
    }
    if (!g.paused && g.ready) this.folk.update(dt, this.quiet > 0);
    this.fire.update(dt);
    this.runJobs(dt);
  }

  stepOnto(p) {
    const under = trapsUnderfoot(this.active.game.world, p.pos), spot = under.feet.join(',');
    if (spot === this.spot) return;
    this.spot = spot;
    if (this.quiet > 0 || this.ignore?.spot === spot || !(under.traps.length || under.plate)) return;
    const [x, y, z] = under.feet;
    this.active.game.unlockAudio?.();
    if (under.plate) {
      this.active._beep(1400, 700, 0.06, 0.1, 'square');
      if (!under.traps.length) this.active.game.ui.message('Click! That pressure plate is not touching a trap.');
    }
    for (const [cx, cy, cz, id] of under.traps) this.spring(id, cx, cy, cz, [x, y, z]);
  }

  spring(id, x, y, z, feet) {
    const { active } = this, g = active.game, p = g.player, say = text => g.ui.message(text);
    // The battle server owns where a soldier stands, so traps do not shove players in a war.
    const shove = !g.battle?.me;
    if (id === TNT_ID) {
      say('Click… uh oh!');
      this.queueTNT(x, y, z, TNT_DELAY, () => { if (shove && !p.flying) { p.vel.y = 15; p.onGround = false; } });
    } else if (id === FUSE_ID) this.queueFuse(x, y, z);
    else if (id === FIREWORKS_ID) { say('Surprise!'); for (let i = 0; i < 3; i++) active.launchFirework(x, Math.max(y, feet[1]), z); }
    else if (id === TRICK_FLOOR_ID) {
      say('Creak… the floor gives way!');
      this.queueTrickFloor(x, y, z, () => { if (p.flying) g.fly?.(); });
    } else if (id === SPRING_ID && shove) {
      if (p.flying) g.fly?.();
      const speed = Math.hypot(p.vel.x, p.vel.z);
      const back = speed > 0.6 ? [-p.vel.x / speed, -p.vel.z / speed] : [Math.sin(p.yaw || 0), Math.cos(p.yaw || 0)];
      p.vel = { x: back[0] * 9, y: 19, z: back[1] * 9 }; p.onGround = false;
      this.fling = { x: back[0] * 9, z: back[1] * 9, left: 1.1 };
      say('BOING!'); active._beep(160, 900, 0.3, 0.13, 'triangle');
      this.puff(p.pos.x, feet[1] + 0.1, p.pos.z, 0xf2c14e);
    } else if (id === STICKY_ID && shove) {
      this.hold(p, STICKY_SECONDS, 0.7);
      // Jumping free lands on the same glue: give them time to walk off it.
      this.ignore = { spot: feet.join(','), left: STICKY_SECONDS + 3 };
      say('Stuck fast! Tap jump to wriggle free.'); active._beep(220, 90, 0.25, 0.12, 'sine');
      this.puff(p.pos.x, feet[1] + 0.1, p.pos.z, 0xf0ad3a, 12, 1.6);
    } else if (id === CAGE_ID || id === FIRE_CAGE_ID) {
      const cage = () => planCage(g.world, ...feet, { bars: barsOf(id) });
      if (!cage().length) return; // already caged
      this.ignore = { spot: feet.join(','), left: 15 };
      // Stand them in the middle of the block so no bar lands on top of them.
      if (shove) { p.pos.x = feet[0] + 0.5; p.pos.z = feet[2] + 0.5; this.hold(p, 1.2, 0); }
      say(id === CAGE_ID ? 'Clang! Caged! Break a bar to get out.' : '🔥 Whoosh! A fire cage! It will burn away soon.'); active._beep(900, 180, 0.35, 0.13, 'square');
      this.queue(0, () => {
        const edits = cage();
        if (edits.length && !g.send('edit', { edits })) return false;
        if (id === FIRE_CAGE_ID) this.fire.sprung(edits);
        return true;
      });
    } else if (id === SHEEP_ID) {
      say('Baa! Look up!');
      this.queueSheep(feet);
    }
  }

  // Shared-world effects, whoever set them off. Each gives up quietly if the trap has gone.
  queueTNT(x, y, z, delay, after) {
    const { active } = this;
    this.queue(delay, () => {
      if (active.game.world.getBlock(x, y, z) !== TNT_ID) return true;
      if (!active.triggerTNT(x, y, z)) return false;
      after?.();
      return true;
    });
  }

  queueFuse(x, y, z) {
    this.queue(0, () => this.active.game.world.getBlock(x, y, z) !== FUSE_ID || this.active.triggerFuse(x, y, z));
  }

  queueTrickFloor(x, y, z, after) {
    const g = this.active.game;
    this.active._beep(240, 70, 0.3, 0.12, 'sawtooth');
    this.queue(0.12, () => {
      const edits = planTrickFloor(g.world, x, y, z);
      if (!edits.length) return true;
      if (!g.send('edit', { edits })) return false;
      after?.();
      this.puff(x + 0.5, y + 1, z + 0.5, 0xa97c4a);
      return true;
    });
  }

  queueSheep(feet) {
    const center = [feet[0], Math.min(63, Math.max(1, feet[1])), feet[2]];
    for (const [dx, dz] of [[2, 1], [-2, 2], [0, -3]]) {
      this.queue(0, () => this.active.game.send('weapon', { weapon: 'sheep', center, origin: [center[0] + dx, center[1] + 14, center[2] + dz] }));
    }
  }

  hold(p, seconds, wriggle) {
    if (p.flying) this.active.game.fly?.();
    this.fling = null;
    this.pin = { x: p.pos.x, y: p.pos.y, z: p.pos.z, left: seconds, wriggle, jump: true };
  }

  runJobs(dt) {
    this.gap = Math.max(0, this.gap - dt);
    for (const job of this.jobs) { job.delay -= dt; if (job.delay <= 0) job.waited += dt; }
    this.jobs = this.jobs.filter(job => job.waited < JOB_PATIENCE);
    if (this.gap > 0 || !this.idle()) return;
    const next = this.jobs.findIndex(job => job.delay <= 0);
    if (next < 0) return;
    const [job] = this.jobs.splice(next, 1);
    if (!job.run()) this.jobs.push(job);
    this.gap = COMMAND_GAP;
  }
}
