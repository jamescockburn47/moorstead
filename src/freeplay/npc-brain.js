// Village life brain for Free Play: routine scheduling, daily outfits,
// personality-driven socializing, surprises, baby carrying, and pen spawners.
import { B } from '../defs.js';
import { mulberry32, strSeed } from '../noise.js';
import { CONVEYOR_ID } from './conveyor.js';
import { safeSurface } from './population-ground.js';
import { npcRoleById } from './npc-catalogue.js';
import { analyzePersonality } from './npc-profile.js';
import { applyNpcExpression } from './npc-expressions.js';
import { findVoxelPath } from './npc-pathfind.js';
export { stepPenSpawners } from './npc-pen-spawner.js';

export const DAY_PERIODS = Object.freeze(['morning', 'midday', 'afternoon', 'evening']);
const PERIOD_SECONDS = 75;

export function villageTime(clock) {
  const totalPeriods = Math.floor(Math.max(0, clock) / PERIOD_SECONDS);
  return {
    day: Math.floor(totalPeriods / 4) + 1,
    period: DAY_PERIODS[totalPeriods % 4],
  };
}

function findBlockNear(world, cx, cy, cz, targetId, radius = 14) {
  const bx = Math.floor(cx), by = Math.floor(cy), bz = Math.floor(cz);
  for (let r = 2; r <= radius; r += 2) {
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      const x = bx + Math.round(Math.cos(ang) * r);
      const z = bz + Math.round(Math.sin(ang) * r);
      for (let dy = -3; dy <= 2; dy++) {
        const y = Math.max(1, Math.min(62, by + dy));
        if (world.getBlock(x, y, z) === targetId) return { x: x + 0.5, y: y + 1, z: z + 0.5 };
      }
    }
  }
  return null;
}

export function findParentForBaby(baby, allMembers) {
  const wanted = String(baby.profile?.parents || '').toLowerCase();
  const candidates = allMembers.filter(m => m !== baby && m.rig && m.pos && !m.animal && !m.spawner
    && !['baby', 'child'].includes(m.profile?.ageGroup));
  if (!candidates.length) return null;
  if (wanted) {
    const exact = candidates.find(c => {
      const nm = String(c.name || '').toLowerCase();
      return nm && (wanted.includes(nm) || wanted.includes(nm.split(' ')[0]));
    });
    if (exact) return exact;
  }
  candidates.sort((a, b) => Math.hypot(a.pos.x - baby.home.x, a.pos.z - baby.home.z)
    - Math.hypot(b.pos.x - baby.home.x, b.pos.z - baby.home.z));
  return candidates[0];
}

function findFriend(member, allMembers) {
  const friends = member.profile?.friends || [];
  if (!friends.length) return null;
  const wanted = friends.map(f => f.toLowerCase());
  return allMembers.find(m => m !== member && m.rig && m.pos && !m.animal
    && wanted.some(w => String(m.name || '').toLowerCase().includes(w))) || null;
}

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
  const path = findVoxelPath(world, m.pos, next, { allowDoors: true, allowWater: false, maxNodes: 260 });
  m.path = path?.length ? path : null;
  m.goal = path?.length ? { ...path[0], allowWater: false } : { ...next, allowWater: false };
  m.timer = 26;
  return true;
}

