// src/horizon.js — Procedural Far-Moorland LOD Horizon Skirt (Moorstead 2.0).
// Eliminates the empty void beyond the streamed voxel chunk edge by draping ONE
// lightweight, pre-allocated radial terrain shell (1 draw call, ~1,008 tris)
// sampled directly from real OS elevation (geo.height / geo.coastT) out to ~280
// blocks into the horizon fog. Disabled on Plain (tablet/software-GL safety net).
import * as THREE from 'three';
import { CHUNK, WATER_LEVEL } from './defs.js';

const SEGS = 72;   // 5-degree angular steps around 360°
const RINGS = 7;   // 7 concentric rings from innerR to innerR + SPAN
export const HORIZON_SPAN = 180; // extends 180 blocks past the meshed voxel frontier
const SPAN = HORIZON_SPAN;
const REBUILD_DIST = 22;

// Shared inner-radius rule so HorizonSkirt and the centralized atmosphere/haze engine never drift.
export function horizonInnerRadius(renderDist = 7, meshedRadius = null) {
  const fullInner = Math.max(56, renderDist * CHUNK - 12);
  return (meshedRadius != null && meshedRadius > 16)
    ? Math.min(fullInner, Math.max(26, Math.round(meshedRadius / 8) * 8 - 8))
    : fullInner;
}

