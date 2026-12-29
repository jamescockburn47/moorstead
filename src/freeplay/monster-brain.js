// How a monster moves. Only the browser that spawned a monster runs this; others follow along.
import { unstick } from '../physics.js';
import { steerAroundObstacles, stepGroundedMob } from '../mobMotion.js';
import { isWithinMeshedView } from '../environmentFrame.js';
import { stepMobOnActiveBlocks } from './conveyor.js';
import { findVoxelPath } from './npc-pathfind.js';
import { nearbySurface, safeSurface } from './population-ground.js';
import { checkHeld, shutIn } from './monster-cage.js';
import { MONSTERS, MOOD, VANISH, canCatch } from './monster-kinds.js';

export const SIGHT = 34, FOLK_SIGHT = 18, TOO_FAR = 60, REACH_UP = 5;
const WALK = { climbBuilt: true, updateYaw: false }, HIDE_AFTER = 3.5, STOP = 1.15;

const turn = (from, to, t) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.min(1, t);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Open natural ground out of arm's reach: never a roof, a room or an upstairs floor.
export function spawnSpot(world, centre, random = Math.random) {
  for (let i = 0; i < 6; i++) {
    const angle = random() * Math.PI * 2, far = 22 + random() * 16;
    const x = Math.floor(centre.x + Math.sin(angle) * far) + .5, z = Math.floor(centre.z + Math.cos(angle) * far) + .5;
    if (!isWithinMeshedView(world, Math.floor(x), Math.floor(z), centre, 0)) continue;
    const y = safeSurface(world, x, z), natural = world.gen?.geo?.height?.(x, z);
    if (y == null || (Number.isFinite(natural) && Math.abs(y - natural) > 2.5)) continue;
    if (shutIn(world, { x, y, z })) continue; // it would count as caught before it had moved
    return { x, y, z };
  }
  return null;
}

// `targets` are people and animals it may chase: {pos, want} where want < 1 is tastier.
export function chooseTarget(m, targets) {
  let best = null, score = Infinity;
  for (const t of targets) {
    const far = flat(t.pos, m.pos);
    if (far > (t.folk ? FOLK_SIGHT : SIGHT) || Math.abs(t.pos.y - m.pos.y) > REACH_UP) continue;
    if (far * t.want < score) { score = far * t.want; best = t; }
  }
  return best;
}

export function hurtMonster(m, amount) {
  if (m.mood >= MOOD.hiding) return false;
  m.health -= amount;
  if (m.health > 0) { m.mood = MOOD.hurt; m.stun = .6; return false; }
  m.mood = MOOD.beaten; m.left = VANISH; m.launch = null;
  return true;
}

export function flingMonster(world, m, from, reach) {
  const angle = flat(m.pos, from) < .1 ? m.yaw : Math.atan2(m.pos.x - from.x, m.pos.z - from.z), far = 4 + reach * .5;
  const target = nearbySurface(world, m.pos.x + Math.sin(angle) * far, m.pos.z + Math.cos(angle) * far, 4);
  if (target) m.launch = { from: m.pos.clone(), target, age: 0, duration: 1.3, height: 3 + reach * .25, spin: 1 };
}

export function frighten(m) { if (m.mood < MOOD.hiding) { m.fleeing ??= HIDE_AFTER * (.6 + m.seed * .4); } }

function flight(world, m, dt) {
  const l = m.launch; l.age += dt;
  const t = Math.min(1, l.age / l.duration);
  m.pos.set(l.from.x + (l.target.x - l.from.x) * t, l.from.y + (l.target.y - l.from.y) * t + Math.sin(t * Math.PI) * l.height, l.from.z + (l.target.z - l.from.z) * t);
  if (t < 1) return;
  const land = nearbySurface(world, m.pos.x, m.pos.z);
  if (land) m.pos.set(land.x, land.y, land.z);
  m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true; m.launch = null; m.recovery = Math.max(m.recovery, 1);
}

function route(world, m, target, dt) {
  m.think -= dt;
  if (m.think <= 0) {
    m.think = .8 + m.seed * .5;
    m.path = flat(target, m.pos) < 25 ? findVoxelPath(world, m.pos, target, { allowDoors: true, maxNodes: 240 }) : null;
  }
  while (m.path?.length && flat(m.path[0], m.pos) < .6) m.path.shift();
  return m.path?.length ? m.path[0] : target;
}