export function pickSmartGoal(pop, m) {
  m.routeQueue = null;
  const all = pop.allMembers();
  const profile = m.profile;
  const rng = mulberry32(strSeed(`${m.id}:goal:${Math.floor(pop.clock * 1.5)}`));

  // Pen animals stay snugly inside their pen spawner radius
  if (m.penHome) {
    for (let i = 0; i < 6; i++) {
      const a = rng() * Math.PI * 2, d = 1.2 + rng() * 3.6;
      const tx = m.penHome.x + Math.cos(a) * d, tz = m.penHome.z + Math.sin(a) * d;
      const gy = safeSurface(pop.world, tx, tz);
      if (gy != null && Math.abs(gy - m.pos.y) <= 2) return { x: tx, y: gy, z: tz };
    }
    return null;
  }

  // Huffing away after an unkind comment
  if (m.huffTimer > 0 && m.huffDir) {
    const tx = m.pos.x + m.huffDir.x * 11, tz = m.pos.z + m.huffDir.z * 11;
    const gy = safeSurface(pop.world, tx, tz);
    if (gy != null) return { x: tx, y: gy, z: tz };
  }

  if (m.animal || !profile) return null;

  const traits = analyzePersonality(profile.personality);
  const vt = villageTime(pop.clock);
  const routineText = profile.routines?.[vt.period] || '';

  // Prioritize explicitly highlighted routes/places named in the villager's routine
  // so players' painted routes and destinations are reliably followed.
  const hlMatch = pop.highlighter?.matchText?.(routineText);
  if (hlMatch) {
    m.surpriseKind = null;
    const goal = resolveHighlightRoutineGoal(pop, m, hlMatch, routineText, vt.period);
    if (goal) return goal;
  }

  // Element of Surprise! Cheeky folks break routines more often than sensible ones.
  const surpriseChance = 0.16 + traits.cheeky * 0.28 - traits.sensible * 0.1;
  if (rng() < surpriseChance) {
    const roll = rng();
    // Very occasional wild surprise (~18% of surprises): chase sheep, conveyor belt, or splash in river!
    if (roll < 0.06) {
      const sheep = all.find(a => a.rig && a.pos && a.role === 'sheep' && Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z) < 28);
      if (sheep) {
        m.currentActivity = 'sneaking off to chase a sheep!';
        m.surpriseKind = 'sheep';
        return { x: sheep.pos.x, y: sheep.pos.y, z: sheep.pos.z };
      }
    } else if (roll < 0.12) {
      const belt = findBlockNear(pop.world, m.pos.x, m.pos.y, m.pos.z, CONVEYOR_ID, 16);
      if (belt) {
        m.currentActivity = 'sneaking off to ride a conveyor belt!';
        m.surpriseKind = 'conveyor';
        return belt;
      }
    } else if (roll < 0.18) {
      const water = findBlockNear(pop.world, m.pos.x, m.pos.y, m.pos.z, B.WATER, 18);
      if (water) {
        m.currentActivity = 'sneaking off to splash in the river!';
        m.surpriseKind = 'river';
        return { x: water.x, y: water.y, z: water.z, allowWater: true };
      }
    }
    // Common surprises: skip routine to visit a friend or do their hobby!
    const friend = findFriend(m, all);
    if (friend && roll < 0.62) {
      m.currentActivity = `skipping routine to visit ${friend.name}!`;
      m.surpriseKind = 'friend';
      return { x: friend.pos.x, y: friend.pos.y, z: friend.pos.z };
    }
    if (profile.hobby) {
      m.currentActivity = `skipping routine to do their hobby (${profile.hobby})!`;
      m.surpriseKind = 'hobby';
      const ang = rng() * Math.PI * 2, dist = 6 + rng() * 14;
      const tx = m.home.x + Math.cos(ang) * dist, tz = m.home.z + Math.sin(ang) * dist;
      const gy = safeSurface(pop.world, tx, tz);
      if (gy != null) return { x: tx, y: gy, z: tz };
    }
  }

  // Normal routine for morning / midday / afternoon / evening
  m.surpriseKind = null;
  m.currentActivity = routineText
    ? `${vt.period} routine: ${routineText}`
    : `${vt.period} stroll around the village`;
  const lower = routineText.toLowerCase();
  if (/\b(home|house|sleep|bed|rest|cook|garden|breakfast|dinner|tea|supper)\b/.test(lower)) {
    const gy = safeSurface(pop.world, m.home.x, m.home.z);
    if (gy != null) return { x: m.home.x + (rng() - 0.5) * 4, y: gy, z: m.home.z + (rng() - 0.5) * 4 };
  }
  if (/\b(friend|play|visit|chat|mate|pal)\b/.test(lower) || traits.chatty > 0.72) {
    const friend = findFriend(m, all);
    if (friend) return { x: friend.pos.x, y: friend.pos.y, z: friend.pos.z };
  }
  if (/\b(river|water|swim|fish|stream|pond|beck)\b/.test(lower)) {
    const w = findBlockNear(pop.world, m.pos.x, m.pos.y, m.pos.z, B.WATER, 22);
    if (w) return { x: w.x, y: w.y, z: w.z };
  }
  if (/\b(farm|sheep|cow|pony|horse|animal|pen|field)\b/.test(lower)) {
    const animal = all.find(a => a.rig && a.pos && a.animal && !a.spawner && Math.hypot(a.pos.x - m.home.x, a.pos.z - m.home.z) < 35);
    if (animal) return { x: animal.pos.x, y: animal.pos.y, z: animal.pos.z };
  }
  return null;
}

