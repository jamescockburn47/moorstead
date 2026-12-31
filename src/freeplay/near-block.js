// The block R would act on: the one being looked at, or else one the player is standing in front of.
import { isOpaque } from '../defs.js';
import { raycast } from '../physics.js';

const BESIDE = 3;

export function nearBlock(game, wanted, reach = 8) {
  const g = game, p = g.player, eye = [p.pos.x, p.pos.y + p.eye, p.pos.z];
  if (!g.ready || g.vehicles?.driving) return null;
  const distance = (x, y, z) => Math.hypot(x + .5 - eye[0], y + .5 - eye[1], z + .5 - eye[2]);
  const is = (x, y, z) => wanted(g.world.getBlock(x, y, z), x, y, z);
  const hit = g.actions.target();
  if (hit && is(hit.x, hit.y, hit.z) && distance(hit.x, hit.y, hit.z) <= reach) return { x: hit.x, y: hit.y, z: hit.z };
  if (g.actions.selected.type === 'build') return null; // R turns the build unless aimed right at one
  const px = Math.floor(p.pos.x), py = Math.floor(p.pos.y), pz = Math.floor(p.pos.z), ahead = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
  let best = null;
  for (let y = py - 1; y <= py + 2; y++) for (let x = px - BESIDE; x <= px + BESIDE; x++) for (let z = pz - BESIDE; z <= pz + BESIDE; z++) {
    if (!is(x, y, z)) continue;
    const away = distance(x, y, z), d = [x + .5 - eye[0], y + .5 - eye[1], z + .5 - eye[2]];
    if (away > BESIDE + 1 || (best && best.away <= away) || d[0] * ahead[0] + d[2] * ahead[1] < .5 * Math.hypot(d[0], d[2])) continue;
    const seen = raycast(g.world, ...eye, ...d.map(n => n / away), away + 1, id => isOpaque(id)); // not through a wall
    if (!seen || seen.x === x && seen.y === y && seen.z === z || distance(seen.x, seen.y, seen.z) > away) best = { x, y, z, away };
  }
  return best && { x: best.x, y: best.y, z: best.z };
}
