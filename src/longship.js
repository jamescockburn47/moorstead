// src/longship.js — Procedural Viking Age Drakkar Longships & North Sea coastal sailing route.
// Replaces 1900 NER steam trains when playing c. 900 AD (ERA_VIKING).
// Pure route/schedule functions are Node-safe for verify scripts; Three.js meshes
// are only created when buildLongship() / LongshipFleet is instantiated.
import { softContext } from './softCanvas.js';
import * as THREE from 'three';
import { WATER_LEVEL } from './defs.js';
import { makeVillager, outfitSpecFor, lookFromSpec } from './entities.js';

const COAST_HARBOURS = ['Staithes', 'Sandsend', 'Whitby', "Robin Hood's Bay", 'Ravenscar'];

// Push a coastal town point seaward until we hit deep open North Sea water
// (coastT > 0.70 and sea floor at least 2 blocks below WATER_LEVEL), then pad
// slightly further offshore so the 14-block hull never clips beaches or reefs.
function offshoreAnchor(geo, tx, tz, extraPad = 14) {
  let best = null;
  for (let r = 8; r <= 120 && !best; r += 4) {
    for (let a = 0; a < 360; a += 15) {
      const rad = a * Math.PI / 180;
      const px = Math.round(tx + Math.cos(rad) * r);
      const pz = Math.round(tz + Math.sin(rad) * r);
      if (geo.coastT(px, pz) > 0.72 && geo.height(px, pz) <= WATER_LEVEL - 2) {
        best = { x: px, z: pz, dx: Math.cos(rad), dz: Math.sin(rad) };
        break;
      }
    }
  }
  if (!best) return { x: tx + 36, z: tz + 36 };
  const fx = Math.round(best.x + best.dx * extraPad);
  const fz = Math.round(best.z + best.dz * extraPad);
  if (geo.coastT(fx, fz) > 0.7) return { x: fx, z: fz };
  return { x: best.x, z: best.z };
}

// Push a midpoint seaward if a chord between two harbours clips a headland.
function keepOffshore(geo, x, z) {
  if (geo.coastT(Math.round(x), Math.round(z)) > 0.65 && geo.height(Math.round(x), Math.round(z)) <= WATER_LEVEL - 2) {
    return { x, z };
  }
  return offshoreAnchor(geo, x, z, 10);
}

// Build the smooth coastal shipping lane off the North York Moors coast.
// Pure function of `geo` (deterministic across all clients).
export function buildCoastalRoute(geo) {
  if (!geo || !geo.villages) return null;
  const stops = [];
  for (const name of COAST_HARBOURS) {
    const v = geo.villages.find(t => t.name === name);
    if (!v) continue;
    const p = offshoreAnchor(geo, v.x, v.z, name === 'Whitby' ? 18 : 22);
    stops.push({ name, displayName: v.displayName || name, x: p.x, z: p.z });
  }
  if (stops.length < 2) return null;

  // Subdivide each leg into offshore waypoints so ships bow cleanly around headlands
  const pts = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(4, Math.round(dist / 28));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const p = keepOffshore(geo, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      pts.push(p);
    }
  }
  pts.push({ x: stops[stops.length - 1].x, z: stops[stops.length - 1].z });

  // Light smoothing pass (endpoints fixed)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i - 1].x + pts[i].x * 2 + pts[i + 1].x) * 0.25;
      const mz = (pts[i - 1].z + pts[i].z * 2 + pts[i + 1].z) * 0.25;
      if (geo.coastT(Math.round(mx), Math.round(mz)) > 0.6) { pts[i].x = mx; pts[i].z = mz; }
    }
  }

  // Cumulative arc-length table
  const cumS = [0];
  for (let i = 1; i < pts.length; i++) {
    cumS.push(cumS[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }
  const length = cumS[cumS.length - 1];

  // Snap each named harbour to its closest arc-length s
  const harbourS = stops.map(st => {
    let bestI = 0, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - st.x, pts[i].z - st.z);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    return { ...st, s: cumS[bestI] };
  });

  return { pts, cumS, length, stops: harbourS };
}

