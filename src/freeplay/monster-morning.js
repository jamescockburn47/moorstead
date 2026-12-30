// In the morning monsters run away. None of them die or vanish where anybody can see: one is
// only taken away once it is out of everyone's sight, and one that cannot get away stays put.
import { findVoxelPath } from './npc-pathfind.js';
import { nearbySurface } from './population-ground.js';

const PATIENCE = 2.5, PATH_TIME = 12, REST = 8, TRIES = 4, FAR = 18;
const TURNS = [1.2, -1.2, .5, -.5, 1.9, -1.9, 2.6, -2.6];
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function frighten(m) { if (!m.held) m.fleeing ??= { best: -Infinity, record: -Infinity, since: 0, tries: 0, rest: 0, path: null }; }
export function calm(m) { m.fleeing = null; }
export const cannotLeave = m => m.fleeing?.tries >= TRIES;

// Where to run next, or null to stay still. Straight away from people at first; if
// that gets nowhere, a path round the walls or out of a door; and if that fails too, a rest.
export function runAway(world, m, people, dt) {
  const a = m.fleeing;
  // Everybody pushes it away, the nearest hardest, so it slips out sideways from between two.
  let gap = Infinity, dx = 0, dz = 0;
  for (const p of people) {
    const d = Math.max(.1, flat(p, m.pos)); gap = Math.min(gap, d);
    dx += (m.pos.x - p.x) / d ** 3; dz += (m.pos.z - p.z) / d ** 3;
  }
  const angle = Math.hypot(dx, dz) < 1e-6 ? m.yaw : Math.atan2(dx, dz);
  const ahead = (turn, far) => ({ x: m.pos.x + Math.sin(angle + turn) * far, z: m.pos.z + Math.cos(angle + turn) * far });
  if (a.rest > 0) {
    // Somebody coming closer sets it off again early.
    if ((a.rest -= dt) > 0 && gap > a.restGap - 3) return null;
    a.rest = 0;
    a.since = PATIENCE; a.best = gap; // rested: have another go
  }
  if (gap > a.best + 1) { a.best = gap; a.since = 0; } else a.since += dt;
  if (gap > a.record + 1) { a.record = gap; a.tries = 0; } // truly further away than ever
  while (a.path?.length && flat(a.path[0], m.pos) < .6) a.path.shift();
  if (a.path && !a.path.length) { a.path = null; a.best = gap; a.since = 0; }
  if (a.since > (a.path ? PATH_TIME : PATIENCE)) {
    a.path = null; a.best = gap; a.since = 0;
    if (a.tries >= TRIES && !a.resting) { a.resting = true; a.rest = REST; a.restGap = gap; return null; }
    a.resting = false;
    const to = ahead(TURNS[a.tries++ % TURNS.length], FAR), spot = nearbySurface(world, to.x, to.z, 4);
    a.path = spot && findVoxelPath(world, m.pos, spot, { allowDoors: true, maxNodes: 240 });
  }
  return a.path?.[0] || ahead(0, 9);
}
