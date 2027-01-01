// Small AI Model Autonomous Mind for Free Play Villagers:
// Periodically asks the local small AI model (/brain/api/npc/decide, gemma4npc-e4b)
// what a nearby villager wants to do next (go inside their house, head outside,
// visit a friend, follow their routine, do their hobby, or pull a cheeky surprise),
// then routes them with real 3D voxel A* pathfinding through doors and walls!
import { decideNpcAction } from '../npc.js';
import { senseNpcEnvironment, findVoxelPath } from './npc-pathfind.js';
import { villageTime, resolveHighlightRoutineGoal } from './npc-brain.js';
import { applyNpcExpression } from './npc-expressions.js';
import { safeSurface } from './population-ground.js';

export function resolveAiGoal(world, member, env, action, highlighter = null, routineText = '') {
  if (!action) return null;
  if (action === 'follow_routine' && highlighter && routineText) {
    const hlMatch = highlighter.matchText?.(routineText);
    if (hlMatch) {
      const target = resolveHighlightRoutineGoal({ world, highlighter }, member, hlMatch, routineText);
      if (target) return { target, label: member.currentActivity || `heading to ${hlMatch.label}`, allowWater: false };
    }
  }
  if (action.startsWith('visit_place:') && env.places?.length) {
    const wantedId = action.slice('visit_place:'.length);
    const pl = env.places.find(p => p.id === wantedId || p.label.toLowerCase() === wantedId.toLowerCase());
    if (pl && highlighter) {
      const spot = highlighter.findWalkableTarget(world, pl.raw, member.pos);
      if (spot) return { target: spot, label: `visiting ${pl.label}`, allowWater: false };
    }
  }
  if (action === 'go_inside_home' && env.indoorSpot) {
    return { target: env.indoorSpot, label: 'heading inside the house', allowWater: false };
  }
  if (action === 'go_outside' && env.outdoorSpot) {
    return { target: env.outdoorSpot, label: 'stepping outside for fresh air', allowWater: false };
  }
  if (action.startsWith('visit_friend:') && env.friend?.pos) {
    return { target: { x: env.friend.pos.x, y: env.friend.pos.y, z: env.friend.pos.z }, label: `going to visit ${env.friend.name}`, allowWater: false };
  }
  if (action.startsWith('chat_neighbour:') && env.neighbour?.pos) {
    return { target: { x: env.neighbour.pos.x, y: env.neighbour.pos.y, z: env.neighbour.pos.z }, label: `walking over to chat with ${env.neighbour.name}`, allowWater: false };
  }
  if (action === 'greet_player' && env.playerNear) {
    return { target: env.playerNear, label: 'coming over to say hello', allowWater: false };
  }
  if (action === 'check_river' && env.river) {
    return { target: env.river, label: 'wandering over to the water', allowWater: true };
  }
  if (action === 'chase_sheep' && env.sheep?.pos) {
    return { target: { x: env.sheep.pos.x, y: env.sheep.pos.y, z: env.sheep.pos.z }, label: 'sneaking off to chase a sheep!', allowWater: false };
  }
  if (action === 'ride_conveyor' && env.conveyor) {
    return { target: env.conveyor, label: 'sneaking onto a conveyor belt!', allowWater: false };
  }
  if (action === 'rest_here') {
    return { target: null, pause: 6.5, label: env.indoors ? 'relaxing inside' : 'taking a breather' };
  }
  // do_hobby, follow_routine, explore_village -> pick a walkable spot near home or village
  const base = action === 'follow_routine' && env.indoorSpot && env.indoors ? env.indoorSpot : member.home;
  for (let i = 0; i < 6; i++) {
    const ang = Math.random() * Math.PI * 2, dist = 4 + Math.random() * 12;
    const tx = base.x + Math.cos(ang) * dist, tz = base.z + Math.sin(ang) * dist;
    const gy = safeSurface(world, tx, tz);
    if (gy != null && Math.abs(gy - member.pos.y) <= 5) {
      const label = action === 'do_hobby' && member.profile?.hobby
        ? `doing hobby: ${member.profile.hobby}`
        : action === 'explore_village' ? 'exploring the village' : 'following daily routine';
      return { target: { x: tx, y: gy, z: tz }, label, allowWater: false };
    }
  }
  return null;
}