export function sampleCoastalRoute(route, s) {
  if (!route || !route.pts.length) return { x: 0, z: 0, tx: 1, tz: 0 };
  const clamped = Math.max(0, Math.min(route.length, s));
  const { pts, cumS } = route;
  let i = 0;
  while (i < cumS.length - 2 && cumS[i + 1] < clamped) i++;
  const segLen = Math.max(1e-4, cumS[i + 1] - cumS[i]);
  const t = (clamped - cumS[i]) / segLen;
  const ax = pts[i].x, az = pts[i].z, bx = pts[i + 1].x, bz = pts[i + 1].z;
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
  return { x: ax + dx * t, z: az + dz * t, tx: dx / L, tz: dz / L };
}

// Deterministic ping-pong coastal schedule with harbour pauses (shared wall clock).
export function longshipSchedule(route, wallSec, phaseOffset = 0) {
  const SPEED = 7.2; // blocks/sec — stately wind-driven Viking sail speed
  const legT = Math.max(60, route.length / SPEED);
  const pauseT = 18; // brief anchorage pause at northern & southern harbours
  const halfCycle = legT + pauseT;
  const cycle = halfCycle * 2;
  const t = ((wallSec + phaseOffset) % cycle + cycle) % cycle;
  let s, dir, underway;
  if (t < legT) {
    s = (t / legT) * route.length;
    dir = 1; underway = true;
  } else if (t < halfCycle) {
    s = route.length;
    dir = 1; underway = false;
  } else if (t < halfCycle + legT) {
    s = (1 - (t - halfCycle) / legT) * route.length;
    dir = -1; underway = true;
  } else {
    s = 0;
    dir = -1; underway = false;
  }
  const sp = sampleCoastalRoute(route, s);
  const yaw = Math.atan2(sp.tx * dir, sp.tz * dir);
  return { x: sp.x, z: sp.z, yaw, dir, underway, s };
}

// Anchor a dramatic showcase Drakkar right off Whitby (Hvítrbýr) harbour mouth
// so players arriving on the coast or previewing 900 AD immediately see a longship.
export function whitbyAnchorSpot(geo) {
  const w = geo && geo.villages && geo.villages.find(v => v.name === 'Whitby');
  if (!w) return null;
  const p = offshoreAnchor(geo, w.x + 28, w.z + 10, 10);
  return { x: p.x, z: p.z, yaw: Math.atan2(w.x - p.x, w.z - p.z) + 0.55 };
}