// One step. Returns false once the monster has gone for good.
export function stepMonster(game, m, dt, targets) {
  const { world } = game, kind = MONSTERS[m.kind], still = () => stepGroundedMob(world, m, 0, 0, dt, WALK);
  if (m.mood >= MOOD.hiding) return (m.left -= dt) > 0;
  if (!world.isLoaded(m.pos.x, m.pos.z) || m.pos.y < 1) return false;
  if (!m.launch) unstick(world, m);
  // Caught ones stay put, day or night. One stuck in a trap waits to see if it is caught.
  const held = checkHeld(world, m, dt);
  if (held) m.fleeing = null;
  if (m.fleeing != null && !(m.recovery > 0) && (m.fleeing -= dt) <= 0) { m.mood = MOOD.hiding; m.left = VANISH; m.launch = null; return true; }
  if (m.launch) { flight(world, m, dt); return true; }
  if (m.stun > 0) m.stun -= dt;
  if (m.recovery > 0) m.recovery -= dt;
  if (held) { m.mood = MOOD.caged; m.path = m.goal = null; m.gloat = 0; still(); return true; }
  if (m.recovery > 0) { still(); return true; }
  if (m.stun > 0) { still(); return true; }
  if (stepMobOnActiveBlocks(world, m, dt)) return true;

  let goal, speed = kind.speed;
  const target = m.fleeing != null ? null : chooseTarget(m, targets);
  if (m.fleeing != null) {
    const away = targets.reduce((near, t) => !near || flat(t.pos, m.pos) < flat(near.pos, m.pos) ? t : near, null)?.pos || m.pos;
    const angle = flat(m.pos, away) < .1 ? m.yaw : Math.atan2(m.pos.x - away.x, m.pos.z - away.z);
    goal = { x: m.pos.x + Math.sin(angle) * 9, z: m.pos.z + Math.cos(angle) * 9 }; speed = Math.max(4, speed) * 1.25; m.mood = MOOD.wander;
  } else if (target) {
    m.mood = MOOD.chase; m.gloat = Math.max(0, m.gloat - dt);
    if (flat(target.pos, m.pos) < STOP && !m.gloat) m.gloat = 1.4; // caught them: stand and cackle, so they can run
    if (m.gloat) { m.yaw = turn(m.yaw, Math.atan2(target.pos.x - m.pos.x, target.pos.z - m.pos.z), dt * 8); still(); return true; }
    goal = route(world, m, target.pos, dt);
  } else {
    m.mood = MOOD.wander; m.path = null; m.idle -= dt; speed *= .4;
    if (!m.goal || m.idle <= 0 || flat(m.goal, m.pos) < 1) {
      const angle = Math.random() * Math.PI * 2; m.idle = 4 + Math.random() * 4;
      m.goal = { x: m.pos.x + Math.sin(angle) * 8, z: m.pos.z + Math.cos(angle) * 8 };
    }
    goal = m.goal;
  }
  const want = Math.atan2(goal.x - m.pos.x, goal.z - m.pos.z);
  if (target) game.doors?.openAheadForNpc(m, want);
  const steered = steerAroundObstacles(world, m, want, { climbBuilt: true, dt });
  if (steered.blocked || steered.heading == null) { m.goal = null; still(); return true; }
  const { moved } = stepGroundedMob(world, m, Math.sin(steered.heading) * speed, Math.cos(steered.heading) * speed, dt, WALK);
  m.moved += moved; m.yaw = turn(m.yaw, steered.heading, dt * 9);
  return true;
}

// Townsfolk and animals run from monsters, and get bowled over if caught. They walk separately
// in every browser, so each browser does this for itself.
export function scareFolk(game, monsters, clock) {
  for (const f of game.population?.allMembers?.() || []) {
    if (!f.rig || !f.pos || f.spawner || f.launch || f.recovery || f.carriedBy || f.talking || f.profile?.ageGroup === 'baby') continue;
    let near = null, gap = 8;
    for (const m of monsters) if (canCatch(m.mood) && Math.abs(m.pos.y - f.pos.y) < 2.5 && flat(m.pos, f.pos) < gap) { near = m; gap = flat(m.pos, f.pos); }
    if (!near) continue;
    const angle = gap < .1 ? f.yaw : Math.atan2(f.pos.x - near.pos.x, f.pos.z - near.pos.z), to = d => ({ x: f.pos.x + Math.sin(angle) * d, z: f.pos.z + Math.cos(angle) * d });
    f.expression = 'surprised'; f.exprTimer = 2; f.partner = null;
    if (gap < 1.35 && !(f.monsterRest > clock)) {
      f.monsterRest = clock + 10;
      const spot = to(4), land = nearbySurface(game.world, spot.x, spot.z, 2);
      // Indoors the open ground is the roof: just knock them over where they stand.
      if (land && Math.abs(land.y - f.pos.y) < 3) f.launch = { from: f.pos.clone(), target: land, age: 0, duration: .9, height: 1.6, spin: 1 };
      else f.recovery = 1.5;
      if (!f.animal) game.npcChat?.speak(f, ['Gerroff me!', 'A monster! Run!', 'Eeek! Me best hat!'][Math.floor(clock) % 3], 3.5);
    } else { f.state = 'stroll'; f.path = null; f.timer = 2; f.goal = { ...to(7), y: f.pos.y }; }
  }
}
