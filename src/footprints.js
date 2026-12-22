// footprints.js — boot and hoof prints pressed into the snow.
// StepTracker (pure) turns each walker's own movement into alternating left/right steps;
// TrampleBuffer (pure) keeps a bounded, ageing list; Footprints draws them all in ONE
// instanced mesh. The same step event drives the snow crunch, so what tha hears is
// what tha sees.
import * as THREE from 'three';
import { HEIGHT, isOpaque } from './defs.js';
import { printOnSnow, snowCoverAt } from './snow.js';

const STEP = 1.2;       // min blocks between prints
const JUMP = 2.5;       // a bigger move in one update is a teleport or a respawn, not a stride
const LIFE = 420;       // seconds a print lasts — a well-trod path holds through t' morning
const CAP = 768;        // every print drawn, all walkers together
const OWN_CAP = 448;    // of which the player's own trail, so a busy village can't erase it
const LATERAL = 0.15;   // half the gap between left and right boots
const REDRAW = 2;       // seconds between fade refreshes when nobody has stepped

export class TrampleBuffer {
  constructor(cap = CAP) { this.cap = cap; this.prints = []; }
  add(p) {
    this.prints.push(p);
    if (this.prints.length > this.cap) this.prints.shift();
  }
  mark(x, z, now) {
    const last = this.prints[this.prints.length - 1];
    if (last && Math.hypot(last.x - x, last.z - z) < STEP) return;
    this.add({ x, z, t: now, h: last ? Math.atan2(x - last.x, z - last.z) : 0 });
  }
  alive(now) { return this.prints.filter(p => now - p.t < LIFE); }
  // age fraction [0,1] for a print at `now` — 0 fresh, 1 about to vanish
  age(p, now) { const a = (now - p.t) / LIFE; return a < 0 ? 0 : a > 1 ? 1 : a; }
}

// Stride per individual. Distance is measured from that walker's own last step, so a
// crowd can't trip each other's stride and a standing walker never prints.
export class StepTracker {
  constructor() { this.walkers = new Map(); this.tick = 0; }
  begin() { this.tick++; }
  // Returns the new print { x, z, h, side }, or null.
  step(key, x, z, grounded = true, stride = STEP) {
    let w = this.walkers.get(key);
    if (!grounded) { if (w) this.walkers.delete(key); return null; } // re-anchor on landing
    if (!w) { this.walkers.set(key, { ax: x, az: z, px: x, pz: z, side: 1, tick: this.tick }); return null; }
    w.tick = this.tick;
    const moved = Math.hypot(x - w.px, z - w.pz);
    w.px = x; w.pz = z;
    if (moved > JUMP) { w.ax = x; w.az = z; return null; }
    const dx = x - w.ax, dz = z - w.az;
    if (dx * dx + dz * dz < stride * stride) return null;
    const h = Math.atan2(dx, dz);
    w.ax = x; w.az = z; w.side = -w.side;
    return { x: x + Math.cos(h) * LATERAL * w.side, z: z - Math.sin(h) * LATERAL * w.side, h, side: w.side };
  }
  // forget walkers that weren't offered this tick (left, died, boarded a train)
  end() { for (const [k, w] of this.walkers) if (w.tick !== this.tick) this.walkers.delete(k); }
  clear() { this.walkers.clear(); }
}

// Is (x, y, z) a walker's feet on open ground that is visibly white? Uses the block actually
// stood on, so platforms and roofs count and bridges, rooms and open water don't.
export function snowUnderfoot(world, x, y, z, accum) {
  const bx = Math.floor(x), bz = Math.floor(z), top = Math.floor(y - 0.1) + 1;
  if (Math.abs(y - top) > 0.2 || !printOnSnow(top, accum)) return false;
  if (snowCoverAt(x, z, top, accum) < 0.35) return false;
  if (!isOpaque(world.getBlock(bx, top - 1, bz))) return false;
  for (let h = top; h < HEIGHT; h++) if (isOpaque(world.getBlock(bx, h, bz))) return false; // sheltered
  const geo = world.gen && world.gen.geo;
  const rail = geo && geo.railInfo && geo.railInfo(x, z);
  if (rail && rail.d < 1.6) return false; // sleepers and ballast, and anyone aboard a train
  const road = geo && geo.roadInfo && geo.roadInfo(x, z);
  return !(road && road.d < 1.1);         // the laid lane is swept
}