// --- Procedural Three.js Drakkar mesh builder ---
function makeSailTexture(stripeHex, creamHex, variant = 0) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const x = softContext(c);
  const stripes = 7;
  const sw = c.width / stripes;
  for (let i = 0; i < stripes; i++) {
    x.fillStyle = i % 2 === 0 ? stripeHex : creamHex;
    x.fillRect(Math.floor(i * sw), 0, Math.ceil(sw) + 1, c.height);
  }
  // woven wool weft shading & stitched rope border
  x.fillStyle = 'rgba(0,0,0,0.08)';
  for (let y = 0; y < 128; y += 6) x.fillRect(0, y, 128, 2);
  x.strokeStyle = '#3b2b1a'; x.lineWidth = 6; x.strokeRect(3, 3, 122, 122);
  // v2.1: Hand-painted Norse sail emblem (Raven Banner on flagship, Vegvísir Sun-Wheel on sister ship)
  x.save();
  x.translate(64, 64);
  x.strokeStyle = '#241810'; x.lineWidth = 4;
  x.fillStyle = variant === 0 ? 'rgba(24, 18, 14, 0.86)' : 'rgba(148, 36, 22, 0.88)';
  x.beginPath(); x.arc(0, 0, 31, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = '#e5be62'; x.lineWidth = 2;
  x.beginPath(); x.arc(0, 0, 28, 0, Math.PI * 2); x.stroke();
  if (variant === 0) {
    // Norse Odin's Raven crest with outspread wings
    x.beginPath();
    x.moveTo(0, -18); x.lineTo(5, -10); x.lineTo(24, -14); x.lineTo(18, 2);
    x.lineTo(7, 4); x.lineTo(10, 20); x.lineTo(0, 14); x.lineTo(-10, 20);
    x.lineTo(-7, 4); x.lineTo(-18, 2); x.lineTo(-24, -14); x.lineTo(-5, -10);
    x.closePath();
    x.fill();
  } else {
    // 8-ray Norse compass sun-wheel
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      x.strokeStyle = '#1b1410'; x.lineWidth = 3.5;
      x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(ang) * 24, Math.sin(ang) * 24); x.stroke();
    }
    x.fillStyle = '#e5be62';
    x.beginPath(); x.arc(0, 0, 7, 0, Math.PI * 2); x.fill();
  }
  x.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildLongship(variant = 0) {
  const root = new THREE.Group();
  root.userData.longship = true;

  const hullOak = new THREE.MeshLambertMaterial({ color: variant === 0 ? 0x4b331d : 0x3e2a18 });
  const darkOak = new THREE.MeshLambertMaterial({ color: 0x2c1d10 });
  const deckOak = new THREE.MeshLambertMaterial({ color: 0x6b4b2a });
  const ironMat = new THREE.MeshLambertMaterial({ color: 0x383a3e });
  const goldMat = new THREE.MeshLambertMaterial({ color: 0xd4a442 });
  const sailColor = variant === 0 ? '#8f2319' : '#1f4a6e';
  const sailTex = makeSailTexture(sailColor, '#e8dcc2', variant);
  const sailMat = new THREE.MeshLambertMaterial({
    color: sailTex ? 0xffffff : (variant === 0 ? 0x9b2d20 : 0x275174),
    map: sailTex || null,
    side: THREE.DoubleSide,
  });

  const addBox = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    root.add(m);
    return m;
  };

  // 1. Clinker hull: keel, flared belly, tapered bow (+Z) & stern (-Z)
  addBox(1.8, 0.5, 11.4, darkOak, 0, 0.05, 0);          // heavy oak keel
  addBox(3.4, 0.85, 8.8, hullOak, 0, 0.55, 0);          // main hull waist
  addBox(2.5, 0.85, 2.6, hullOak, 0, 0.72, 5.1);        // fore taper
  addBox(1.4, 0.85, 2.0, hullOak, 0, 0.95, 6.8);        // prow stem base
  addBox(2.5, 0.85, 2.6, hullOak, 0, 0.72, -5.1);       // aft taper
  addBox(1.4, 0.85, 2.0, hullOak, 0, 0.95, -6.8);       // stern stem base

  // Gunwale rails & recessed timber deck
  addBox(3.1, 0.2, 8.6, deckOak, 0, 0.88, 0);
  addBox(0.28, 0.75, 9.0, darkOak, -1.62, 1.2, 0);      // port gunwale
  addBox(0.28, 0.75, 9.0, darkOak, 1.62, 1.2, 0);       // starboard gunwale
  // Rowing benches
  for (let bz = -3.4; bz <= 3.4; bz += 1.7) addBox(2.9, 0.16, 0.42, deckOak, 0, 1.12, bz);

  // 2. Sweeping carved Dragon Prow (+Z) & curled Serpent Stern (-Z)
  addBox(0.45, 2.3, 0.65, darkOak, 0, 2.15, 7.6, -0.32);     // rising neck
  addBox(0.55, 1.15, 0.75, darkOak, 0, 3.45, 8.05, 0.22);    // head rise
  addBox(0.62, 0.62, 1.35, darkOak, 0, 3.85, 8.55, 0.08);    // dragon snout
  addBox(0.72, 0.22, 0.35, goldMat, 0, 4.18, 8.15);          // gilded crest
  addBox(0.16, 0.55, 0.25, goldMat, 0, 3.65, 9.15, 0.45);    // tongue/fang trim
  // Stern tail curve
  addBox(0.42, 2.1, 0.6, darkOak, 0, 2.05, -7.5, 0.30);
  addBox(0.42, 0.95, 0.75, goldMat, 0, 3.25, -7.85, -0.35);

  // 3. Tall pine mast, cross-yardarm & billowing wool square sail
  addBox(0.32, 8.6, 0.32, deckOak, 0, 5.1, 0.4);             // mast
  addBox(5.6, 0.24, 0.24, darkOak, 0, 8.3, 0.65);            // yardarm
  // Sail group (billows forward slightly in update)
  const sail = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 4.9, 1, 3), sailMat);
  const pos = sail.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const belly = Math.cos((py / 2.45) * Math.PI * 0.5) * 0.85;
    pos.setZ(i, belly);
  }
  sail.geometry.computeVertexNormals();
  sail.position.set(0, 5.75, 0.85);
  root.add(sail);
  // Masthead pennant
  const pennant = addBox(0.08, 0.45, 1.7, new THREE.MeshLambertMaterial({ color: variant === 0 ? 0xa3261a : 0xd4a442 }), 0, 9.15, -0.35);

  // 3b. v2.1: Taut tarred-hemp forestay, backstay & gunwale shrouds + animated bow-wave V-crest
  const ropeMat = new THREE.MeshLambertMaterial({ color: 0x261c14 });
  const addRope = (x1, y1, z1, x2, y2, z2, r = 0.065) => {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.BoxGeometry(r, r, len), ropeMat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.lookAt(b);
    root.add(m);
    return m;
  };
  addRope(0, 8.85, 0.4, 0, 2.35, 7.35, 0.07);    // forestay (masthead → dragon neck)
  addRope(0, 8.85, 0.4, 0, 2.15, -7.25, 0.07);   // backstay (masthead → serpent stern)
  for (const side of [-1, 1]) {
    addRope(0, 8.35, 0.4, side * 1.62, 1.35, 0.6, 0.055);
    addRope(0, 8.35, 0.4, side * 1.62, 1.35, -0.9, 0.055);
  }
  const wakeMat = new THREE.MeshBasicMaterial({ color: 0xeaf4fa, transparent: true, opacity: 0.48, depthWrite: false, side: THREE.DoubleSide });
  const bowWake = new THREE.Group();
  bowWake.position.set(0, 0.56, 6.7);
  for (const side of [-1, 1]) {
    const wPl = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 4.4), wakeMat);
    wPl.rotation.x = -Math.PI / 2;
    wPl.rotation.z = side * 0.34;
    wPl.position.set(side * 1.15, 0, -1.5);
    bowWake.add(wPl);
  }
  root.add(bowWake);

  // 4. Painted round shields (6 per side along gunwales)
  const shieldCols = variant === 0 ? [0x922319, 0xd9b355] : [0x214c70, 0xe2d8bc];
  const shieldMats = shieldCols.map(c => new THREE.MeshLambertMaterial({ color: c }));
  for (let i = 0; i < 6; i++) {
    const sz = -3.5 + i * 1.4;
    for (const side of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.1, 10), shieldMats[(i + (side > 0 ? 0 : 1)) % 2]);
      sh.rotation.z = Math.PI / 2;
      sh.position.set(side * 1.82, 1.42, sz);
      root.add(sh);
      const boss = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.2), ironMat);
      boss.position.set(side * 1.88, 1.42, sz);
      root.add(boss);
    }
  }

  // 5. Animated dipping oars (5 per flank)
  const oars = [];
  for (let i = 0; i < 5; i++) {
    const oz = -2.8 + i * 1.4;
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 1.65, 1.28, oz);
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.12), deckOak);
      shaft.position.set(side * 1.4, -0.35, 0);
      shaft.rotation.z = -side * 0.26;
      pivot.add(shaft);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.26), darkOak);
      blade.position.set(side * 2.95, -0.76, 0);
      blade.rotation.z = -side * 0.26;
      pivot.add(blade);
      root.add(pivot);
      oars.push({ pivot, side, phase: i * 0.55 });
    }
  }

  // 6. Glowing iron stern fire-brazier (warm beacon over twilight water)
  addBox(0.55, 0.75, 0.55, ironMat, 0, 1.45, -5.2);
  const fireMat = new THREE.MeshLambertMaterial({ color: 0xff9b32, emissive: 0xff6e1a, emissiveIntensity: 2.2 });
  const brazier = addBox(0.42, 0.48, 0.42, fireMat, 0, 2.02, -5.2);

  // 7. Viking crew & helmsman — built via the shared sculpted makeVillager engine (src/entities.js)
  // so longship crews automatically share organic anatomy, 64x64 faces, Norse tunics & future upgrades.
  const crewSpecs = [
    { cx: -0.82, cz: -1.7, role: 'huscarl',    seated: true,  side: -1, phase: 0.55 },
    { cx:  0.82, cz: -1.7, role: 'shipwright', seated: true,  side:  1, phase: 0.55 },
    { cx: -0.82, cz:  1.7, role: 'huscarl',    seated: true,  side: -1, phase: 2.20 },
    { cx:  0.82, cz:  1.7, role: 'skald',      seated: true,  side:  1, phase: 2.20 },
    { cx:  0.00, cz: -4.1, role: 'jarl',       seated: false, side:  0, phase: 0 },
  ];
  const crew = [];
  crewSpecs.forEach((sp, idx) => {
    const spec = outfitSpecFor(sp.role, `longship-${variant}-crew-${idx}`);
    const rig = makeVillager(lookFromSpec(spec));
    const grp = rig.group;
    grp.userData.sharedVillager = true;
    grp.traverse(n => { n.userData.sharedVillager = true; });
    if (sp.seated) {
      // Seated on rowing bench (top y=1.20) facing astern/outward toward the oar
      grp.position.set(sp.cx, 0.64, sp.cz);
      grp.rotation.y = Math.PI + sp.side * 0.22;
      for (let li = 0; li < 2; li++) {
        if (rig.legs[li]) {
          rig.legs[li].rotation.x = -1.25;
          rig.legs[li].position.y = 0.46;
          rig.legs[li].position.z = 0.20;
        }
      }
      for (let ai = 2; ai < 4; ai++) {
        if (rig.legs[ai]) {
          rig.legs[ai].rotation.x = -0.95;
          rig.legs[ai].position.y = 0.88;
          rig.legs[ai].position.z = 0.14;
        }
      }
    } else {
      // Standing Jarl helmsman on the stern deck (top y=0.98) looking forward
      grp.position.set(sp.cx, 0.98, sp.cz);
      grp.rotation.y = 0;
      if (rig.legs[2]) rig.legs[2].rotation.x = -0.42;
      if (rig.legs[3]) rig.legs[3].rotation.x = -0.25;
    }
    root.add(grp);
    crew.push({ rig, seated: sp.seated, side: sp.side, phase: sp.phase, inner: grp.children[0] || null });
  });

  root.userData.parts = { sail, pennant, oars, brazier, bowWake, crew };
  return root;
}

