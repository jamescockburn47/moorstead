// Dynamic explosion extras: incandescent ember sparks, 3D shockwave domes,
// chained cluster sub-bursts, and distance-scaled camera shake (respecting comfort flags).
import * as THREE from 'three';
import { mulberry32, strSeed } from '../noise.js';

const MAX_SPARKS = 140;

export class BlastExtras {
  constructor(parentGroup, owner) {
    this.owner = owner;
    this.group = new THREE.Group();
    this.group.name = 'freeplay-blast-extras';
    parentGroup.add(this.group);

    this.sparks = [];
    this.domes = [];
    this.clusters = [];
    this.shakes = [];

    this.sparkPos = new Float32Array(MAX_SPARKS * 3);
    this.sparkCol = new Float32Array(MAX_SPARKS * 3);
    for (let i = 0; i < MAX_SPARKS; i++) this.sparkPos[i * 3 + 1] = -999;
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
    this.sparkMat = new THREE.PointsMaterial({
      size: 0.42, vertexColors: true, transparent: true, opacity: 0.96,
      depthWrite: false, sizeAttenuation: true,
    });
    this.sparkMesh = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkMesh.frustumCulled = false;
    this.group.add(this.sparkMesh);

    this.domeGeo = new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    this.subGeo = new THREE.IcosahedronGeometry(1, 1);
    this._col = new THREE.Color();
    this._clock = 0;
  }

