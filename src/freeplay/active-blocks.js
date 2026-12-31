// Live dynamic & active block controller for Free Play:
// Lava embers & thermal launch, Bouncy Slime trampoline, Speed Boost track, Jump Geyser updraft,
// Ice Rink skating, Conveyor Belt carry (player + blocks + ambient flow), TNT & Fireworks!
import * as THREE from 'three';
import {
  CONVEYOR_ID, LAVA_ID, SLIME_ID, SPEED_ID, GEYSER_ID, ICE_ID, FIREWORKS_ID, MAGMA_ID,
  BELT_PLAYER_SPEED, resolveConveyorDir, beltCenterNudge,
} from './conveyor.js';
import { ConveyorBlockRiders } from './conveyor-riders.js';
import { LIFT_ID, stepPlayerOnLift } from './lift-block.js';
import { FUSE_ID, FusePulseController } from './fuse-block.js';
import { TrapController } from './traps.js';
export { LIFT_ID, FUSE_ID };

const MAX_PARTS = 220;
const LIVELY_IDS = [FIREWORKS_ID, LIFT_ID, GEYSER_ID, LAVA_ID, MAGMA_ID, CONVEYOR_ID]; // blocks that give off sparks and the like
const FIREWORK_PALETTE = [0xffd84a, 0x3bf2ff, 0xff5ac8, 0x72ff64, 0xff7a34, 0xc688ff];