// Coastal fleet controller: 2 sailing Drakkars on the shared clock + 1 moored Hvítrbýr flagship.
export class LongshipFleet {
  constructor(scene, geo) {
    this.scene = scene;
    this.geo = geo;
    this.route = buildCoastalRoute(geo);
    this.ships = [];
    this._wakeTimer = 0;
    this._hornCooldown = 0;

    if (this.route) {
      for (let i = 0; i < 2; i++) {
        const mesh = buildLongship(i);
        scene.add(mesh);
        this.ships.push({
          id: `drakkar-${i}`,
          name: i === 0 ? 'Ormrinn Langi (Sea-Serpent)' : 'Hrafninn (The Raven)',
          mesh,
          sailing: true,
          phaseOffset: i * 190,
          x: 0, y: WATER_LEVEL + 0.12, z: 0, yaw: 0, underway: true,
        });
      }
    }
    const anchor = whitbyAnchorSpot(geo);
    if (anchor) {
      const mesh = buildLongship(0);
      mesh.position.set(anchor.x, WATER_LEVEL + 0.12, anchor.z);
      mesh.rotation.y = anchor.yaw;
      scene.add(mesh);
      this.ships.push({
        id: 'drakkar-whitby',
        name: 'Hvítrbýr Flagship',
        mesh,
        sailing: false,
        phaseOffset: 0,
        x: anchor.x, y: WATER_LEVEL + 0.12, z: anchor.z, yaw: anchor.yaw, underway: false,
      });
    }
  }

