// Walks one villager along a path to a chair or a bed, opening doors on the way.
import { stepGroundedMob } from '../mobMotion.js';
import { npcRoleById } from './npc-catalogue.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// `trip` is { path, left, spot, still }. Returns 'there', 'stuck' or 'going'.
export function walkPath(game, m, trip, dt) {
  const { path } = trip;
  while (path.length && flat(path[0], m.pos) < (path.length > 1 ? .22 : .3)) path.shift();
  if (!path.length) return 'there';
  trip.left -= dt;
  if ((trip.still += dt) > 2) { const stuck = flat(trip.spot, m.pos) < .4; trip.still = 0; trip.spot = { ...m.pos }; if (stuck) trip.left = 0; }
  if (trip.left <= 0) return 'stuck';
  const heading = Math.atan2(path[0].x - m.pos.x, path[0].z - m.pos.z), age = m.profile?.ageGroup;
  const speed = Math.min((npcRoleById(m.role)?.speed || 1.45) * (age === 'elderly' ? .85 : 1.3), flat(path[0], m.pos) / Math.max(dt, .001));
  game.doors?.openAheadForNpc(m, heading);
  m.moved += stepGroundedMob(game.world, m, Math.sin(heading) * speed, Math.cos(heading) * speed, dt, { climbBuilt: true, updateYaw: false }).moved;
  const gap = heading - m.yaw; m.yaw += Math.atan2(Math.sin(gap), Math.cos(gap)) * Math.min(1, dt * 9);
  return 'going';
}
