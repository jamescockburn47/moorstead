// Living village & player-spawned town life for Free Play.
import * as THREE from 'three';
import { mulberry32, strSeed } from '../noise.js';
import { unstick } from '../physics.js';
import { steerAroundObstacles, stepGroundedMob } from '../mobMotion.js';
import { isWithinMeshedView } from '../environmentFrame.js';
import { applyNpcLod, consumeLodDt } from '../npcLod.js';
import { CrowdBatch } from '../crowdBatch.js';
import { stepMobOnActiveBlocks } from './conveyor.js';
import { PopulationModels } from './population-models.js';
import { safeSurface, nearbySurface, spawnSpotForNpc } from './population-ground.js';
import { npcRoleById, defaultNpcName, fallbackRemark } from './npc-catalogue.js';
import { normalizeProfile, lookupLocalProfile, analyzePersonality } from './npc-profile.js';
import { pickSmartGoal, advanceRouteGoal, recoverStuckRoute, stepBabyBehavior, stepDailyOutfits,
  stepPenSpawners, stepExpressionsAndReactions, scanSocialPairs } from './npc-brain.js';
import { findVoxelPath } from './npc-pathfind.js';
import { bumpPopulation, stepBounced } from './population-solid.js';
import { pickNpc, findNearestTalkable } from './npc-pick.js';

const CAPACITY = 100, RANGE = 130;
const KINDS = ['villager', 'villager', 'villager', 'villager', 'sheep', 'sheep', 'sheep', 'sheep', 'cow', 'dog'];
const AMBIENT_ROLES = ['farmer', 'baker', 'blacksmith', 'villager'];

function angleLerp(cur, target, t) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, t);
}

function bodyDims(spec, profile = null) {
  const ag = profile?.ageGroup;
  return {
    hw: spec?.mounted ? 0.46 : spec?.animal ? 0.4 : ag === 'baby' ? 0.2 : 0.3,
    h: spec?.mounted ? 2.3 : spec?.animal ? 1.1 : ag === 'baby' ? 0.85 : ag === 'child' ? 1.3 : 1.7,
    vel: { x: 0, y: 0, z: 0 }, onGround: true, passGate: !spec?.animal,
  };
}

export class FreeplayPopulation {
  constructor(scene, world, seed, doors = null) {
    this.scene = scene; this.world = world; this.doors = doors; this.group = new THREE.Group();
    this.group.name = 'freeplay-population'; scene.add(this.group); this.models = new PopulationModels(new CrowdBatch(this.group));
    this.clock = 0; this.refresh = 0; this.socialScan = 0; this.disposed = false;
    this._lastOutfitDay = 1; this._spawnerTick = 1.5;
    this.seen = new Set(); this.members = []; this.custom = new Map(); this.penAnimals = [];
    const villages = (world.gen?.geo?.villages || []).slice(0, 64);
    for (const village of villages) {
      const random = mulberry32(strSeed(`${seed}:${village.name}`));
      for (let i = 0; i < KINDS.length; i++) {
        const angle = i / KINDS.length * Math.PI * 2 + random() * .3;
        const radius = i < 4 ? 6 + random() * 9 : 18 + random() * 14;
        const home = { x: village.x + Math.cos(angle) * radius, z: village.z + Math.sin(angle) * radius };
        const role = i < 4 ? AMBIENT_ROLES[i] : KINDS[i];
        const spec = npcRoleById(role);
        this.members.push({
          id: `${village.name}:${i}`, kind: KINDS[i], role, variant: i < 4 ? i : 0, custom: false,
          animal: !!spec?.animal, spawner: false, name: defaultNpcName(role, `${village.name}:${i}`),
          profile: null, home, pos: null, rig: null, phase: random() * Math.PI * 2, yaw: random() * Math.PI * 2,
          state: 'stroll', timer: 1 + random() * 4, goal: null, partner: null, socialCool: 0,
          mood: 'neutral', expression: 'neutral', exprTimer: 0, huffTimer: 0, outfitSeed: 0,
          launch: null, recovery: 0, moved: 0, talking: false, ...bodyDims(spec),
        });
      }
    }
  }

  allMembers() {
    const base = this.penAnimals.length ? [...this.penAnimals, ...this.members] : this.members;
    return this.custom.size ? [...this.custom.values(), ...base] : base;
  }
  customList() { return [...this.custom.values()]; }