  update(dt, nowSec, playerPos, rippleLayer, audio) {
    if (!this.ships.length) return;
    this._wakeTimer += dt;
    if (this._hornCooldown > 0) this._hornCooldown -= dt;
    const emitWake = this._wakeTimer >= 0.42;
    if (emitWake) this._wakeTimer = 0;

    for (let idx = 0; idx < this.ships.length; idx++) {
      const s = this.ships[idx];
      if (s.sailing && this.route) {
        const st = longshipSchedule(this.route, nowSec, s.phaseOffset);
        s.x = st.x; s.z = st.z; s.yaw = st.yaw; s.underway = st.underway;
      }
      // Gentle North Sea wave heave & roll
      const bob = Math.sin(nowSec * 1.45 + idx * 2.1) * 0.18;
      const roll = Math.sin(nowSec * 1.15 + idx * 1.7) * 0.045;
      const pitch = Math.cos(nowSec * 1.3 + idx * 1.3) * 0.025;
      s.y = WATER_LEVEL + 0.14 + bob;
      s.mesh.position.set(s.x, s.y, s.z);
      s.mesh.rotation.set(pitch, s.yaw, roll);

      // Animate oars, sail billow & brazier flicker
      const parts = s.mesh.userData.parts;
      if (parts) {
        const strokeRate = s.underway ? 2.4 : 0.4;
        for (const o of parts.oars) {
          const ph = nowSec * strokeRate + o.phase;
          o.pivot.rotation.y = s.underway ? Math.sin(ph) * 0.34 * o.side : 0;
          o.pivot.rotation.z = s.underway ? (Math.cos(ph) * 0.16 - 0.05) * o.side : -0.1 * o.side;
        }
        if (parts.crew) {
          for (const c of parts.crew) {
            if (!c.seated) continue;
            const ph = nowSec * strokeRate + c.phase;
            const pull = s.underway ? Math.sin(ph) : 0;
            if (c.inner) c.inner.rotation.x = -0.06 + pull * 0.14;
            if (c.rig.legs[2]) c.rig.legs[2].rotation.x = -0.95 + pull * 0.32;
            if (c.rig.legs[3]) c.rig.legs[3].rotation.x = -0.95 + pull * 0.32;
          }
        }
        parts.sail.scale.z = 0.85 + Math.sin(nowSec * 1.8 + idx) * 0.15;
        parts.pennant.rotation.y = Math.sin(nowSec * 4.2 + idx) * 0.25;
        const flick = 0.9 + Math.sin(nowSec * 11 + idx * 3) * 0.16;
        parts.brazier.scale.set(flick, flick * 1.15, flick);
        if (parts.brazier.material) parts.brazier.material.emissiveIntensity = 1.9 + flick * 0.7;
        if (parts.bowWake) {
          const wScale = s.underway ? (0.95 + Math.sin(nowSec * 4.5 + idx) * 0.12) : 0.42;
          parts.bowWake.scale.set(wScale, 1, wScale);
          parts.bowWake.visible = s.underway || Math.sin(nowSec * 1.8 + idx) > -0.3;
        }
      }

      // Stern wake ripples ([D5] water ripple layer) + Lur horn when passing near player
      if (s.underway && emitWake && rippleLayer && typeof rippleLayer.spawn === 'function') {
        const backX = s.x - Math.sin(s.yaw) * 6.5;
        const backZ = s.z - Math.cos(s.yaw) * 6.5;
        rippleLayer.spawn(backX, WATER_LEVEL + 0.89, backZ, 2.2);
      }
      if (s.underway && playerPos && audio && typeof audio.lurHorn === 'function' && this._hornCooldown <= 0) {
        const d = Math.hypot(playerPos.x - s.x, playerPos.z - s.z);
        if (d < 55 && d > 12) {
          audio.lurHorn();
          this._hornCooldown = 48;
        }
      }
    }
  }

