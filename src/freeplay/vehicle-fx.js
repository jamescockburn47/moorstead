// Vehicle driving juice: exhaust/afterburner/wake particles, banking/pitch smoothing,
// and silky exponentially-damped chase camera.
import * as THREE from 'three';

const MAX_TRAIL = 140;

export class VehicleEffects {
  constructor(scene) {
    this.particles = [];
    this.tilts = new Map();
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camInit = false;

    this.pos = new Float32Array(MAX_TRAIL * 3);
    this.col = new Float32Array(MAX_TRAIL * 3);
    for (let i = 0; i < MAX_TRAIL; i++) this.pos[i * 3 + 1] = -999;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({
      size: 0.36, vertexColors: true, transparent: true, opacity: 0.88,
      depthWrite: false, sizeAttenuation: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.name = 'freeplay-vehicle-trails';
    scene.add(this.points);
    this._col = new THREE.Color();
    this._targetPos = new THREE.Vector3();
    this._targetLook = new THREE.Vector3();
  }

  resetCamera() { this.camInit = false; }

  stepTilt(id, turn, lift, moving, boost, dt) {
    let t = this.tilts.get(id);
    if (!t) { t = { roll: 0, pitch: 0 }; this.tilts.set(id, t); }
    const targetRoll = moving ? -turn * (boost ? 0.24 : 0.16) : 0;
    const targetPitch = lift * 0.22 + (moving && boost ? 0.05 : 0);
    const k = Math.min(1, dt * 8);
    t.roll += (targetRoll - t.roll) * k;
    t.pitch += (targetPitch - t.pitch) * k;
    return t;
  }

  emit(point, yaw, mode, boost, moving) {
    if (!moving && !boost) return;
    const bx = point.x - Math.sin(yaw) * 2.1, bz = point.z + Math.cos(yaw) * 2.1;
    const count = boost ? 3 : 1;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_TRAIL) this.particles.shift();
      const hex = mode === 'plane' ? (boost ? (i % 2 ? 0xff8a24 : 0x62f4ff) : 0xdcf4ff)
        : mode === 'submarine' ? (boost ? 0x9ef8ff : 0xe4fbff)
        : (boost ? (i % 2 ? 0xff9a28 : 0xffe872) : 0xc8bfab);
      this._col.setHex(hex);
      this.particles.push({
        x: bx + (Math.random() - 0.5) * 0.7,
        y: point.y + (mode === 'car' ? 0.25 : 0.45) + (Math.random() - 0.5) * 0.3,
        z: bz + (Math.random() - 0.5) * 0.7,
        vx: -Math.sin(yaw) * (boost ? 4.5 : 1.5) + (Math.random() - 0.5) * 1.1,
        vy: mode === 'submarine' ? 1.4 + Math.random() * 0.8 : 0.5 + Math.random() * 0.9,
        vz: Math.cos(yaw) * (boost ? 4.5 : 1.5) + (Math.random() - 0.5) * 1.1,
        r: this._col.r, g: this._col.g, b: this._col.b,
        age: 0, life: boost ? 0.65 : 0.5,
      });
    }
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (let i = 0; i < MAX_TRAIL; i++) {
      const p = this.particles[i];
      if (!p) { this.pos[i * 3 + 1] = -999; continue; }
      const f = 1 - p.age / p.life;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.r * f; this.col[i * 3 + 1] = p.g * f; this.col[i * 3 + 2] = p.b * f;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  chaseCamera(camera, point, yaw, radius, boost, dt = 0.016) {
    const dist = Math.min(24, (7 + radius * 0.5) * (boost ? 1.16 : 1));
    this._targetPos.set(point.x - Math.sin(yaw) * dist, point.y + dist * 0.46, point.z + Math.cos(yaw) * dist);
    this._targetLook.set(point.x + Math.sin(yaw) * 2.5, point.y + 1.1, point.z - Math.cos(yaw) * 2.5);
    if (!this.camInit || this.camPos.distanceTo(this._targetPos) > 45) {
      this.camPos.copy(this._targetPos);
      this.camLook.copy(this._targetLook);
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-8.5 * Math.min(0.1, dt));
      this.camPos.lerp(this._targetPos, k);
      this.camLook.lerp(this._targetLook, k);
    }
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
  }

  dispose() {
    this.points.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.particles.length = 0;
    this.tilts.clear();
  }
}