  apply(transfer) {
    if (!transfer?.npcs) return;
    if (transfer.snapshot || transfer.replace) {
      for (const m of this.custom.values()) if (m.rig) { this.models.release(m.rig); m.rig = null; }
      for (const a of this.penAnimals) if (a.rig) { this.models.release(a.rig); a.rig = null; }
      this.custom.clear(); this.penAnimals.length = 0;
    }
    for (const [id, data] of transfer.npcs) {
      const existing = this.custom.get(id);
      if (!data) {
        if (existing?.rig) { this.models.release(existing.rig); existing.rig = null; }
        this.custom.delete(id);
        continue;
      }
      if (existing) { existing.job = data.job || null; continue; }
      const rawProfile = data.profile || lookupLocalProfile({ id, role: data.role, name: data.name, home: data.home });
      const profile = rawProfile ? normalizeProfile(rawProfile, data.role) : null;
      const spec = npcRoleById(data.role);
      const rng = mulberry32(strSeed(`fp-npc:${id}`));
      const displayName = data.name || defaultNpcName(data.role, id, profile?.gender, profile?.ageGroup);
      const traits = analyzePersonality(profile?.personality);
      this.custom.set(id, {
        id, kind: data.role, role: data.role, variant: id.slice(0, 8), custom: true,
        animal: !!spec?.animal, spawner: !!spec?.spawner, name: displayName, profile, job: data.job || null,
        home: { x: data.home[0] + 0.5, y: data.home[1], z: data.home[2] + 0.5 },
        pos: null, rig: null, phase: rng() * Math.PI * 2, yaw: rng() * Math.PI * 2,
        state: 'pause', timer: 1.5 + rng() * 2, goal: null, partner: null, socialCool: 0,
        mood: traits.grumpy > 0.7 ? 'grumpy' : 'neutral',
        expression: traits.grumpy > 0.7 ? 'frown' : 'neutral',
        exprTimer: 0, huffTimer: 0, outfitSeed: 0, crawling: false,
        launch: null, recovery: 0, moved: 0, talking: false, ...bodyDims(spec, profile),
      });
    }
    this.refresh = 0;
  }

  refreshVisible(player) {
    const all = this.allMembers();
    const nearby = all.filter(m => Math.hypot((m.pos || m.home).x - player.x, (m.pos || m.home).z - player.z) < RANGE);
    nearby.sort((a, b) => (b.custom - a.custom) || (!!b.penHome - !!a.penHome)
      || (Math.hypot((a.pos || a.home).x - player.x, (a.pos || a.home).z - player.z)
        - Math.hypot((b.pos || b.home).x - player.x, (b.pos || b.home).z - player.z)));
    const selected = new Set(nearby.slice(0, CAPACITY));
    for (const m of all) {
      if (!selected.has(m)) {
        if (m.rig) { this.models.release(m.rig); m.rig = null; m.launch = null; m.partner = null; }
        continue;
      }
      if (m.rig) continue;
      const site = m.pos || m.home;
      const ground = m.spawner ? { x: m.home.x, y: m.home.y, z: m.home.z }
        : (m.custom ? spawnSpotForNpc(this.world, site) : nearbySurface(this.world, site.x, site.z));
      if (!ground) continue;
      m.pos = new THREE.Vector3(ground.x, ground.y, ground.z);
      m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true;
      const spec = npcRoleById(m.role);
      const label = m.spawner ? (m.name || spec?.name) : m.animal ? '' : m.name;
      const ageBit = m.profile && !m.animal ? `${m.profile.ageGroup} · ${m.profile.age}` : '';
      const roleLabel = m.spawner ? 'Pen Spawner' : m.animal ? '' : (ageBit ? `${spec?.name || m.role} (${ageBit})` : (spec?.name || m.role));
      m.rig = this.models.acquire(m.custom ? m.role : m.kind, m.variant, label, roleLabel, m.profile, m.outfitSeed || 0);
      m.rig.group.name = `freeplay:${m.id}`; m.rig.group.position.copy(m.pos); m.rig.group.rotation.y = m.yaw; this.group.add(m.rig.group);
    }
  }