  _emitSparks(x, y, z, radius, count, palette, seed) {
    if (this.owner.reducedMotion) return;
    const rng = mulberry32(seed);
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const ang = rng() * Math.PI * 2, elev = 0.25 + rng() * 1.15;
      const spd = Math.max(6, radius * (0.5 + rng() * 0.95));
      this._col.setHex(palette[i % palette.length]);
      this.sparks.push({
        x, y: y + 0.6, z,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: Math.sin(elev) * spd + 3,
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        r: this._col.r, g: this._col.g, b: this._col.b,
        age: 0, life: 0.8 + rng() * 1.1,
      });
    }
  }

  detonate(event) {
    const { x, y, z, radius, kind } = event;
    const isNova = kind === 'nova', isCluster = kind === 'cluster';
    const palette = isNova ? [0x6cf6ff, 0xff6ee8, 0xffffff, 0x2cd8f5]
      : [0xfff2a6, 0xffa62b, 0xff5a1f, 0xffdd66];
    const seed = strSeed(`fx:${event.id ?? `${x},${y},${z}`}`);
    this._emitSparks(x, y, z, radius, Math.min(48, Math.round(14 + radius * 1.4)), palette, seed);

    // Expanding 3D shockwave dome
    if (this.domes.length < 4 && !this.owner.reducedFlash) {
      const mat = new THREE.MeshBasicMaterial({
        color: isNova ? 0x62f4ff : 0xffe4aa,
        transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.domeGeo, mat);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      this.domes.push({ mesh, mat, age: 0, life: isNova ? 1.35 : Math.min(1.6, 0.55 + radius * 0.03), maxR: radius * 1.55 });
    }

    // Chained secondary cluster fireballs
    if (isCluster && this.clusters.length < 8) {
      const rng = mulberry32(seed + 77);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + rng() * 0.6, d = radius * (0.42 + rng() * 0.35);
        const mat = new THREE.MeshBasicMaterial({
          color: i % 2 ? 0xffa430 : 0xffe880, transparent: true, opacity: 0.85, depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.subGeo, mat);
        mesh.position.set(x + Math.cos(ang) * d, y + 0.5, z + Math.sin(ang) * d);
        mesh.visible = false;
        this.group.add(mesh);
        this.clusters.push({ mesh, mat, delay: 0.18 + i * 0.16, age: 0, life: 0.65, maxR: radius * 0.42, popped: false, seed: seed + i * 19 });
      }
    }

    // Distance-scaled camera shake impulse
    if (!this.owner.reducedMotion) {
      this.shakes.push({ x, y, z, radius, age: 0, life: Math.min(1.4, 0.45 + radius * 0.025) });
      if (this.shakes.length > 4) this.shakes.shift();
    }
  }

  update(dt) {
    this._clock += dt;
    // Update shockwave domes
    for (let i = this.domes.length - 1; i >= 0; i--) {
      const d = this.domes[i];
      d.age += dt;
      if (d.age >= d.life) {
        this.group.remove(d.mesh); d.mat.dispose(); this.domes.splice(i, 1); continue;
      }
      const p = d.age / d.life;
      const r = Math.max(0.2, d.maxR * (1 - (1 - p) * (1 - p)));
      d.mesh.scale.set(r, r * 0.72, r);
      d.mat.opacity = (this.owner.reducedFlash ? 0.14 : 0.42) * (1 - p) * (1 - p);
    }

    // Update cluster sub-bursts
    for (let i = this.clusters.length - 1; i >= 0; i--) {
      const c = this.clusters[i];
      if (c.delay > 0) { c.delay -= dt; continue; }
      if (!c.popped) {
        c.popped = true; c.mesh.visible = true;
        this._emitSparks(c.mesh.position.x, c.mesh.position.y, c.mesh.position.z, c.maxR * 1.4, 14, [0xfff2a6, 0xff7b22, 0xffc84a], c.seed);
      }
      c.age += dt;
      if (c.age >= c.life) {
        this.group.remove(c.mesh); c.mat.dispose(); this.clusters.splice(i, 1); continue;
      }
      const p = c.age / c.life;
      const r = Math.max(0.1, c.maxR * Math.sin(p * Math.PI));
      c.mesh.scale.setScalar(r);
      c.mat.opacity = (this.owner.reducedFlash ? 0.25 : 0.85) * (1 - p);
    }

    // Update ember sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life) { this.sparks.splice(i, 1); continue; }
      s.vy -= 14 * dt;
      s.vx *= Math.max(0.6, 1 - dt * 0.7); s.vz *= Math.max(0.6, 1 - dt * 0.7);
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    }
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i];
      if (!s) { this.sparkPos[i * 3 + 1] = -999; continue; }
      const f = 1 - s.age / s.life;
      this.sparkPos[i * 3] = s.x; this.sparkPos[i * 3 + 1] = s.y; this.sparkPos[i * 3 + 2] = s.z;
      this.sparkCol[i * 3] = s.r * f; this.sparkCol[i * 3 + 1] = s.g * f; this.sparkCol[i * 3 + 2] = s.b * f;
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.color.needsUpdate = true;

    for (let i = this.shakes.length - 1; i >= 0; i--) {
      this.shakes[i].age += dt;
      if (this.shakes[i].age >= this.shakes[i].life) this.shakes.splice(i, 1);
    }
  }

  applyShake(camPos) {
    if (this.owner.reducedMotion || !this.shakes.length) return;
    let amp = 0;
    for (const s of this.shakes) {
      const d = Math.hypot(camPos.x - s.x, camPos.y - s.y, camPos.z - s.z);
      const atten = Math.max(0, 1 - d / Math.max(24, s.radius * 4.2));
      const env = 1 - s.age / s.life;
      amp = Math.max(amp, atten * env * env * Math.min(0.42, 0.08 + s.radius * 0.009));
    }
    if (amp > 0.002) {
      camPos.x += Math.sin(this._clock * 54) * amp;
      camPos.y += Math.cos(this._clock * 67) * amp * 0.8;
      camPos.z += Math.sin(this._clock * 49 + 1.3) * amp;
    }
  }

  dispose() {
    for (const d of this.domes) { this.group.remove(d.mesh); d.mat.dispose(); }
    for (const c of this.clusters) { this.group.remove(c.mesh); c.mat.dispose(); }
    this.domes.length = 0; this.clusters.length = 0; this.sparks.length = 0; this.shakes.length = 0;
    this.sparkGeo.dispose(); this.sparkMat.dispose();
    this.domeGeo.dispose(); this.subGeo.dispose();
    this.group.removeFromParent();
  }
}