  nearestShip(x, z, maxR = 16) {
    let best = null, bd = maxR;
    for (const s of this.ships) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // Deck eye position when riding a longship
  deckPos(ship) {
    return {
      x: ship.x - Math.sin(ship.yaw) * 1.6,
      y: ship.y + 2.8,
      z: ship.z - Math.cos(ship.yaw) * 1.6,
      yaw: ship.yaw,
    };
  }

  dispose() {
    for (const s of this.ships) {
      if (s.mesh.parent) s.mesh.parent.remove(s.mesh);
      s.mesh.traverse(c => {
        if (c.userData && c.userData.sharedVillager) return;
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          if (c.material.map) c.material.map.dispose();
          c.material.dispose();
        }
      });
    }
    this.ships.length = 0;
  }
}

// Pure camera pose calculator for Rideable Coastal Longship Voyage Mode (3 views).
// Node-safe for verify scripts; main.js applies exponential damping on top.
export function longshipCamPose(ship, viewMode = 'helm', yaw = ship.yaw) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const sy = ship.y != null ? ship.y : WATER_LEVEL + 0.14;
  const playerPos = { x: ship.x - fx * 3.4, y: sy + 1.5, z: ship.z - fz * 3.4 };
  if (viewMode === 'prow') {
    return {
      playerPos,
      cam: { x: ship.x + fx * 5.2, y: sy + 3.4, z: ship.z + fz * 5.2 },
      lookAt: { x: ship.x + fx * 28, y: sy + 2.2, z: ship.z + fz * 28 },
    };
  }
  if (viewMode === 'chase') {
    return {
      playerPos,
      cam: { x: ship.x - fx * 14.5 + rx * 9.5, y: sy + 8.2, z: ship.z - fz * 14.5 + rz * 9.5 },
      lookAt: { x: ship.x + fx * 2.5, y: sy + 3.1, z: ship.z + fz * 2.5 },
    };
  }
  // default 'helm': standing by the steering oar looking past oarsmen, sail & dragon figurehead
  return {
    playerPos,
    cam: { x: ship.x - fx * 5.6 + rx * 1.15, y: sy + 3.9, z: ship.z - fz * 5.6 + rz * 1.15 },
    lookAt: { x: ship.x + fx * 18, y: sy + 2.9, z: ship.z + fz * 18 },
  };
}

// Find the closest dry walkable coastal land so disembarking a longship never drops the player in deep sea.
export function nearestDryShore(geo, x, z) {
  if (!geo || typeof geo.height !== 'function') return { x: Math.round(x), y: WATER_LEVEL + 3, z: Math.round(z) };
  for (let r = 6; r <= 120; r += 4) {
    for (let a = 0; a < 360; a += 20) {
      const rad = a * Math.PI / 180;
      const px = Math.round(x + Math.cos(rad) * r);
      const pz = Math.round(z + Math.sin(rad) * r);
      const h = geo.height(px, pz);
      if (h >= WATER_LEVEL + 1 && (typeof geo.coastT !== 'function' || geo.coastT(px, pz) < 0.65)) {
        return { x: px + 0.5, y: h + 1.5, z: pz + 0.5 };
      }
    }
  }
  const w = (geo.villages || []).find(v => v.name === 'Whitby') || geo.village || { x: 0, z: 0 };
  const h = geo.height(Math.floor(w.x), Math.floor(w.z));
  return { x: w.x + 0.5, y: h + 2, z: w.z + 0.5 };
}