  blast(event, chat = null) {
    if (this.disposed || ![event?.x, event?.y, event?.z, event?.radius].every(Number.isFinite) || event.radius <= 0 || event.radius > 64) return 0;
    if (event.id != null && this.seen.has(event.id)) return 0;
    if (event.id != null) { this.seen.add(event.id); if (this.seen.size > 128) this.seen.delete(this.seen.values().next().value); }
    let count = 0;
    for (const m of this.allMembers()) {
      if (!m.rig || !m.pos || m.spawner) continue;
      const dx = m.pos.x - event.x, dz = m.pos.z - event.z;
      if (Math.hypot(dx, dz) > event.radius * 1.25 || Math.abs(m.pos.y - event.y) > event.radius) continue;
      const random = mulberry32(strSeed(`${event.id}:${m.id}`));
      const angle = Math.hypot(dx, dz) < .1 ? m.phase : Math.atan2(dz, dx);
      const distance = event.radius * (1.03 + random() * .25) + 3;
      const target = nearbySurface(this.world, event.x + Math.cos(angle) * distance, event.z + Math.sin(angle) * distance) || nearbySurface(this.world, m.pos.x, m.pos.z);
      if (!target) continue;
      m.launch = { from: m.pos.clone(), target, age: 0, duration: 2 + random(), height: 5 + event.radius * (.3 + random() * .2), spin: random() > .5 ? 1 : -1 };
      m.recovery = 0; m.partner = null; m.goal = null; m.path = null; m.expression = 'surprised'; m.exprTimer = 5; count++;
      if (!m.animal && chat && count <= 2) chat.speak(m, fallbackRemark(m.role, random, true), 4.5);
    }
    return count;
  }

  _pickGoal(m) {
    const smart = pickSmartGoal(this, m);
    if (smart) return smart;
    const maxR = m.profile?.ageGroup === 'baby' ? 5 : (npcRoleById(m.role)?.radius || 22);
    const rng = mulberry32(strSeed(`${m.id}:${Math.floor(this.clock * 2)}`));
    for (let tries = 0; tries < 8; tries++) {
      const ang = rng() * Math.PI * 2, dist = 3 + rng() * Math.max(6, maxR - 3);
      const tx = m.home.x + Math.cos(ang) * dist, tz = m.home.z + Math.sin(ang) * dist;
      const gy = safeSurface(this.world, tx, tz);
      if (gy != null && Math.abs(gy - m.pos.y) <= 5) return { x: tx, y: gy, z: tz };
    }
    return null;
  }

