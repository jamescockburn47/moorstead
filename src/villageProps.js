// src/villageProps.js — Moorstead 3.0 Sculpted 3D Architectural Silhouettes & Village Street-Life Props.
// Breaks up boxy voxel walls with overhanging roof eaves, carved Viking dragon-head gable finials (900 AD),
// Victorian terracotta chimney pots (1900), wrought-iron street lamps / Norse fire-braziers, oak barrels,
// wooden benches, and striped market stalls.
//
// Performance: merges static boxes into ONE BufferGeometry per material (~7 draw calls TOTAL for
// every nearby village!), built only when the player approaches a new village, disabled on Plain.
// 100% procedural, zero external assets, headless-safe.
import * as THREE from 'three';
import { hash2i } from './noise.js';

const ACTIVE_R = 128; // build props for villages within 128 blocks

// Append a box (w,h,d) transformed by position + optional Euler rotation into flat vertex arrays
function pushBox(arr, w, h, d, cx, cy, cz, rx = 0, ry = 0, rz = 0) {
  const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
  const cxR = Math.cos(rx), sxR = Math.sin(rx);
  const cyR = Math.cos(ry), syR = Math.sin(ry);
  const czR = Math.cos(rz), szR = Math.sin(rz);
  const xform = (x, y, z) => {
    // Z -> X -> Y local rotation
    let x1 = x * czR - y * szR, y1 = x * szR + y * czR, z1 = z;
    let y2 = y1 * cxR - z1 * sxR, z2 = y1 * sxR + z1 * cxR, x2 = x1;
    let x3 = x2 * cyR + z2 * syR, z3 = -x2 * syR + z2 * cyR, y3 = y2;
    return [x3 + cx, y3 + cy, z3 + cz];
  };
  const xformN = (x, y, z) => {
    let x1 = x * czR - y * szR, y1 = x * szR + y * czR, z1 = z;
    let y2 = y1 * cxR - z1 * sxR, z2 = y1 * sxR + z1 * cxR, x2 = x1;
    return [x2 * cyR + z2 * syR, y2, -x2 * syR + z2 * cyR];
  };
  const faces = [
    { n: [1, 0, 0], c: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
    { n: [-1, 0, 0], c: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
    { n: [0, 1, 0], c: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
    { n: [0, -1, 0], c: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
    { n: [0, 0, 1], c: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
    { n: [0, 0, -1], c: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
  ];
  const base = arr.pos.length / 3;
  for (let f = 0; f < 6; f++) {
    const { n, c } = faces[f];
    const [nx, ny, nz] = xformN(n[0], n[1], n[2]);
    for (let i = 0; i < 4; i++) {
      const [px, py, pz] = xform(c[i][0], c[i][1], c[i][2]);
      arr.pos.push(px, py, pz);
      arr.norm.push(nx, ny, nz);
    }
    const o = base + f * 4;
    arr.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
}

function makeBatch() { return { pos: [], norm: [], idx: [] }; }

function buildMesh(batch, mat, castShadow = true) {
  if (!batch.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(batch.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(batch.norm, 3));
  g.setIndex(batch.idx);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  return m;
}

export class VillagePropsLayer {
  constructor(scene, geo, era = '1900', worldSeed = 1900) {
    this.scene = scene;
    this.geo = geo;
    this.era = era;
    this.seed = worldSeed;
    this.group = new THREE.Group();
    this.group.name = 'village-props-3';
    this.scene.add(this.group);
    this._builtKey = '';
    this._mats = null;
  }

  _ensureMats() {
    if (this._mats) return this._mats;
    const vk = this.era === 'viking';
    this._mats = {
      timber: new THREE.MeshLambertMaterial({ color: vk ? 0x4b341e : 0x4f3b26 }),
      darkWood: new THREE.MeshLambertMaterial({ color: 0x2e2013 }),
      iron: new THREE.MeshLambertMaterial({ color: 0x2b2e33 }),
      terracotta: new THREE.MeshLambertMaterial({ color: vk ? 0x9b3622 : 0xa64e34 }),
      canvas: new THREE.MeshLambertMaterial({ color: vk ? 0x9c2c1f : 0x2e536e }),
      cream: new THREE.MeshLambertMaterial({ color: 0xe6dac0 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffd27a }),
    };
    return this._mats;
  }

  _clearMeshes() {
    while (this.group.children.length) {
      const c = this.group.children.pop();
      if (c.geometry) c.geometry.dispose();
    }
  }

  update(playerPos, enabled = true, isMeshed = null) {
    if (!enabled || !this.geo || !playerPos) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    const villages = (this.geo.villages && this.geo.villages.length)
      ? this.geo.villages
      : (this.geo.village ? [this.geo.village] : []);
    if (!villages.length) return;

    const active = [];
    const keyParts = [];
    const bldgReady = (b) => !isMeshed || (
      isMeshed(b.x0, b.z0) && isMeshed(b.x1, b.z0) &&
      isMeshed(b.x0, b.z1) && isMeshed(b.x1, b.z1)
    );
    for (const v of villages) {
      if (Math.hypot(v.x - playerPos.x, v.z - playerPos.z) > ACTIVE_R) continue;
      const buildings = (typeof this.geo._townBuildings === 'function')
        ? this.geo._townBuildings(v)
        : (v.buildings || []);
      let mask = 0, readyCount = 0;
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (b && bldgReady(b)) { readyCount++; mask = (mask * 31 + (bi + 1)) | 0; }
      }
      const centerReady = !isMeshed || isMeshed(v.x, v.z);
      if (!readyCount && !centerReady) continue;
      active.push({ v, buildings, centerReady });
      keyParts.push(`${v.name || v.x}:${v.z}:${readyCount}:${mask}:${centerReady ? 1 : 0}`);
    }
    const key = keyParts.join('|');
    if (key === this._builtKey) return;
    this._builtKey = key;
    this._clearMeshes();
    if (!active.length) return;

    const bTimber = makeBatch();
    const bDark = makeBatch();
    const bIron = makeBatch();
    const bTerra = makeBatch();
    const bCanvas = makeBatch();
    const bCream = makeBatch();
    const bGlow = makeBatch();

    const vk = this.era === 'viking';
    const H = (x, z) => this.geo.height(Math.round(x), Math.round(z));

    for (const { v, buildings, centerReady } of active) {
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi];
        if (!b || b.type === 'ruin' || b.type === 'minster' || b.type === 'fold') continue;
        if (!bldgReady(b)) continue; // never float roof eaves/horns over unmeshed chunks!
        const x0 = b.x0, x1 = b.x1, z0 = b.z0, z1 = b.z1;
        const w = x1 - x0 + 1, d = z1 - z0 + 1;
        if (w < 4 || d < 4) continue;
        const g = (b.g != null) ? b.g : H((x0 + x1) * 0.5, (z0 + z1) * 0.5);
        const wallH = b.wallH || 4;
        const eaveY = g + wallH + 1.05;
        // Exact match to worldgen.js stampBuildingColumn: max(min(z-z0, z1-z)) = floor((d-1)/2)
        const maxRise = Math.floor((d - 1) / 2);
        const ridgeTopY = g + wallH + 1 + maxRise + 1.0; // exact top surface of the ridge block
        const midX = (x0 + x1 + 1) * 0.5;
        const midZ = (z0 + z1 + 1) * 0.5;
        const railBlocked = (px, pz, minD = 5.5) => {
          if (typeof this.geo.railInfo !== 'function') return false;
          const ri = this.geo.railInfo(Math.round(px), Math.round(pz));
          return !!(ri && ri.d < minD);
        };

        // 1. Overhanging sculpted roof eaves along front (-z) and back (+z) walls + timber corbel brackets
        pushBox(bDark, w + 0.85, 0.24, 0.58, midX, eaveY, z0 - 0.12);
        pushBox(bDark, w + 0.85, 0.24, 0.58, midX, eaveY, z1 + 1.12);
        // Rafter corbels tucked beneath front & back eaves
        for (let rx = x0 + 0.8; rx <= x1 + 0.2; rx += 2.2) {
          pushBox(bTimber, 0.20, 0.34, 0.42, rx, eaveY - 0.22, z0 - 0.05);
          pushBox(bTimber, 0.20, 0.34, 0.42, rx, eaveY - 0.22, z1 + 1.05);
        }

        // 2. Sculpted gable bargeboards & ridge finials (seated flush on ridgeTopY!)
        if (vk) {
          // Crossed Viking carved dragon-head / oak gable horns seated firmly into the gable ridge
          for (const gx of [x0 + 0.12, x1 + 0.88]) {
            pushBox(bDark, 0.22, 1.35, 0.22, gx, ridgeTopY + 0.25, midZ - 0.24, 0.45, 0, 0);
            pushBox(bDark, 0.22, 1.35, 0.22, gx, ridgeTopY + 0.25, midZ + 0.24, -0.45, 0, 0);
            // Painted crimson-ochre horn tips
            pushBox(bTerra, 0.25, 0.32, 0.25, gx, ridgeTopY + 0.78, midZ - 0.52, 0.45, 0, 0);
            pushBox(bTerra, 0.25, 0.32, 0.25, gx, ridgeTopY + 0.78, midZ + 0.52, -0.45, 0, 0);
          }
          // Heavy carved oak ridge-pole resting directly on the thatched roof crest
          pushBox(bDark, w + 0.55, 0.24, 0.26, midX, ridgeTopY + 0.02, midZ);
        } else {
          // 1900 Victorian stone cottages: terracotta chimney pots atop the brick chimney stack
          if (b.type !== 'barn' && b.type !== 'chapel') {
            const chX = x1 - 0.5, chZ = z1 - 0.5;
            const chRise = Math.min((z1 - 1) - z0, z1 - (z1 - 1));
            const chTop = g + wallH + 1 + chRise + 3.0; // exact top of the 2-block RBRICK chimney
            pushBox(bTerra, 0.32, 0.68, 0.32, chX - 0.18, chTop + 0.30, chZ);
            pushBox(bTerra, 0.32, 0.60, 0.32, chX + 0.20, chTop + 0.26, chZ);
            pushBox(bDark, 0.38, 0.09, 0.38, chX - 0.18, chTop + 0.64, chZ);
            pushBox(bDark, 0.38, 0.09, 0.38, chX + 0.20, chTop + 0.56, chZ);
          }
          // Timber porch awning hood over front doorway (z0 wall, centre)
          const doorX = Math.floor((x0 + x1) / 2) + 0.5;
          if (!railBlocked(doorX, z0 - 0.5, 4.5)) {
            pushBox(bDark, 1.85, 0.16, 0.85, doorX, g + 3.45, z0 - 0.35, 0.24, 0, 0);
            pushBox(bTimber, 0.14, 0.55, 0.14, doorX - 0.82, g + 3.12, z0 - 0.55);
            pushBox(bTimber, 0.14, 0.55, 0.14, doorX + 0.82, g + 3.12, z0 - 0.55);
          }
        }

        // 3. Cozy Street-Life Props beside each building (kept clear of doorway & rails!)
        const h = hash2i(x0, z0, this.seed ^ 0x3030);
        const doorX = Math.floor((x0 + x1) / 2);
        const propX = (h < 0.5) ? (x0 + 1.0) : (x1 - 0.2);
        const propZ = z0 - 0.95;
        if (Math.abs(propX - (doorX + 0.5)) > 1.3 && !railBlocked(propX, propZ, 5.0)) {
          const py = H(propX, propZ) + 1.0;
          if (Math.abs(py - (g + 1)) <= 1.5) {
            if (h < 0.36) {
              // Oak barrel cluster with forged iron hoops
              for (const [ox, oz, bh] of [[0, 0, 0.92], [0.72, 0.18, 0.82]]) {
                pushBox(bTimber, 0.62, bh, 0.62, propX + ox, py + bh * 0.5, propZ + oz);
                pushBox(bIron, 0.66, 0.08, 0.66, propX + ox, py + bh * 0.25, propZ + oz);
                pushBox(bIron, 0.66, 0.08, 0.66, propX + ox, py + bh * 0.78, propZ + oz);
              }
            } else if (h < 0.68) {
              // Rustic timber village bench facing the lane
              pushBox(bTimber, 1.75, 0.14, 0.52, propX, py + 0.48, propZ);
              pushBox(bTimber, 1.75, 0.38, 0.10, propX, py + 0.82, propZ + 0.24);
              pushBox(bDark, 0.14, 0.48, 0.46, propX - 0.72, py + 0.24, propZ);
              pushBox(bDark, 0.14, 0.48, 0.46, propX + 0.72, py + 0.24, propZ);
            } else {
              // Stacked timber firewood / goods crate
              pushBox(bTimber, 0.78, 0.72, 0.78, propX, py + 0.36, propZ);
              pushBox(bDark, 0.82, 0.10, 0.82, propX, py + 0.72, propZ);
              pushBox(bTimber, 0.56, 0.52, 0.56, propX + 0.08, py + 1.02, propZ - 0.05, 0, 0.35, 0);
            }
          }
        }

        // 4. Warm street lamp post (1900) or iron fire-brazier tripod (900 AD) on every 2nd building
        if (bi % 2 === 0) {
          const lx = x0 - 1.1, lz = z0 - 1.3;
          const ly = H(lx, lz) + 1.0;
          if (Math.abs(ly - (g + 1)) <= 2.2 && !railBlocked(lx, lz, 5.2)) {
            if (vk) {
              // Norse forged iron street fire-brazier on oak post
              pushBox(bDark, 0.22, 2.3, 0.22, lx, ly + 1.15, lz);
              pushBox(bIron, 0.56, 0.44, 0.56, lx, ly + 2.45, lz);
              pushBox(bGlow, 0.38, 0.34, 0.38, lx, ly + 2.66, lz);
            } else {
              // Victorian cast-iron gas street lamp with glowing amber glass globe
              pushBox(bIron, 0.26, 0.65, 0.26, lx, ly + 0.32, lz);
              pushBox(bIron, 0.14, 2.65, 0.14, lx, ly + 1.95, lz);
              pushBox(bIron, 0.46, 0.10, 0.46, lx, ly + 3.25, lz);
              pushBox(bGlow, 0.32, 0.44, 0.32, lx, ly + 3.52, lz);
              pushBox(bIron, 0.44, 0.18, 0.44, lx, ly + 3.82, lz);
            }
          }
        }
      }

      // 5. Village green market awning stall — placed ONLY on meshed open dry grass clear of rails, buildings & rivers!
      if (!centerReady) continue;
      const cands = [[8, 6], [-8, 6], [8, -6], [-8, -6], [12, 0], [-12, 0], [0, 10], [0, -10]];
      for (const [ox, oz] of cands) {
        const mx = Math.round(v.x) + ox + 0.5, mz = Math.round(v.z) + oz + 0.5;
        if (isMeshed && !isMeshed(mx, mz)) continue;
        const my = H(mx, mz) + 1.0;
        if (my <= 27) continue;
        if (typeof this.geo.railInfo === 'function') {
          const ri = this.geo.railInfo(Math.round(mx), Math.round(mz));
          if (ri && ri.d < 7.5) continue;
        }
        if (typeof this.geo.nearRiver === 'function' && this.geo.nearRiver(Math.round(mx), Math.round(mz), 4)) continue;
        if (typeof this.geo.nearTownBuilding === 'function' && this.geo.nearTownBuilding(Math.round(mx), Math.round(mz), 3)) continue;
        for (const [px, pz] of [[-1.3, -0.8], [1.3, -0.8], [-1.3, 0.8], [1.3, 0.8]]) {
          pushBox(bTimber, 0.16, 2.45, 0.16, mx + px, my + 1.22, mz + pz);
        }
        pushBox(bTimber, 2.8, 0.82, 1.05, mx, my + 0.41, mz - 0.15);
        pushBox(bDark, 2.95, 0.12, 1.25, mx, my + 0.86, mz - 0.15);
        for (let si = 0; si < 5; si++) {
          const sx = mx - 1.2 + si * 0.6;
          pushBox(si % 2 === 0 ? bCanvas : bCream, 0.58, 0.12, 2.15, sx, my + 2.46, mz, 0.14, 0, 0);
        }
        break;
      }
    }

    const mats = this._ensureMats();
    const pairs = [
      [bTimber, mats.timber, true],
      [bDark, mats.darkWood, true],
      [bIron, mats.iron, true],
      [bTerra, mats.terracotta, true],
      [bCanvas, mats.canvas, true],
      [bCream, mats.cream, true],
      [bGlow, mats.glow, false],
    ];
    for (const [batch, mat, cs] of pairs) {
      const m = buildMesh(batch, mat, cs);
      if (m) this.group.add(m);
    }
  }

  dispose() {
    this._clearMeshes();
    if (this._mats) {
      for (const m of Object.values(this._mats)) m.dispose();
      this._mats = null;
    }
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
