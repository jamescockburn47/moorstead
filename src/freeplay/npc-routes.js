// Highlighted route-following & stuck-recovery helpers for Free Play NPCs.
import { findVoxelPath } from './npc-pathfind.js';

const ROUTE_INTENT_RE = /\b(follow|route|path|trail|patrol|loop|lap|along)\b/i;

export function resolveHighlightRoutineGoal(pop, m, hlMatch, routineText = '', period = '') {
  const wps = pop.highlighter?.findRouteWaypoints?.(pop.world, hlMatch, m.pos) || [];
  let span = 0;
  for (let i = 1; i < wps.length; i++) span += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].z - wps[i - 1].z);
  const tag = period ? ` (${period} routine)` : '';
  if (wps.length >= 2 && (span >= 4 || ROUTE_INTENT_RE.test(routineText))) {
    m.routeQueue = wps.slice(1);
    m.routeId = hlMatch.id;
    m.currentActivity = `following ${hlMatch.label}${tag}`;
    return { ...wps[0], isRoute: true };
  }
  const spot = pop.highlighter?.findWalkableTarget?.(pop.world, hlMatch, m.pos);
  if (!spot) return null;
  m.routeQueue = null;
  m.routeId = null;
  m.currentActivity = `heading to ${hlMatch.label}${tag}`;
  return spot;
}

export function advanceRouteGoal(world, m) {
  if (!m.routeQueue?.length) return false;
  const next = m.routeQueue.shift();
  const path = findVoxelPath(world, m.pos, next, { allowDoors: true, allowWater: false, maxNodes: 280 });
  m.path = path?.length ? path : null;
  m.goal = path?.length ? { ...path[0], allowWater: false } : { ...next, allowWater: false };
  m.timer = 26;
  return true;
}

// When a route-following villager hits an unexpected corner or doorway jam, skip to the next
// reachable waypoint along their highlighted route instead of abandoning the route.
export function recoverStuckRoute(world, m) {
  m._stuckT = 0;
  if (advanceRouteGoal(world, m)) return true;
  m.goal = null;
  m.path = null;
  m.routeQueue = null;
  m.state = 'pause';
  m.timer = 1.4;
  return false;
}