  _steer(m, dt, playerPos) {
    if (m.socialCool > 0) m.socialCool -= dt;
    const settle = () => stepGroundedMob(this.world, m, 0, 0, dt, { isAnimal: m.animal, climbBuilt: !m.animal, updateYaw: false });
    if (m.talking) {
      if (playerPos) m.yaw = angleLerp(m.yaw, Math.atan2(playerPos.x - m.pos.x, playerPos.z - m.pos.z), dt * 6);
      settle(); return;
    }
    const traits = analyzePersonality(m.animal ? m.profile?.animalPersonality : m.profile?.personality);
    if (m.state === 'social') {
      const p = m.partner;
      m.timer -= dt;
      if (!p || !p.rig || !p.pos || p.launch || m.timer <= 0 || Math.hypot(p.pos.x - m.pos.x, p.pos.z - m.pos.z) > 5.5) {
        m.state = 'stroll'; m.partner = null; m.socialCool = traits.chatty > 0.7 ? 10 : traits.shy > 0.65 ? 28 : 18; m.timer = 3;
      } else {
        m.yaw = angleLerp(m.yaw, Math.atan2(p.pos.x - m.pos.x, p.pos.z - m.pos.z), dt * 5);
      }
      settle(); return;
    }
    if (m.state === 'pause') {
      m.timer -= dt;
      if (!m.animal && playerPos && Math.hypot(playerPos.x - m.pos.x, playerPos.z - m.pos.z) < 6 && m.huffTimer <= 0) {
        m.yaw = angleLerp(m.yaw, Math.atan2(playerPos.x - m.pos.x, playerPos.z - m.pos.z), dt * 4);
      }
      if (m.timer <= 0 || m.huffTimer > 0) {
        m.state = 'stroll'; m.path = null; m.goal = this._pickGoal(m); m.timer = (traits.sleepy > 0.6 ? 5 : 7) + (m.phase % 6);
        if (m.goal && !m.animal && m.custom) {
          const p = findVoxelPath(this.world, m.pos, m.goal, { allowDoors: true, allowWater: !!m.goal.allowWater, maxNodes: 220 });
          if (p && p.length) { m.path = p; m.goal = { ...p[0], allowWater: !!m.goal.allowWater }; m.timer = 16; }
        }
      }
      settle(); return;
    }
    const spec = npcRoleById(m.role);
    let speed = (spec?.speed || 1.45) * (m.profile?.ageGroup === 'baby' ? 0.42 : m.profile?.ageGroup === 'elderly' ? 0.78 : 1);
    if (m.huffTimer > 0) speed *= 1.45;
    else if (m.animal && traits.cheeky > 0.65) speed *= 1.3;
    else if (m.animal && traits.sleepy > 0.65) speed *= 0.6;
    m.timer -= dt;
    if (m.path?.length && m.goal && Math.hypot(m.goal.x - m.pos.x, m.goal.z - m.pos.z) < 0.72) {
      m.path.shift();
      m.goal = m.path.length ? { ...m.path[0], allowWater: !!m.goal.allowWater } : null;
    }
    if (!m.goal || m.timer <= 0 || (!m.path?.length && Math.hypot(m.goal.x - m.pos.x, m.goal.z - m.pos.z) < 1.35)) {
      if (m.timer > 0 && advanceRouteGoal(this.world, m)) { settle(); return; }
      m.state = 'pause'; m.goal = null; m.path = null; m.routeQueue = null; m.timer = (2.2 + (m.phase % 4.5)) * (traits.sleepy > 0.65 ? 2.1 : traits.cheeky > 0.65 ? 0.55 : 1);
      settle(); return;
    }
    const wantAng = Math.atan2(m.goal.x - m.pos.x, m.goal.z - m.pos.z);
    this.doors?.openAheadForNpc(m, wantAng);
    const steered = steerAroundObstacles(this.world, m, wantAng, { isAnimal: m.animal, climbBuilt: !m.animal, ford: !!m.goal.allowWater, dt });
    if (steered.blocked || steered.heading == null) { recoverStuckRoute(this.world, m); settle(); return; }
    const res = stepGroundedMob(this.world, m, Math.sin(steered.heading) * speed, Math.cos(steered.heading) * speed, dt, { isAnimal: m.animal, climbBuilt: !m.animal, updateYaw: false });
    m.moved += res.moved; m.yaw = angleLerp(m.yaw, steered.heading, dt * 8);
    if (m._stuckT > 1.8) recoverStuckRoute(this.world, m);
  }

  _scanSocial() { scanSocialPairs(this.allMembers()); }

