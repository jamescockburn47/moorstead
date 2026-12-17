// Living village & player-spawned town life: uses the centralized mobMotion navigation
// engine (shared with Victorian 1900, Viking 900 AD & Multiplayer), mounted horse riders,
// neighbour socializing, blast recovery, and AI speech hooks.
import * as THREE from 'three';
import { mulberry32, strSeed } from '../noise.js';
import { unstick } from '../physics.js';
import { steerAroundObstacles, stepGroundedMob } from '../mobMotion.js';
import { isWithinMeshedView } from '../environmentFrame.js';
import { stepMobOnActiveBlocks } from './conveyor.js';
import { PopulationModels } from './population-models.js';
import { safeSurface, nearbySurface } from './population-ground.js';
import { npcRoleById, defaultNpcName, fallbackRemark } from './npc-catalogue.js';
import { pickNpc, findNearestTalkable } from './npc-pick.js';

const CAPACITY = 56, RANGE = 130;
const KINDS = ['villager', 'villager', 'villager', 'villager', 'sheep', 'sheep', 'sheep', 'sheep', 'cow', 'dog'];
const AMBIENT_ROLES = ['farmer', 'baker', 'blacksmith', 'villager'];

function angleLerp(cur, target, t) {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, t);
}

function bodyDims(spec) {
  return {
    hw: spec?.mounted ? 0.46 : spec?.animal ? 0.4 : 0.3,
    h: spec?.mounted ? 2.3 : spec?.animal ? 1.1 : 1.7,
    vel: { x: 0, y: 0, z: 0 }, onGround: true, passGate: !spec?.animal,
  };
}

