// Live dynamic & active block controller for Free Play:
// Lava embers & thermal launch, Bouncy Slime trampoline, Speed Boost track, Jump Geyser updraft,
// Ice Rink skating, Conveyor Belt push, TNT Barrel chain-blasts, and bursting Fireworks rockets!
import * as THREE from 'three';

const MAX_PARTS = 220;
const FIREWORK_PALETTE = [0xffd84a, 0x3bf2ff, 0xff5ac8, 0x72ff64, 0xff7a34, 0xc688ff];

export class ActiveBlocksController {
  constructor(game) {
    this.game = game;
    this.particles = [];
    this.rockets = [];
    this.cooldown = 0;
    this.ambientT = 0;
    this.fwCooldown = new Map();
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

  update(dt) {
    const g = this.game, w = g.world, p = g.player;
    if (!w || !p) return;
    this.cooldown = Math.max(0, this.cooldown - dt);

    // 1. Live active-block physics under the player (works in walk & low-hover!)
    if (!g.paused && !g.vehicles?.driving) {
      const px = Math.floor(p.pos.x), py = Math.floor(p.pos.y - 0.12), pz = Math.floor(p.pos.z);
      const under = w.getBlock(px, py, pz);
      const inside = w.getBlock(px, Math.floor(p.pos.y + 0.25), pz);

      // Bouncy Slime Pad (211): super trampoline bounce!
      if ((under === 211 || inside === 211) && !p.flying && this.cooldown <= 0) {
        p.vel.y = 18.5; p.onGround = false; this.cooldown = 0.25;
        this._beep(180, 620, 0.18, 0.13, 'sine');
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          this.spawnParticle(p.pos.x, py + 1.05, p.pos.z, Math.cos(a) * 3.5, 2.5 + Math.random() * 2, Math.sin(a) * 3.5, 0x7bff6b, 0.55, 8);
        }
      }
      // Molten Lava (210): fiery thermal launch + glowing sparks!
      if ((under === 210 || inside === 210) && !p.flying && this.cooldown <= 0) {
        p.vel.y = 14.5; p.onGround = false; this.cooldown = 0.35;
        this._beep(420, 140, 0.24, 0.11, 'sawtooth');
        for (let i = 0; i < 14; i++) {
          this.spawnParticle(p.pos.x, py + 1.05, p.pos.z, (Math.random() - 0.5) * 5, 4 + Math.random() * 6, (Math.random() - 0.5) * 5,
            i % 2 ? 0xff7818 : 0xfff084, 0.75, 10);
        }
      }
      // Speed Boost Track (212): turbo surge forward!
      if (under === 212 && !p.flying) {
        const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
        p.vel.x = fx * 17; p.vel.z = fz * 17;
        if (Math.random() < 0.6) this.spawnParticle(p.pos.x, p.pos.y + 0.2, p.pos.z, -fx * 3, 1.5, -fz * 3, 0x3ef4ff, 0.4, 3);
      }
      // Ice Rink (215): super-smooth frictionless glide!
      if (under === 215 && !p.flying) {
        p.vel.x *= 1 + Math.min(0.22, dt * 3.4);
        p.vel.z *= 1 + Math.min(0.22, dt * 3.4);
        const maxS = 14, sp = Math.hypot(p.vel.x, p.vel.z);
        if (sp > maxS) { p.vel.x *= maxS / sp; p.vel.z *= maxS / sp; }
      }
      // Conveyor Belt (216): steady directional carry (+Z)
      if (under === 216 && !p.flying) { p.vel.z += 7.5 * dt * 8; p.vel.z = Math.min(7.5, p.vel.z); }

      // Jump Geyser (214): scan up to 10 blocks down for an updraft column!
      for (let dy = 0; dy <= 10; dy++) {
        const gy = Math.floor(p.pos.y) - dy;
        if (gy < 1) break;
        const b = w.getBlock(px, gy, pz);
        if (b === 214) {
          if (!p.flying) { p.vel.y = Math.max(p.vel.y, 11.5); p.onGround = false; }
          if (Math.random() < 0.5) this.spawnParticle(px + 0.5 + (Math.random() - 0.5) * 0.6, gy + 1.1, pz + 0.5 + (Math.random() - 0.5) * 0.6, 0, 8, 0, 0xcff8ff, 0.9, -1);
          break;
        }
        if (b !== 0 && dy > 0) break;
      }
    }

    // 2. Ambient particles for nearby authored Lava / Geyser / Fireworks boxes (cheap sparse scan)
    this.ambientT -= dt;
    if (this.ambientT <= 0 && w.overrides && w.overrides.size > 0) {
      this.ambientT = 0.22;
      const px = p.pos.x, py = p.pos.y, pz = p.pos.z, now = g.elapsed || 0;
      let budget = 24;
      for (const [cx, cy, cz, id] of w.overrides.cells()) {
        if (budget <= 0) break;
        if (id !== 210 && id !== 214 && id !== 217 && id !== 223) continue;
        const d2 = (cx - px) ** 2 + (cz - pz) ** 2 + (cy - py) ** 2;
        if (d2 > 576) continue; // within 24 blocks
        budget--;
        if (id === 210 || id === 223) {
          if (Math.random() < 0.35) this.spawnParticle(cx + Math.random(), cy + 1.05, cz + Math.random(), (Math.random() - 0.5) * 0.7, 2.2 + Math.random() * 2.5, (Math.random() - 0.5) * 0.7, id === 210 ? 0xff9224 : 0xff5a18, 1.1, -0.5);
        } else if (id === 214) {
          this.spawnParticle(cx + 0.2 + Math.random() * 0.6, cy + 1.05, cz + 0.2 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4, 6.5 + Math.random() * 2.5, (Math.random() - 0.5) * 0.4, 0xd4fbff, 1.0, -0.4);
        } else if (id === 217 && d2 < 64) {
          const key = `${cx},${cy},${cz}`;
          if (now - (this.fwCooldown.get(key) || -9) > 2.6) {
            this.fwCooldown.set(key, now);
            this.launchFirework(cx, cy, cz);
          }
        }
      }
    }

    // 3. Step firework rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.y += r.vy * dt; r.vy *= Math.max(0.5, 1 - dt * 0.6); r.fuse -= dt;
      this.spawnParticle(r.x, r.y, r.z, (Math.random() - 0.5) * 0.8, -1.5, (Math.random() - 0.5) * 0.8, 0xffeaa2, 0.35, 2);
      if (r.fuse <= 0) { this.burstFirework(r.x, r.y, r.z, r.hex); this.rockets.splice(i, 1); }
    }

    // 4. Step particle buffer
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
    this.points.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.particles.length = 0;
    this.rockets.length = 0;
  }
}