  step(m, dt, playerPos, audio = null, playerYaw = 0) {
    const { pos, rig } = m;
    if (!isWithinMeshedView(this.world, Math.floor(pos.x), Math.floor(pos.z), playerPos, 16)) { rig.group.visible = false; return; }
    rig.group.visible = true;
    const dxp = pos.x - playerPos.x, dzp = pos.z - playerPos.z, distSq = dxp * dxp + dzp * dzp;
    const lodTier = applyNpcLod(rig, distSq);
    dt = consumeLodDt(m, dt, distSq);
    if (!dt) return;
    if (m.spawner) {
      if (rig.badge) { rig.badge.rotation.y = this.clock * 1.1; rig.badge.position.y = 1.56 + Math.sin(this.clock * 2.5) * 0.08; }
      rig.group.position.copy(pos); return;
    }
    if (stepBabyBehavior(this, m, dt)) return;
    const prevMoved = m.moved;
    if (m.animal && audio && playerPos && !m.launch) {
      m.voiceT = (m.voiceT ?? (4 + (m.phase % 10))) - dt;
      if (m.voiceT <= 0) {
        m.voiceT = 8 + Math.random() * 14;
        const dist = Math.hypot(pos.x - playerPos.x, pos.y - playerPos.y, pos.z - playerPos.z);
        if (dist < 28) audio.mobAmbient(m.role, dist, pos, playerPos, playerYaw);
      }
    }
    if (m.launch) {
      const launch = m.launch; launch.age += dt;
      const t = Math.min(1, launch.age / launch.duration);
      pos.set(launch.from.x + (launch.target.x - launch.from.x) * t,
        launch.from.y + (launch.target.y - launch.from.y) * t + Math.sin(t * Math.PI) * launch.height,
        launch.from.z + (launch.target.z - launch.from.z) * t);
      rig.group.rotation.z = Math.sin(t * Math.PI) * Math.PI * 2 * launch.spin;
      if (t === 1) {
        const l = nearbySurface(this.world, pos.x, pos.z);
        if (l) { pos.set(l.x, l.y, l.z); m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true; m.recovery = 1.5; m.launch = null; }
      }
    } else if (!this.tables?.step(m, dt) && !this.beds?.step(m, dt)) {
      unstick(this.world, m);
      if (pos.y < 1) {
        const n = nearbySurface(this.world, pos.x, pos.z);
        if (n) { pos.set(n.x, n.y, n.z); m.vel.y = 0; m.onGround = true; } else rig.group.visible = false;
      } else {
        m.recovery = Math.max(0, m.recovery - dt);
        if (m.recovery) stepGroundedMob(this.world, m, 0, 0, dt, { isAnimal: m.animal, climbBuilt: !m.animal, updateYaw: false });
        else if (!stepMobOnActiveBlocks(this.world, m, dt) && !stepBounced(this.world, m, dt)) this._steer(m, dt, playerPos);
      }
      rig.group.rotation.z = m.recovery ? Math.sin(m.recovery * 10) * .1 : 0;
    }
    if (lodTier === 0) stepExpressionsAndReactions(m, dt, this.clock);
    const moving = m.moved > prevMoved + 0.001, stride = m.launch ? Math.sin(this.clock * 16) * .75 : moving ? Math.sin(m.moved * 4.5) * .42 : 0;
    rig.legs.forEach((leg, i) => { if (leg) leg.rotation.x = stride * (i % 2 ? 1 : -1); });
    if (rig.riderBody) rig.riderBody.position.y = 0.92 + (moving ? Math.abs(Math.sin(m.moved * 4.5)) * 0.07 : 0);
    rig.group.rotation.y = m.yaw; rig.group.position.copy(pos); this.tables?.pose(m); this.beds?.pose(m);
  }

  pickNpc(origin, dir, maxDist = 16) { return pickNpc(this.allMembers().filter(m => !m.spawner), origin, dir, maxDist); }
  nearestTalkable(playerPos, camDir = null, maxDist = 16) { return findNearestTalkable(this.allMembers().filter(m => !m.spawner), playerPos, camDir, maxDist); }
  update(dt, playerPos, audio = null, playerYaw = 0, visitors = []) {
    if (this.disposed || !playerPos || !Number.isFinite(dt) || dt < 0) return;
    dt = Math.min(dt, .1); this.clock += dt; this.refresh -= dt; this.socialScan -= dt;
    stepDailyOutfits(this); stepPenSpawners(this, dt); bumpPopulation(this, dt, visitors);
    if (this.refresh <= 0) { this.refreshVisible(playerPos); this.refresh = .75; }
    if (this.socialScan <= 0) { this._scanSocial(); this.socialScan = 2.0; } this.tables?.update(dt, playerPos); this.beds?.update(dt, playerPos);
    for (const m of this.custom.values()) if (m.rig) this.step(m, dt, playerPos, audio, playerYaw);
    for (const m of this.penAnimals) if (m.rig) this.step(m, dt, playerPos, audio, playerYaw);
    for (const m of this.members) if (m.rig) this.step(m, dt, playerPos, audio, playerYaw);
    this.models.crowd.sync();
  }
  stats() { const all = this.allMembers(); return { active: all.filter(m => m.rig).length, total: all.length, custom: this.custom.size, flying: all.filter(m => m.launch).length, bumps: this.bumps || 0, capacity: CAPACITY }; }
  dispose() { if (this.disposed) return; this.disposed = true; for (const m of this.allMembers()) if (m.rig) { this.models.release(m.rig); m.rig = null; } this.custom.clear(); this.penAnimals.length = 0; this.scene.remove(this.group); this.models.dispose(); this.seen.clear(); }
}