export class HorizonSkirt {
  constructor(scene, geo) {
    this.scene = scene;
    this.geo = geo;
    this._lastX = 1e9;
    this._lastZ = 1e9;
    this._lastKey = '';

    const vertCount = (RINGS + 1) * (SEGS + 1);
    const pos = new Float32Array(vertCount * 3);
    const col = new Float32Array(vertCount * 3);
    const indices = [];
    for (let r = 0; r < RINGS; r++) {
      for (let s = 0; s < SEGS; s++) {
        const a = r * (SEGS + 1) + s;
        const b = a + 1;
        const c = (r + 1) * (SEGS + 1) + s;
        const d = c + 1;
        // Right-handed CCW upward-facing winding: (b - a) x (c - a) = (+Z) x (+X) = +Y (upward!)
        indices.push(a, b, c, b, d, c);
      }
    }
    this.geom = new THREE.BufferGeometry();
    this.geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geom.setIndex(indices);

    this.mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      fog: true,
      side: THREE.FrontSide,
    });
    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = false;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(playerPos, season, renderDist = 7, era = '1900', enabled = true, meshedRadius = null) {
    if (!enabled || !this.geo || typeof this.geo.height !== 'function') {
      this.enabled = false;
      this.mesh.visible = false;
      return;
    }
    this.enabled = true;
    this.mesh.visible = true;
    const px = playerPos.x, pz = playerPos.z;
    const sBucket = season ? Math.round((season.yearPhase || 0) * 16) : 0;
    // Dynamically hug the actual meshed voxel frontier while streaming so ZERO white gap ever appears!
    const dynInner = horizonInnerRadius(renderDist, meshedRadius);
    this.innerR = dynInner;
    this.outerR = dynInner + SPAN;
    const key = `${dynInner}|${era}|${sBucket}`;
    if (key === this._lastKey && Math.hypot(px - this._lastX, pz - this._lastZ) < REBUILD_DIST) return;
    this._lastX = px;
    this._lastZ = pz;
    this._lastKey = key;

    const innerR = dynInner;
    const pos = this.geom.attributes.position.array;
    const col = this.geom.attributes.color.array;
    const geo = this.geo;
    const hasCoast = typeof geo.coastT === 'function';
    const snowAmt = season ? Math.max(0, Math.min(1, season.snowiness || 0)) : 0;
    const heatherAmt = season ? Math.max(0, Math.min(1, season.heather || 0)) : 0;
    const greenAmt = season ? Math.max(0, Math.min(1, season.greenness || 0.5)) : 0.5;
    const isViking = era === 'viking';

    let ptr = 0;
    for (let r = 0; r <= RINGS; r++) {
      // Non-linear radial spacing: tighter near the voxel seam, broader far out
      const u = r / RINGS;
      const rad = innerR + SPAN * (u * u * 0.65 + u * 0.35);
      // Tuck inner ring gently beneath the voxel crust so it never Z-fights
      const seamDrop = r === 0 ? 1.15 : (r === 1 ? 0.35 : 0);
      for (let s = 0; s <= SEGS; s++) {
        const ang = (s / SEGS) * Math.PI * 2;
        const wx = px + Math.cos(ang) * rad;
        const wz = pz + Math.sin(ang) * rad;
        const ix = Math.round(wx), iz = Math.round(wz);
        const ct = hasCoast ? geo.coastT(ix, iz) : 0;
        let wy = geo.height(ix, iz) - seamDrop;
        let cr, cg, cb;
        if (ct > 0.62 && wy <= WATER_LEVEL + 0.5) {
          // Open North Sea matching seaRing / coastal water
          wy = WATER_LEVEL + 0.72 - (r === 0 ? 0.35 : 0);
          cr = 0.21; cg = 0.33; cb = 0.43;
        } else {
          // Real North York Moors biome palette: dale meadow, ancient woods, high heather moor, sandstone crags
          if (wy >= 40) {
            // High moorland tops (heather & peat)
            cr = 0.33 + heatherAmt * 0.14;
            cg = 0.32 - heatherAmt * 0.04 + greenAmt * 0.05;
            cb = 0.27 + heatherAmt * 0.15;
          } else if (wy >= WATER_LEVEL + 4) {
            // Mid dale slopes & woodlands
            cr = (isViking ? 0.24 : 0.30) + (1 - greenAmt) * 0.07;
            cg = (isViking ? 0.36 : 0.41) + greenAmt * 0.08;
            cb = (isViking ? 0.20 : 0.22);
          } else {
            // Coastal cliffs & golden sands
            cr = 0.52; cg = 0.48; cb = 0.38;
          }
          // Winter snow-cap on high ridges
          if (snowAmt > 0.05 && wy > 34) {
            const sf = Math.min(1, snowAmt * Math.max(0, (wy - 34) / 14));
            cr = cr + (0.88 - cr) * sf;
            cg = cg + (0.91 - cg) * sf;
            cb = cb + (0.95 - cb) * sf;
          }
          // v2.1: 3D directional slope relief on distant rolling hills (sunlit warm south-west vs cool north shadow)
          const dhx = (geo.height(ix + 6, iz) - geo.height(ix - 6, iz)) / 12;
          const dhz = (geo.height(ix, iz + 6) - geo.height(ix, iz - 6)) / 12;
          const steep = Math.min(1, Math.hypot(dhx, dhz) * 1.4);
          if (steep > 0.42 && wy > WATER_LEVEL + 6) {
            // Exposed Yorkshire gritstone crag faces on steep escarpments
            const cf = (steep - 0.42) * 0.65;
            cr = cr + (0.44 - cr) * cf;
            cg = cg + (0.42 - cg) * cf;
            cb = cb + (0.39 - cb) * cf;
          }
          const sunDot = Math.max(-1, Math.min(1, dhx * 0.72 - dhz * 0.54));
          const shade = 1.0 + sunDot * 0.16;
          const cool = Math.max(0, -sunDot) * 0.04;
          cr = Math.max(0.05, Math.min(1, cr * shade - cool * 0.5));
          cg = Math.max(0.05, Math.min(1, cg * shade));
          cb = Math.max(0.05, Math.min(1, cb * shade + cool));
        }
        pos[ptr] = wx;
        pos[ptr + 1] = wy;
        pos[ptr + 2] = wz;
        col[ptr] = cr;
        col[ptr + 1] = cg;
        col[ptr + 2] = cb;
        ptr += 3;
      }
    }
    this.geom.attributes.position.needsUpdate = true;
    this.geom.attributes.color.needsUpdate = true;
    this.geom.computeVertexNormals();
  }

  dispose() {
    if (this.mesh && this.mesh.parent) this.mesh.parent.remove(this.mesh);
    this.geom.dispose();
    this.mat.dispose();
  }
}