export function stepBabyBehavior(pop, m, dt) {
  if (m.profile?.ageGroup !== 'baby' || !m.rig || !m.pos) return false;
  m.crawlTimer = (m.crawlTimer ?? (18 + (m.phase % 12))) - dt;
  if (m.crawlTimer <= 0) {
    m.crawling = !m.crawling;
    m.crawlTimer = m.crawling ? (11 + (m.phase % 7)) : (26 + (m.phase % 18));
    if (m.crawling) m.currentActivity = 'crawling around curiously!';
  }
  const parent = findParentForBaby(m, pop.allMembers());
  if (!m.crawling && parent && parent.rig && parent.pos && !parent.launch) {
    // Carried snugly in parent's arms!
    m.carriedBy = parent.name;
    m.currentActivity = `being carried by ${parent.name}`;
    const fwdX = Math.sin(parent.yaw), fwdZ = Math.cos(parent.yaw);
    const bob = Math.abs(Math.sin((parent.moved || 0) * 4.5)) * 0.04;
    m.pos.set(parent.pos.x + fwdX * 0.34, parent.pos.y + 0.72 + bob, parent.pos.z + fwdZ * 0.34);
    m.yaw = parent.yaw + Math.PI * 0.25;
    m.rig.group.position.copy(m.pos);
    m.rig.group.rotation.set(0, m.yaw, 0);
    if (m.rig.inner) { m.rig.inner.rotation.set(0, 0, 0); m.rig.inner.position.set(0, 0, 0); }
    m.rig.legs.forEach((leg, i) => { if (leg) leg.rotation.x = i < 2 ? -0.45 : 0.2; });
    applyNpcExpression(m.rig, m.expression || 'smile');
    return true;
  }
  // Crawling on hands & knees nearby!
  m.carriedBy = null;
  if (m.rig.inner) {
    m.rig.inner.rotation.x = 1.05;
    m.rig.inner.position.y = 0.22;
  }
  return false;
}

export function stepDailyOutfits(pop) {
  const { day } = villageTime(pop.clock);
  if (day <= (pop._lastOutfitDay || 1)) return;
  pop._lastOutfitDay = day;
  for (const m of pop.custom.values()) {
    if (!m.rig || m.animal || m.spawner || m.profile?.ageGroup === 'baby') continue;
    const rng = mulberry32(strSeed(`${m.id}:day-outfit:${day}`));
    // Some days (~38%) their outfit randomly changes!
    if (rng() > 0.38) continue;
    m.outfitSeed = (m.outfitSeed || 0) + 1;
    const oldPos = m.pos ? m.pos.clone() : null;
    pop.models.release(m.rig);
    const spec = npcRoleById(m.role);
    m.rig = pop.models.acquire(m.role, m.variant, m.name, spec?.name || m.role, m.profile, m.outfitSeed);
    m.rig.group.name = `freeplay:${m.id}`;
    if (oldPos) m.rig.group.position.copy(oldPos);
    m.rig.group.rotation.y = m.yaw;
    applyNpcExpression(m.rig, m.expression || 'neutral');
    pop.group.add(m.rig.group);
  }
}

export function stepExpressionsAndReactions(m, dt, clock) {
  if (!m.rig || m.animal || m.spawner) return;
  if (m.huffTimer > 0) m.huffTimer = Math.max(0, m.huffTimer - dt);
  if (m.exprTimer > 0) {
    m.exprTimer -= dt;
    if (m.exprTimer <= 0) {
      // Grumpy mood stays frowning until player says sorry or something nice!
      m.expression = m.mood === 'grumpy' ? 'frown' : m.mood === 'happy' ? 'smile' : 'neutral';
    }
  }
  const targetExpr = m.mood === 'grumpy' && m.expression === 'neutral' ? 'frown' : (m.expression || 'neutral');
  applyNpcExpression(m.rig, targetExpr);
  if (m.rig.inner && !m.crawling) {
    if (targetExpr === 'laugh') m.rig.inner.position.y = Math.abs(Math.sin(clock * 14)) * 0.09;
    else if (targetExpr === 'surprised' && m.exprTimer > 2.2) m.rig.inner.position.y = 0.14;
    else m.rig.inner.position.y = 0;
  }
}

export function scanSocialPairs(allMembers) {
  const active = allMembers.filter(m => m.rig && m.pos && !m.animal && !m.spawner
    && m.profile?.ageGroup !== 'baby' && !m.launch && !m.talking && !m.recovery
    && m.huffTimer <= 0 && m.state !== 'social' && m.socialCool <= 0);
  for (let i = 0; i < active.length; i++) {
    const a = active[i]; if (a.partner) continue;
    const ta = analyzePersonality(a.profile?.personality);
    const reach = ta.chatty > 0.7 ? 5.2 : ta.shy > 0.65 ? 2.2 : 3.6;
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j]; if (b.partner) continue;
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < reach) {
        const dur = (ta.chatty > 0.7 ? 7.5 : ta.shy > 0.65 ? 3.5 : 5.5) + ((a.phase + b.phase) % 3);
        a.state = 'social'; a.partner = b; a.timer = dur; a.goal = null;
        b.state = 'social'; b.partner = a; b.timer = dur; b.goal = null;
        break;
      }
    }
  }
}