// Sole and heel, toe toward +Z, lying flat. Two quads keep the voxel look.
function bootGeometry() {
  const pos = [], idx = [];
  for (const [w, z0, z1] of [[0.12, -0.02, 0.27], [0.095, -0.24, -0.08]]) {
    const o = pos.length / 3;
    pos.push(-w, 0, z0, w, 0, z0, w, 0, z1, -w, 0, z1);
    idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
const FOOT_GEOM = bootGeometry();
// The print MULTIPLIES the snow beneath (dst × colour): a shadow by day, dusk or lamplight,
// where a painted colour would glow on dark snow. White leaves the snow untouched.
const FOOT_MAT = new THREE.MeshBasicMaterial({
  color: 0xffffff, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});
const FRESH = new THREE.Color(0.24, 0.29, 0.42); // pressed, shadow-blue
const FADED = new THREE.Color(1, 1, 1);          // filled in again: invisible
const UP = new THREE.Vector3(0, 1, 0);

export class Footprints {
  // onStep(walker, print) fires for each step taken on visible snow
  constructor(scene, world, onStep = null) {
    this.scene = scene; this.world = world; this.onStep = onStep;
    this.steps = new StepTracker();
    this.own = new TrampleBuffer(OWN_CAP);
    this.buf = new TrampleBuffer(CAP - OWN_CAP);
    this.mesh = null; this.timer = 0; this.dirty = false;
  }
  // walkers: [{ key, x, y, z, grounded, own, size }] — size 1 for boots, smaller for beasts
  update(dt, now, walkers, snowAccum = 1) {
    this.steps.begin();
    for (const w of walkers) {
      const p = this.steps.step(w.key, w.x, w.z, w.grounded !== false, STEP * (w.size < 1 ? 0.75 : 1));
      if (!p || !snowUnderfoot(this.world, w.x, w.y, w.z, snowAccum)) continue;
      p.y = Math.floor(w.y - 0.1) + 1.02; p.t = now; p.size = w.size || 1;
      // a boot over the edge of a step would hang in the air: tuck it back under the walker
      if (Math.floor(p.x) !== Math.floor(w.x) || Math.floor(p.z) !== Math.floor(w.z)) {
        if (!isOpaque(this.world.getBlock(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z)))) { p.x = w.x; p.z = w.z; }
      }
      (w.own ? this.own : this.buf).add(p);
      this.dirty = true;
      if (this.onStep) this.onStep(w, p);
    }
    this.steps.end();
    this.timer -= dt;
    if (!this.dirty && this.timer > 0) return;
    this.dirty = false; this.timer = REDRAW;
    this.rebuild(now);
  }
  rebuild(now) {
    this.own.prints = this.own.alive(now); this.buf.prints = this.buf.alive(now);
    const total = this.own.prints.length + this.buf.prints.length;
    if (!total) { if (this.mesh) this.mesh.visible = false; return; }
    if (!this.mesh) {
      this.mesh = new THREE.InstancedMesh(FOOT_GEOM, FOOT_MAT, CAP);
      this.mesh.setColorAt(0, FADED); // allocate instanceColor before the first draw
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
    let i = 0;
    for (const buf of [this.own, this.buf]) for (const p of buf.prints) {
      const age = buf.age(p, now);
      _q.setFromAxisAngle(UP, p.h);
      _m.compose(_pos.set(p.x, p.y, p.z), _q, _scale.setScalar(p.size));
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i++, _col.lerpColors(FRESH, FADED, age * age)); // crisp for a while, then drifts over
    }
    this.mesh.count = i;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  clear() {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.dispose(); this.mesh = null; }
    this.own.prints.length = 0; this.buf.prints.length = 0; this.steps.clear(); this.dirty = false;
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _pos = new THREE.Vector3(), _scale = new THREE.Vector3(), _col = new THREE.Color();