export class FreeplayPopulation {
  constructor(scene, world, seed) {
    this.scene = scene; this.world = world; this.models = new PopulationModels();
    this.group = new THREE.Group(); this.group.name = 'freeplay-population'; scene.add(this.group);
    this.clock = 0; this.refresh = 0; this.socialScan = 0; this.disposed = false;
    this.seen = new Set(); this.members = []; this.custom = new Map();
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
          animal: !!spec?.animal, name: defaultNpcName(role, `${village.name}:${i}`),
          home, pos: null, rig: null, phase: random() * Math.PI * 2, yaw: random() * Math.PI * 2,
          state: 'stroll', timer: 1 + random() * 4, goal: null, partner: null, socialCool: 0,
          launch: null, recovery: 0, moved: 0, talking: false, ...bodyDims(spec),
        });
      }
    }
  }

  allMembers() { return this.custom.size ? [...this.custom.values(), ...this.members] : this.members; }
  customList() { return [...this.custom.values()]; }

  apply(transfer) {
    if (!transfer?.npcs) return;
    if (transfer.snapshot || transfer.replace) {
      for (const m of this.custom.values()) if (m.rig) { this.models.release(m.rig); m.rig = null; }
      this.custom.clear();
    }
    for (const [id, data] of transfer.npcs) {
      const existing = this.custom.get(id);
      if (!data) {
        if (existing?.rig) { this.models.release(existing.rig); existing.rig = null; }
        this.custom.delete(id);
        continue;
      }
      if (existing) continue;
      const spec = npcRoleById(data.role);
      const rng = mulberry32(strSeed(`fp-npc:${id}`));
      const displayName = data.name || defaultNpcName(data.role, id);
      this.custom.set(id, {
        id, kind: data.role, role: data.role, variant: id.slice(0, 8), custom: true,
        animal: !!spec?.animal, name: displayName,
        home: { x: data.home[0] + 0.5, y: data.home[1], z: data.home[2] + 0.5 },
        pos: null, rig: null, phase: rng() * Math.PI * 2, yaw: rng() * Math.PI * 2,
        state: 'pause', timer: 1.5 + rng() * 2, goal: null, partner: null, socialCool: 0,
        launch: null, recovery: 0, moved: 0, talking: false, ...bodyDims(spec),
      });
    }
    this.refresh = 0;
  }

  refreshVisible(player) {
    const all = this.allMembers();
    const nearby = all.filter(m => Math.hypot((m.pos || m.home).x - player.x, (m.pos || m.home).z - player.z) < RANGE);
    // Prioritize player-spawned custom town folk first, then nearest ambient residents
    nearby.sort((a, b) => (b.custom - a.custom)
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
      const ground = nearbySurface(this.world, site.x, site.z);
      if (!ground) continue;
      m.pos = new THREE.Vector3(ground.x, ground.y, ground.z);
      m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true;
      const spec = npcRoleById(m.role);
      const label = m.animal ? '' : m.name;
      const roleLabel = m.animal ? '' : (spec?.name || m.role);
      m.rig = this.models.acquire(m.custom ? m.role : m.kind, m.variant, label, roleLabel);
      m.rig.group.name = `freeplay:${m.id}`;
      m.rig.group.position.copy(m.pos);
      m.rig.group.rotation.y = m.yaw;
      this.group.add(m.rig.group);
    }
  }

  blast(event, chat = null) {
    if (this.disposed || ![event?.x, event?.y, event?.z, event?.radius].every(Number.isFinite) || event.radius <= 0 || event.radius > 64) return 0;
    if (event.id != null && this.seen.has(event.id)) return 0;
    if (event.id != null) { this.seen.add(event.id); if (this.seen.size > 128) this.seen.delete(this.seen.values().next().value); }
    let count = 0;
    for (const m of this.allMembers()) {
      if (!m.rig || !m.pos) continue;
      const dx = m.pos.x - event.x, dz = m.pos.z - event.z;
      if (Math.hypot(dx, dz) > event.radius * 1.25 || Math.abs(m.pos.y - event.y) > event.radius) continue;
      const random = mulberry32(strSeed(`${event.id}:${m.id}`));
      const angle = Math.hypot(dx, dz) < .1 ? m.phase : Math.atan2(dz, dx);
      const distance = event.radius * (1.03 + random() * .25) + 3;
      const target = nearbySurface(this.world, event.x + Math.cos(angle) * distance, event.z + Math.sin(angle) * distance)
        || nearbySurface(this.world, m.pos.x, m.pos.z);
      if (!target) continue;
      m.launch = { from: m.pos.clone(), target, age: 0, duration: 2 + random(),
        height: 5 + event.radius * (.3 + random() * .2), spin: random() > .5 ? 1 : -1 };
      m.recovery = 0; m.partner = null; m.goal = null; count++;
      if (!m.animal && chat && count <= 2) chat.speak(m, fallbackRemark(m.role, random, true), 4.5);
    }
    return count;
  }

  _pickGoal(m) {
    const spec = npcRoleById(m.role);
    const maxR = spec?.radius || 22;
    const rng = mulberry32(strSeed(`${m.id}:${Math.floor(this.clock * 2)}`));
    for (let tries = 0; tries < 8; tries++) {
      const ang = rng() * Math.PI * 2;
      const dist = 4 + rng() * Math.max(8, maxR - 4);
      const tx = m.home.x + Math.cos(ang) * dist;
      const tz = m.home.z + Math.sin(ang) * dist;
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
    if (m.state === 'social') {
      const p = m.partner;
      m.timer -= dt;
      if (!p || !p.rig || !p.pos || p.launch || m.timer <= 0 || Math.hypot(p.pos.x - m.pos.x, p.pos.z - m.pos.z) > 5.5) {
        m.state = 'stroll'; m.partner = null; m.socialCool = 18; m.timer = 3;
      } else {
        m.yaw = angleLerp(m.yaw, Math.atan2(p.pos.x - m.pos.x, p.pos.z - m.pos.z), dt * 5);
      }
      settle(); return;
    }
    if (m.state === 'pause') {
      m.timer -= dt;
      if (!m.animal && playerPos && Math.hypot(playerPos.x - m.pos.x, playerPos.z - m.pos.z) < 6) {
        m.yaw = angleLerp(m.yaw, Math.atan2(playerPos.x - m.pos.x, playerPos.z - m.pos.z), dt * 4);
      }
      if (m.timer <= 0) {
        m.state = 'stroll'; m.goal = this._pickGoal(m); m.timer = 7 + (m.phase % 6);
      }
      settle(); return;
    }
    // Strolling via the centralized mobMotion 3D steering + smooth 1-block climbing engine
    const spec = npcRoleById(m.role);
    const speed = spec?.speed || 1.45;
    m.timer -= dt;
    if (!m.goal || m.timer <= 0 || Math.hypot(m.goal.x - m.pos.x, m.goal.z - m.pos.z) < 1.35) {
      m.state = 'pause'; m.goal = null; m.timer = 2.2 + (m.phase % 4.5);
      settle(); return;
    }
    const baseAng = Math.atan2(m.goal.x - m.pos.x, m.goal.z - m.pos.z);
    const steered = steerAroundObstacles(this.world, m, baseAng, {
      isAnimal: m.animal, climbBuilt: !m.animal, ford: false, dt,
    });
    if (steered.blocked || steered.heading == null) {
      m.goal = null; m.state = 'pause'; m.timer = 1.5; settle(); return;
    }
    const vx = Math.sin(steered.heading) * speed, vz = Math.cos(steered.heading) * speed;
    const res = stepGroundedMob(this.world, m, vx, vz, dt, {
      isAnimal: m.animal, climbBuilt: !m.animal, updateYaw: false,
    });
    m.moved += res.moved;
    m.yaw = angleLerp(m.yaw, steered.heading, dt * 8);
    if (m._stuckT > 2.0) { m.goal = null; m.state = 'pause'; m.timer = 1.2; m._stuckT = 0; }
  }

  _scanSocial() {
    const active = this.allMembers().filter(m => m.rig && m.pos && !m.animal && !m.launch && !m.talking && !m.recovery && m.state !== 'social' && m.socialCool <= 0);
    for (let i = 0; i < active.length; i++) {
      const a = active[i]; if (a.partner) continue;
      for (let j = i + 1; j < active.length; j++) {
        const b = active[j]; if (b.partner) continue;
        if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < 3.4) {
          const dur = 5.5 + ((a.phase + b.phase) % 4);
          a.state = 'social'; a.partner = b; a.timer = dur; a.goal = null;
          b.state = 'social'; b.partner = a; b.timer = dur; b.goal = null;
          break;
        }
      }
    }
  }

  step(m, dt, playerPos, audio = null, playerYaw = 0) {
    const { pos, rig } = m;
    if (!isWithinMeshedView(this.world, Math.floor(pos.x), Math.floor(pos.z), playerPos, 16)) { rig.group.visible = false; return; }
    rig.group.visible = true;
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
        const landing = nearbySurface(this.world, pos.x, pos.z);
        if (landing) { pos.set(landing.x, landing.y, landing.z); m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true; m.recovery = 1.5; m.launch = null; }
      }
    } else {
      unstick(this.world, m);
      if (pos.y < 1) {
        const nearby = nearbySurface(this.world, pos.x, pos.z);
        if (nearby) { pos.set(nearby.x, nearby.y, nearby.z); m.vel.y = 0; m.onGround = true; }
        else rig.group.visible = false;
      } else {
        m.recovery = Math.max(0, m.recovery - dt);
        if (m.recovery) stepGroundedMob(this.world, m, 0, 0, dt, { isAnimal: m.animal, climbBuilt: !m.animal, updateYaw: false });
        else if (!stepMobOnActiveBlocks(this.world, m, dt)) this._steer(m, dt, playerPos);
      }
      rig.group.rotation.z = m.recovery ? Math.sin(m.recovery * 10) * .1 : 0;
    }
    const moving = m.moved > prevMoved + 0.001;
    const stride = m.launch ? Math.sin(this.clock * 16) * .75 : moving ? Math.sin(m.moved * 4.5) * .42 : 0;
    rig.legs.forEach((leg, i) => { leg.rotation.x = stride * (i % 2 ? 1 : -1); });
    if (rig.riderBody) rig.riderBody.position.y = 0.92 + (moving ? Math.abs(Math.sin(m.moved * 4.5)) * 0.07 : 0);
    rig.group.rotation.y = m.yaw;
    rig.group.position.copy(pos);
  }

  pickNpc(origin, dir, maxDist = 16) { return pickNpc(this.allMembers(), origin, dir, maxDist); }
  nearestTalkable(playerPos, camDir = null, maxDist = 16) { return findNearestTalkable(this.allMembers(), playerPos, camDir, maxDist); }

  update(dt, playerPos, audio = null, playerYaw = 0) {
    if (this.disposed || !playerPos || !Number.isFinite(dt) || dt < 0) return;
    dt = Math.min(dt, .1); this.clock += dt; this.refresh -= dt; this.socialScan -= dt;
    if (this.refresh <= 0) { this.refreshVisible(playerPos); this.refresh = .75; }
    if (this.socialScan <= 0) { this._scanSocial(); this.socialScan = 2.0; }
    for (const m of this.allMembers()) if (m.rig) this.step(m, dt, playerPos, audio, playerYaw);
  }

  stats() {
    const all = this.allMembers();
    return {
      active: all.filter(m => m.rig).length, total: all.length,
      custom: this.custom.size, flying: all.filter(m => m.launch).length, capacity: CAPACITY,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of this.allMembers()) if (m.rig) { this.models.release(m.rig); m.rig = null; }
    this.custom.clear();
    this.scene.remove(this.group); this.models.dispose(); this.seen.clear();
  }
}