export class FreeplayNpcAiMind {
  constructor(game) {
    this.game = game;
    this.busy = false;
    this.cursor = 0;
    this.nextThinkAt = 4;
    this.offlineUntil = 0;
  }

  async thinkFor(member, playerPos) {
    const g = this.game;
    if (!g?.active || !member?.rig || !member.pos) return false;
    const pop = g.population;
    const env = senseNpcEnvironment(g.world, member, pop.allMembers(), playerPos, g.highlighter?.all?.() || []);
    if (!env.options.length) return false;

    const vt = villageTime(pop.villageClock ?? pop.clock);
    const p = member.profile || {};
    const routine = p.routines?.[vt.period] ? `${vt.period}: ${p.routines[vt.period]}` : `${vt.period}: free time`;
    const payload = {
      name: member.name || 'Villager',
      role: member.role || 'villager',
      age_group: p.ageGroup || 'adult',
      age: Number.isFinite(p.age) ? p.age : 30,
      personality: p.personality || 'friendly village resident',
      hobby: p.hobby || '',
      dream: p.dream || '',
      routine,
      mood: member.mood || 'neutral',
      indoors: env.indoors,
      options: env.options,
      nearby: env.notes,
    };

    const res = await decideNpcAction(payload);
    if (!g.active || !member.rig || !member.pos || member.talking || member.launch || member.dining || member.serving || member.bed) return false;
    if (!res || !res.action) return false;

    const routineText = p.routines?.[vt.period] || '';
    const resolved = resolveAiGoal(g.world, member, env, res.action, g.highlighter, routineText);
    if (!resolved) return false;

    member.currentActivity = resolved.label;
    member.aiDecision = res.action;
    if (res.mood && ['smile', 'frown', 'laugh', 'surprised', 'neutral'].includes(res.mood) && member.mood !== 'grumpy') {
      member.expression = res.mood;
      member.exprTimer = 7;
      applyNpcExpression(member.rig, res.mood);
    }

    if (resolved.pause) {
      member.state = 'pause'; member.goal = null; member.path = null; member.timer = resolved.pause;
    } else if (resolved.target) {
      const path = findVoxelPath(g.world, member.pos, resolved.target, {
        allowDoors: true, allowWater: !!resolved.allowWater, maxNodes: 320,
      });
      if (path && path.length) {
        member.path = path;
        member.goal = { ...path[0], allowWater: !!resolved.allowWater };
      } else {
        member.path = null;
        member.goal = { ...resolved.target, allowWater: !!resolved.allowWater };
      }
      member.state = 'stroll';
      member.timer = 18;
    }

    // Show a quick speech bubble (speech bubbles only — no spoken voice!)
    if (res.thought && g.npcChat && (!playerPos || Math.hypot(member.pos.x - playerPos.x, member.pos.z - playerPos.z) < 26)) {
      g.npcChat.speak(member, res.thought, 4.5);
    }
    return true;
  }

  update(dt, playerPos) {
    const g = this.game;
    if (!g?.active || this.busy || !playerPos) return;
    if (Date.now() < this.offlineUntil) return;
    this.nextThinkAt -= dt;
    if (this.nextThinkAt > 0) return;

    const candidates = (g.population?.customList?.() || []).filter(m =>
      m.rig && m.pos && !m.animal && !m.spawner && m.profile?.ageGroup !== 'baby'
      && !m.talking && !m.launch && !m.dining && !m.serving && !m.bed && m.state !== 'social' && (m.huffTimer || 0) <= 0
      && Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z) < 42
    );
    if (!candidates.length) { this.nextThinkAt = 4; return; }

    const chosen = candidates[this.cursor % candidates.length];
    this.cursor = (this.cursor + 1) % candidates.length;
    this.busy = true;
    this.nextThinkAt = Math.max(6, Math.min(14, 15 / Math.max(1, candidates.length)));

    this.thinkFor(chosen, playerPos)
      .catch(() => { this.offlineUntil = Date.now() + 25000; })
      .finally(() => { this.busy = false; });
  }

  dispose() { this.busy = false; }
}