export class ActiveBlocksController {
  constructor(game) {
    this.game = game;
    this.particles = [];
    this.rockets = [];
    this.cooldown = 0;
    this.ambientT = 0;
    this.fwCooldown = new Map();
    this._playerBeltDir = null;
    this._playerBeltGrace = 0;
    this.pos = new Float32Array(MAX_PARTS * 3);
    this.col = new Float32Array(MAX_PARTS * 3);
    for (let i = 0; i < MAX_PARTS; i++) this.pos[i * 3 + 1] = -999;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({
      size: 0.34, vertexColors: true, transparent: true, opacity: 0.94,
      depthWrite: false, sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.name = 'freeplay-active-particles';
    game.scene.add(this.points);
    this._tmpCol = new THREE.Color();
    this.onLift = false;
    this.blockRiders = new ConveyorBlockRiders(game, this);
    this.fuses = new FusePulseController(this);
    this.traps = new TrapController(this);
  }

  _beep(f0, f1, dur = 0.16, vol = 0.12, type = 'sine') {
    const a = this.game.effects?.audio;
    if (!a || a.muted || !a.ctx || a.ctx.state !== 'running') return;
    try {
      const t0 = a.ctx.currentTime, o = a.ctx.createOscillator(), g = a.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
      g.gain.setValueAtTime(0.001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(a.ctx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
    } catch {}
  }

  spawnParticle(x, y, z, vx, vy, vz, hex, life = 1.2, gravity = 9) {
    if (this.particles.length >= MAX_PARTS) this.particles.shift();
    this._tmpCol.setHex(hex);
    this.particles.push({ x, y, z, vx, vy, vz, r: this._tmpCol.r, g: this._tmpCol.g, b: this._tmpCol.b, age: 0, life, gravity });
  }

  launchFirework(x, y, z) {
    if (this.rockets.length >= 6) return;
    const hex = FIREWORK_PALETTE[Math.floor(Math.random() * FIREWORK_PALETTE.length)];
    this.rockets.push({ x: x + 0.5, y: y + 1.1, z: z + 0.5, vy: 15 + Math.random() * 5, fuse: 0.95 + Math.random() * 0.4, hex });
    this._beep(320, 1180, 0.28, 0.09, 'triangle');
  }

  burstFirework(x, y, z, hex) {
    const hex2 = FIREWORK_PALETTE[(FIREWORK_PALETTE.indexOf(hex) + 2) % FIREWORK_PALETTE.length];
    for (let i = 0; i < 34; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      const spd = 4.5 + Math.random() * 5.5;
      this.spawnParticle(x, y, z, Math.sin(ph) * Math.cos(th) * spd, Math.cos(ph) * spd, Math.sin(ph) * Math.sin(th) * spd,
        i % 3 === 0 ? 0xffffff : (i % 2 === 0 ? hex : hex2), 1.0 + Math.random() * 0.6, 4.5);
    }
    this._beep(260, 72, 0.22, 0.14, 'sawtooth');
  }

  triggerTNT(x, y, z) {
    const g = this.game;
    if (!g.canEdit()) return false;
    g.unlockAudio();
    for (let i = 0; i < 16; i++) {
      this.spawnParticle(x + 0.5, y + 0.5, z + 0.5, (Math.random() - 0.5) * 9, 4 + Math.random() * 8, (Math.random() - 0.5) * 9,
        i % 2 ? 0xff9a28 : 0xffe872, 0.7, 14);
    }
    g.ui.message('BOOM! TNT barrel detonated!');
    return g.send('blast', { bomb: 'dynamite', center: [x, y, z] });
  }

  triggerFuse(x, y, z) { return this.fuses.trigger(x, y, z); }
  tryLaunchBlock(x, y, z, id, lookDir = null) { return this.blockRiders.tryLaunch(x, y, z, id, lookDir); }
  collectWokenBlocks(x, y, z) { return this.blockRiders.collectWokenBlocks(x, y, z); }
  spawnBlockRider(x, y, z, id, dir) { return this.blockRiders.spawn(x, y, z, id, dir); }
  clearRiders() { this.blockRiders.clear(); this.fuses.clear(); this.traps.clear(); this._playerBeltDir = null; this._playerBeltGrace = 0; }

  // Run BEFORE Player.update so conveyor belts, speed tracks, and ice rinks feed directly into
  // Player.update's wish-velocity & friction instead of fighting post-move ground damping.
  beforePlayer(dt) {
    const g = this.game, w = g.world, p = g.player;
    if (!w || !p || g.paused || !g.ready || g.vehicles?.driving) return;
    if (this.traps.beforePlayer(dt)) return;
    const px = Math.floor(p.pos.x), py = Math.floor(p.pos.y - 0.14), pz = Math.floor(p.pos.z);
    const under = w.getBlock(px, py, pz);
    const keys = g.input?.keys || {};
    const touchingSurface = !p.flying || ((p.pos.y - (py + 1)) < 0.15 && !keys.Space);

    if (under === CONVEYOR_ID && touchingSurface) {
      const moving = Math.hypot(p.vel.x, p.vel.z) > 0.6;
      const fallback = moving ? { x: p.vel.x, z: p.vel.z } : { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
      const dir = resolveConveyorDir(w, px, py, pz, this._playerBeltDir, fallback);
      this._playerBeltDir = dir;
      this._playerBeltGrace = 0.2;
      const hasInput = !!(keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD);
      const nudge = hasInput ? { x: 0, z: 0 } : beltCenterNudge(w, px, py, pz, p.pos.x, p.pos.z, dir, 2.2);
      p.surfaceCarry = { x: dir.dx * BELT_PLAYER_SPEED + nudge.x, z: dir.dz * BELT_PLAYER_SPEED + nudge.z, stepBelt: true };
      if (Math.random() < 0.35) {
        this.spawnParticle(p.pos.x + (Math.random() - 0.5) * 0.4, py + 1.06, p.pos.z + (Math.random() - 0.5) * 0.4,
          dir.dx * 3.5, 0.35, dir.dz * 3.5, 0xffdc64, 0.35, 0.5);
      }
      return;
    }

    if (this._playerBeltGrace > 0) {
      this._playerBeltGrace = Math.max(0, this._playerBeltGrace - dt);
      if (this._playerBeltGrace <= 0) this._playerBeltDir = null;
    }

    if (under === SPEED_ID && !p.flying) {
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      p.surfaceCarry = { x: fx * 15, z: fz * 15 };
      if (Math.random() < 0.6) this.spawnParticle(p.pos.x, p.pos.y + 0.2, p.pos.z, -fx * 3, 1.5, -fz * 3, 0x3ef4ff, 0.4, 3);
    } else if (under === ICE_ID && !p.flying) {
      p.iceSlip = 0.28;
    }
  }

  update(dt) {
    const g = this.game, w = g.world, p = g.player;
    if (!w || !p) return;
    this.cooldown = Math.max(0, this.cooldown - dt);

    // 1. Vertical impulses & updrafts under the player
    if (!g.paused && !g.vehicles?.driving) {
      const px = Math.floor(p.pos.x), py = Math.floor(p.pos.y - 0.14), pz = Math.floor(p.pos.z);
      const under = w.getBlock(px, py, pz);
      const inside = w.getBlock(px, Math.floor(p.pos.y + 0.25), pz);

      if ((under === SLIME_ID || inside === SLIME_ID) && !p.flying && this.cooldown <= 0) {
        p.vel.y = 18.5; p.onGround = false; this.cooldown = 0.25;
        this._beep(180, 620, 0.18, 0.13, 'sine');
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          this.spawnParticle(p.pos.x, py + 1.05, p.pos.z, Math.cos(a) * 3.5, 2.5 + Math.random() * 2, Math.sin(a) * 3.5, 0x7bff6b, 0.55, 8);
        }
      }
      if ((under === LAVA_ID || inside === LAVA_ID) && !p.flying && this.cooldown <= 0) {
        p.vel.y = 14.5; p.onGround = false; this.cooldown = 0.35;
        this._beep(420, 140, 0.24, 0.11, 'sawtooth');
        for (let i = 0; i < 14; i++) {
          this.spawnParticle(p.pos.x, py + 1.05, p.pos.z, (Math.random() - 0.5) * 5, 4 + Math.random() * 6, (Math.random() - 0.5) * 5,
            i % 2 ? 0xff7818 : 0xfff084, 0.75, 10);
        }
      }
      this.onLift = stepPlayerOnLift(p, w, g.input?.keys, (dir) => {
        if (Math.random() < 0.65) {
          this.spawnParticle(px + 0.5 + (Math.random() - 0.5) * 0.7, p.pos.y + (dir === 'up' ? 0.05 : 0.25), pz + 0.5 + (Math.random() - 0.5) * 0.7,
            0, dir === 'up' ? 5.5 : -4.5, 0, dir === 'up' ? 0x4cc9f0 : 0xffc84a, 0.55, dir === 'up' ? -0.5 : 0.5);
        }
      });
      for (let dy = 0; dy <= 10; dy++) {
        const gy = Math.floor(p.pos.y) - dy;
        if (gy < 1) break;
        const b = w.getBlock(px, gy, pz);
        if (b === GEYSER_ID) {
          if (!p.flying) { p.vel.y = Math.max(p.vel.y, 11.5); p.onGround = false; }
          if (Math.random() < 0.5) this.spawnParticle(px + 0.5 + (Math.random() - 0.5) * 0.6, gy + 1.1, pz + 0.5 + (Math.random() - 0.5) * 0.6, 0, 8, 0, 0xcff8ff, 0.9, -1);
          break;
        }
        if (b !== 0 && dy > 0) break;
      }
    }

    // 2. Step traps, gliding conveyor block riders & lit fuse pulses
    this.traps.update(dt);
    this.blockRiders.update(dt);
    this.fuses.update(dt);

    // 3. Ambient particles for nearby authored Lava / Geyser / Conveyor / Fireworks boxes
    this.ambientT -= dt;
    if (this.ambientT <= 0 && w.overrides && w.overrides.size > 0) {
      this.ambientT = 0.22;
      const px = p.pos.x, py = p.pos.y, pz = p.pos.z, now = g.elapsed || 0;
      let budget = 28;
      for (const id of LIVELY_IDS) for (const [cx, cy, cz] of w.overrides.find(id)) {
        if (budget <= 0) break;
        const d2 = (cx - px) ** 2 + (cz - pz) ** 2 + (cy - py) ** 2;
        if (d2 > 576) continue;
        budget--;
        if (id === LIFT_ID) {
          if (Math.random() < 0.3) this.spawnParticle(cx + 0.2 + Math.random() * 0.6, cy + 1.08, cz + 0.2 + Math.random() * 0.6, 0, 2.8, 0, Math.random() < 0.5 ? 0x4cc9f0 : 0xffc84a, 0.85, -0.2);
        } else if (id === LAVA_ID || id === MAGMA_ID) {
          if (Math.random() < 0.35) this.spawnParticle(cx + Math.random(), cy + 1.05, cz + Math.random(), (Math.random() - 0.5) * 0.7, 2.2 + Math.random() * 2.5, (Math.random() - 0.5) * 0.7, id === LAVA_ID ? 0xff9224 : 0xff5a18, 1.1, -0.5);
        } else if (id === GEYSER_ID) {
          this.spawnParticle(cx + 0.2 + Math.random() * 0.6, cy + 1.05, cz + 0.2 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4, 6.5 + Math.random() * 2.5, (Math.random() - 0.5) * 0.4, 0xd4fbff, 1.0, -0.4);
        } else if (id === CONVEYOR_ID) {
          if (Math.random() < 0.32) {
            const d = resolveConveyorDir(w, cx, cy, cz, null, null);
            this.spawnParticle(cx + 0.5 - d.dx * 0.35 + (Math.random() - 0.5) * 0.35, cy + 1.05, cz + 0.5 - d.dz * 0.35 + (Math.random() - 0.5) * 0.35,
              d.dx * 2.8, 0.06, d.dz * 2.8, 0xffe06b, 0.36, 0);
          }
        } else if (id === FIREWORKS_ID && d2 < 64) {
          const key = `${cx},${cy},${cz}`;
          if (now - (this.fwCooldown.get(key) || -9) > 2.6) {
            this.fwCooldown.set(key, now);
            this.launchFirework(cx, cy, cz);
          }
        }
      }
    }

    // 4. Step firework rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.y += r.vy * dt; r.vy *= Math.max(0.5, 1 - dt * 0.6); r.fuse -= dt;
      this.spawnParticle(r.x, r.y, r.z, (Math.random() - 0.5) * 0.8, -1.5, (Math.random() - 0.5) * 0.8, 0xffeaa2, 0.35, 2);
      if (r.fuse <= 0) { this.burstFirework(r.x, r.y, r.z, r.hex); this.rockets.splice(i, 1); }
    }

    // 5. Step particle buffer
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) { this.particles.splice(i, 1); continue; }
      pt.vy -= pt.gravity * dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    }
    for (let i = 0; i < MAX_PARTS; i++) {
      const pt = this.particles[i];
      if (!pt) { this.pos[i * 3 + 1] = -999; continue; }
      const fade = 1 - pt.age / pt.life;
      this.pos[i * 3] = pt.x; this.pos[i * 3 + 1] = pt.y; this.pos[i * 3 + 2] = pt.z;
      this.col[i * 3] = pt.r * fade; this.col[i * 3 + 1] = pt.g * fade; this.col[i * 3 + 2] = pt.b * fade;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.blockRiders.dispose();
    this.fuses.clear(); this.traps.fire.dispose();
    this.points.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.particles.length = 0;
    this.rockets.length = 0;
  }
}
