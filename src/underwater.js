// Underwater ecosystem for Moorstead: swaying kelp forests, current-bent river weeds,
// schooling North Sea fish & River Esk brown trout, seabed starfish/pebbles/shells,
// and rising air-bubble columns + swimmer breath trails.
// 100% procedural, <= 4 draw calls total, zero per-frame allocations, cleanly disposed.
import { softContext } from './softCanvas.js';
import * as THREE from 'three';
import { B, WATER_LEVEL, HEIGHT } from './defs.js';
import { hash2i } from './noise.js';

const REBUILD_DIST = 16;
const SCAN_RADIUS = 26;
const FISH_COUNT = 34;
const BUBBLE_COUNT = 160;

const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

// Build a crisp 64x64 glassy translucent air-bubble sprite (specular dot + aqua rim)
function makeBubbleTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = softContext(c);
  if (!g) return null;
  g.clearRect(0, 0, 64, 64);
  const rad = g.createRadialGradient(32, 32, 4, 32, 32, 28);
  rad.addColorStop(0.0, 'rgba(220, 250, 255, 0.08)');
  rad.addColorStop(0.55, 'rgba(185, 240, 252, 0.22)');
  rad.addColorStop(0.84, 'rgba(235, 252, 255, 0.85)');
  rad.addColorStop(0.96, 'rgba(155, 232, 248, 0.55)');
  rad.addColorStop(1.0, 'rgba(155, 232, 248, 0.0)');
  g.fillStyle = rad;
  g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  // Crisp bright sunlight specular bead on top-left
  g.fillStyle = 'rgba(255, 255, 255, 0.95)';
  g.beginPath(); g.ellipse(23, 21, 5.5, 3.6, -0.55, 0, Math.PI * 2); g.fill();
  // Tiny secondary bounce rim dot bottom-right
  g.fillStyle = 'rgba(195, 248, 255, 0.65)';
  g.beginPath(); g.arc(41, 42, 2.2, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Sculpted low-poly 3D fish geometry facing +Z (nose at +0.34, forked tail at -0.34)
// Vertex colors shade darker dorsal back -> silver/golden flank -> pale belly;
// tail vertices sit at z < -0.06 so the vertex shader can wag them gracefully!
function makeFishGeometry() {
  const pos = [];
  const col = [];
  const pushTri = (a, b, c, ca, cb, cc) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
  };
  const dorsal = [0.46, 0.58, 0.66];
  const flank  = [0.88, 0.94, 0.96];
  const belly  = [1.0, 1.0, 0.98];
  const fin    = [0.72, 0.80, 0.84];

  // Fusiform body profile: nose -> head -> mid -> tailbase
  const nose = [0, 0.00, 0.34];
  const tBase = [0, 0.00, -0.18];
  const topH = [0, 0.11, 0.14], botH = [0, -0.09, 0.14], rH = [0.075, 0.00, 0.14], lH = [-0.075, 0.00, 0.14];
  const topM = [0, 0.13, -0.01], botM = [0, -0.10, -0.01], rM = [0.085, 0.00, -0.01], lM = [-0.085, 0.00, -0.01];

  // Nose cone (4 tris)
  pushTri(nose, rH, topH, flank, flank, dorsal);
  pushTri(nose, topH, lH, flank, dorsal, flank);
  pushTri(nose, botH, rH, flank, belly, flank);
  pushTri(nose, lH, botH, flank, flank, belly);

  // Mid body quads (4 quads = 8 tris)
  const quad = (a, b, c, d, ca, cb, cc, cd) => { pushTri(a, b, c, ca, cb, cc); pushTri(a, c, d, ca, cc, cd); };
  quad(topH, rH, rM, topM, dorsal, flank, flank, dorsal);
  quad(rH, botH, botM, rM, flank, belly, belly, flank);
  quad(botH, lH, lM, botM, belly, flank, flank, belly);
  quad(lH, topH, topM, lM, flank, dorsal, dorsal, flank);

  // Taper to tail base (4 tris)
  pushTri(topM, rM, tBase, dorsal, flank, flank);
  pushTri(rM, botM, tBase, flank, belly, flank);
  pushTri(botM, lM, tBase, belly, flank, flank);
  pushTri(lM, topM, tBase, flank, dorsal, flank);

  // Forked caudal tail fin (double-sided)
  const tUp = [0, 0.13, -0.36], tMid = [0, 0.0, -0.28], tDn = [0, -0.12, -0.36];
  pushTri(tBase, tUp, tMid, fin, dorsal, fin);
  pushTri(tBase, tMid, tUp, fin, fin, dorsal);
  pushTri(tBase, tMid, tDn, fin, fin, fin);
  pushTri(tBase, tDn, tMid, fin, fin, fin);

  // Dorsal fin
  const d1 = [0, 0.12, 0.06], d2 = [0, 0.22, -0.05], d3 = [0, 0.08, -0.10];
  pushTri(d1, d2, d3, dorsal, fin, dorsal);
  pushTri(d1, d3, d2, dorsal, dorsal, fin);

  // Pectoral side fins
  const pR1 = [0.07, -0.02, 0.08], pR2 = [0.18, -0.06, -0.02], pR3 = [0.06, -0.04, -0.02];
  pushTri(pR1, pR2, pR3, fin, fin, fin);
  pushTri(pR1, pR3, pR2, fin, fin, fin);
  const pL1 = [-0.07, -0.02, 0.08], pL2 = [-0.18, -0.06, -0.02], pL3 = [-0.06, -0.04, -0.02];
  pushTri(pL1, pL3, pL2, fin, fin, fin);
  pushTri(pL1, pL2, pL3, fin, fin, fin);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

export class UnderwaterLayer {
  constructor(scene, world, geo, opts = {}) {
    this.scene = scene;
    this.world = world;
    this.geo = geo;
    this.plain = !!opts.plain;
    this.group = new THREE.Group();
    this.group.name = 'underwater-ecosystem';
    this.scene.add(this.group);

    this._center = null;
    this._time = 0;
    this._kelpMesh = null;
    this._bedMesh = null;
    this._waterSpots = []; // sampled underwater columns for fish & seabed bubbles

    // Shared animated kelp/river-weed material (GPU sway + downstream current bend!)
    this._kelpMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDayness: { value: 1 },
        uFogColor: { value: new THREE.Color(0x11586c) },
        uFogNear: { value: 2.0 },
        uFogFar: { value: 28.0 },
        uSubmerged: { value: 0.0 },
      },
      vertexShader: `
        attribute float aFlex;
        attribute vec2 aFlow;
        uniform float uTime;
        varying vec3 vColor;
        varying float vDepth;
        varying float vFlex;
        void main() {
          vColor = color;
          vFlex = aFlex;
          vec3 p = position;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          float fLen = length(aFlow);
          if (fLen > 0.01) {
            // River weed: streams gracefully downstream along aFlow with rapid current flutter
            vec2 dir = aFlow / fLen;
            vec2 perp = vec2(-dir.y, dir.x);
            float flutter = sin(uTime * 4.4 + wp.x * 1.3 + wp.z * 1.1 - aFlex * 2.8) * 0.16;
            p.xz += dir * (aFlex * aFlex * 0.58 * (0.75 + 0.25 * sin(uTime * 2.6 + wp.x))) + perp * (flutter * aFlex);
            p.y -= aFlex * aFlex * 0.28;
          } else {
            // Sea kelp: languid ocean-swell S-curve sway
            float ph = uTime * 1.55 + wp.x * 0.38 + wp.z * 0.34 - aFlex * 2.1;
            p.x += sin(ph) * 0.26 * aFlex;
            p.z += cos(ph * 0.82 + 1.1) * 0.20 * aFlex;
          }
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uDayness;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uSubmerged;
        varying vec3 vColor;
        varying float vDepth;
        varying float vFlex;
        void main() {
          float light = 0.24 + 0.76 * uDayness;
          // Rich deep olive-emerald kelp shading with subtle sunlit upper fronds
          float shade = 0.62 + 0.52 * vFlex;
          vec3 c = vColor * light * shade + vec3(0.03, 0.11, 0.06) * vFlex * vFlex * uDayness;
          float fogStart = mix(22.0, uFogNear, uSubmerged);
          float fogEnd = mix(72.0, uFogFar, uSubmerged);
          float ff = smoothstep(fogStart, fogEnd, vDepth);
          c = mix(c, uFogColor, ff * mix(0.45, 1.0, uSubmerged));
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      vertexColors: true,
      side: THREE.DoubleSide,
    });

    // Seabed static detail material (pebbles, starfish, shells)
    this._bedMat = new THREE.MeshLambertMaterial({ vertexColors: true });

    // Sculpted fish shoals (1 InstancedMesh draw call with tail-wag vertex shader!)
    this._fishGeo = makeFishGeometry();
    this._fishMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this._fishTime = { value: 0 };
    this._fishMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFishTime = this._fishTime;
      shader.vertexShader = 'uniform float uFishTime;\n' + shader.vertexShader
        .replace('#include <begin_vertex>',
          '#include <begin_vertex>\n'
          + '  float tailMask = smoothstep(0.04, -0.34, position.z);\n'
          + '  float phase = instanceMatrix[3][0] * 1.7 + instanceMatrix[3][2] * 1.3;\n'
          + '  transformed.x += sin(uFishTime * 9.5 + phase) * 0.085 * tailMask;');
    };
    this._fishInst = new THREE.InstancedMesh(this._fishGeo, this._fishMat, FISH_COUNT);
    this._fishInst.frustumCulled = false;
    this._fishInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._fishInst.count = 0;
    this.group.add(this._fishInst);

    this._fish = [];
    for (let i = 0; i < FISH_COUNT; i++) {
      this._fish.push({
        active: false,
        x: 0, y: 0, z: 0,
        yaw: 0, pitch: 0,
        speed: 1.4,
        scale: 0.75,
        river: false,
        school: i % 4,
        turnT: 0,
        targetYaw: 0,
        baseDepth: 1.5,
      });
    }

    // Rising translucent underwater air bubbles (1 THREE.Points draw call)
    this._bubbleTex = makeBubbleTexture();
    this._bubblePos = new Float32Array(BUBBLE_COUNT * 3);
    this._bubbleData = [];
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      this._bubbleData.push({
        active: false,
        x: 0, y: -999, z: 0,
        vy: 0.9,
        surfY: WATER_LEVEL + 0.85,
        phase: i * 1.37,
        amp: 0.12,
        playerBubble: i >= BUBBLE_COUNT - 48, // reserve last 48 for swimmer breath & kick trail!
      });
      this._bubblePos[i * 3 + 1] = -999;
    }
    this._bubbleGeo = new THREE.BufferGeometry();
    this._bubbleGeo.setAttribute('position', new THREE.BufferAttribute(this._bubblePos, 3));
    this._bubbleMat = new THREE.PointsMaterial({
      size: 0.145,
      ...(this._bubbleTex ? { map: this._bubbleTex } : {}),
      color: 0xe6fbff,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      sizeAttenuation: true,
      alphaTest: 0.03,
    });
    this._bubblePoints = new THREE.Points(this._bubbleGeo, this._bubbleMat);
    this._bubblePoints.frustumCulled = false;
    this.group.add(this._bubblePoints);
    this._breathEmitT = 0;
  }

  _waterColumnAt(wx, wz, checkRiver = true) {
    // Check if column has water and find bedY + surfaceY
    let surfY = -1;
    // Fast probe near expected river or sea water level
    const geo = this.geo;
    let hintY = WATER_LEVEL;
    if (checkRiver && geo && typeof geo.riverWaterLevel === 'function') {
      const rwl = geo.riverWaterLevel(wx, wz);
      if (rwl != null) hintY = Math.round(rwl);
    }
    for (let y = Math.min(HEIGHT - 2, hintY + 3); y >= Math.max(2, hintY - 4); y--) {
      if (this.world.getBlock(wx, y, wz) === B.WATER) { surfY = y; break; }
    }
    if (surfY < 0) return null;
    // Ensure top of water column (air above)
    while (surfY + 1 < HEIGHT - 1 && this.world.getBlock(wx, surfY + 1, wz) === B.WATER) surfY++;
    let bedY = surfY;
    while (bedY > 1 && this.world.getBlock(wx, bedY - 1, wz) === B.WATER) bedY--;
    const depth = surfY - bedY + 1;
    return { bedY, surfY, depth };
  }

  rebuildAround(px, pz) {
    if (this._kelpMesh) {
      this.group.remove(this._kelpMesh);
      this._kelpMesh.geometry.dispose();
      this._kelpMesh = null;
    }
    if (this._bedMesh) {
      this.group.remove(this._bedMesh);
      this._bedMesh.geometry.dispose();
      this._bedMesh = null;
    }

    const cx = Math.floor(px), cz = Math.floor(pz);
    this._center = { x: cx, z: cz };
    this._waterSpots = [];

    if (this.plain) return;

    const kPos = [], kCol = [], kFlex = [], kFlow = [];
    const bPos = [], bCol = [];
    const geo = this.geo;
    const hasFlow = geo && typeof geo.riverFlow === 'function';

    const pushKelpQuad = (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, f0, f1, c0, c1, fx, fz) => {
      kPos.push(x0, y0, z0, x1, y1, z1, x2, y2, z2, x0, y0, z0, x2, y2, z2, x3, y3, z3);
      kCol.push(c0[0], c0[1], c0[2], c0[0], c0[1], c0[2], c1[0], c1[1], c1[2],
                c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c1[0], c1[1], c1[2]);
      kFlex.push(f0, f0, f1, f0, f1, f1);
      kFlow.push(fx, fz, fx, fz, fx, fz, fx, fz, fx, fz, fx, fz);
    };

    const pushBedTri = (a, b, c, cr, cg, cb) => {
      bPos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      bCol.push(cr, cg, cb, cr, cg, cb, cr, cg, cb);
    };

    const addPebble = (x, y, z, r, h, cr, cg, cb) => {
      const top = [x, y + h, z];
      const n = 5;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        const p0 = [x + Math.cos(a0) * r, y + 0.01, z + Math.sin(a0) * r];
        const p1 = [x + Math.cos(a1) * r, y + 0.01, z + Math.sin(a1) * r];
        pushBedTri(p0, top, p1, cr, cg, cb);
      }
    };

    const addStarfish = (x, y, z, rad, rot, cr, cg, cb) => {
      const center = [x, y + 0.055, z];
      for (let arm = 0; arm < 5; arm++) {
        const a = rot + (arm / 5) * Math.PI * 2;
        const tip = [x + Math.cos(a) * rad, y + 0.018, z + Math.sin(a) * rad];
        const sideL = [x + Math.cos(a - 0.42) * rad * 0.32, y + 0.032, z + Math.sin(a - 0.42) * rad * 0.32];
        const sideR = [x + Math.cos(a + 0.42) * rad * 0.32, y + 0.032, z + Math.sin(a + 0.42) * rad * 0.32];
        pushBedTri(center, sideL, tip, cr * 1.08, cg * 1.08, cb * 1.08);
        pushBedTri(center, tip, sideR, cr * 0.92, cg * 0.92, cb * 0.92);
      }
    };

    const nearCoast = !geo || !geo.coastT || geo.coastT(cx, cz) > 0 ||
      geo.coastT(cx + 24, cz) > 0 || geo.coastT(cx - 24, cz) > 0 ||
      geo.coastT(cx, cz + 24) > 0 || geo.coastT(cx, cz - 24) > 0;
    const nearAnyRiver = !geo || !geo.nearRiver || geo.nearRiver(cx, cz, SCAN_RADIUS + 4);
    if (!nearCoast && !nearAnyRiver) return; // 0ms skip on dry inland moors & villages!

    for (let dz = -SCAN_RADIUS; dz <= SCAN_RADIUS; dz++) {
      for (let dx = -SCAN_RADIUS; dx <= SCAN_RADIUS; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > SCAN_RADIUS * SCAN_RADIUS) continue;
        // Beyond 12 blocks, sample every 2nd column (smooth density transition, 4x faster!)
        if (d2 > 144 && ((dx & 1) || (dz & 1))) continue;
        const wx = cx + dx, wz = cz + dz;
        if (!this.world.isLoaded(wx, wz)) continue;
        const col = this._waterColumnAt(wx, wz, nearAnyRiver && !(geo && geo.coastT && geo.coastT(wx, wz) > 0.25));
        if (!col) continue;

        const fl = (hasFlow && nearAnyRiver && col.surfY > WATER_LEVEL) ? geo.riverFlow(wx, wz) : null;
        const isRiver = !!(fl && fl.bank > 0.04);
        const h1 = hash2i(wx, wz, 0x4e1b);
        const h2 = hash2i(wx, wz, 0x8a3d);

        // Save viable deep spots for schooling fish & bubble vents
        if (col.depth >= 2 && h1 < (isRiver ? 0.25 : 0.09) && this._waterSpots.length < 180) {
          this._waterSpots.push({
            x: wx + 0.5, z: wz + 0.5,
            bedY: col.bedY, surfY: col.surfY + 0.88,
            depth: col.depth, river: isRiver,
            tx: isRiver ? fl.tx : 0, tz: isRiver ? fl.tz : 0,
          });
        }

        const fx = isRiver ? fl.tx * fl.bank : 0;
        const fz = isRiver ? fl.tz * fl.bank : 0;

        // 1. Kelp forests (coastal/sea depth >= 2) & trailing river weeds (rivers)
        const kelpChance = isRiver ? 0.16 : (col.depth >= 3 ? 0.22 : 0.11);
        if (h1 < kelpChance && col.depth >= 1) {
          const maxH = Math.max(0.55, col.depth - 0.38);
          const bladeH = isRiver
            ? Math.min(maxH, 0.75 + h2 * 1.15)
            : Math.min(maxH, Math.min(4.6, 1.1 + h2 * 3.4));
          const segs = bladeH > 2.2 ? 4 : (bladeH > 1.2 ? 3 : 2);
          const bx = wx + 0.25 + hash2i(wx, wz, 0x111) * 0.5;
          const bz = wz + 0.25 + hash2i(wx, wz, 0x222) * 0.5;
          const baseCol = isRiver ? [0.07, 0.24, 0.09] : [0.05, 0.20, 0.13];
          const tipCol  = isRiver ? [0.18, 0.46, 0.16] : [0.13, 0.44, 0.24];
          const fronds = isRiver ? 2 : (h2 > 0.55 ? 2 : 1);
          for (let fr = 0; fr < fronds; fr++) {
            const ang = (h2 * 6.283) + fr * 1.57;
            const w0 = isRiver ? 0.18 : 0.26;
            const ox = Math.cos(ang) * w0, oz = Math.sin(ang) * w0;
            const sh = bladeH * (fr === 0 ? 1.0 : 0.78);
            for (let s = 0; s < segs; s++) {
              const t0 = s / segs, t1 = (s + 1) / segs;
              const y0 = col.bedY + t0 * sh;
              const y1 = col.bedY + t1 * sh;
              const taper0 = 1.0 - t0 * 0.45, taper1 = 1.0 - t1 * 0.78;
              const c0 = [
                baseCol[0] + (tipCol[0] - baseCol[0]) * t0,
                baseCol[1] + (tipCol[1] - baseCol[1]) * t0,
                baseCol[2] + (tipCol[2] - baseCol[2]) * t0,
              ];
              const c1 = [
                baseCol[0] + (tipCol[0] - baseCol[0]) * t1,
                baseCol[1] + (tipCol[1] - baseCol[1]) * t1,
                baseCol[2] + (tipCol[2] - baseCol[2]) * t1,
              ];
              pushKelpQuad(
                bx - ox * taper0, y0, bz - oz * taper0,
                bx + ox * taper0, y0, bz + oz * taper0,
                bx + ox * taper1, y1, bz + oz * taper1,
                bx - ox * taper1, y1, bz - oz * taper1,
                t0, t1, c0, c1, fx, fz
              );
            }
          }
        }

        // 2. Seabed & riverbed life: smooth stones, North Sea starfish & pale shells
        if (h2 < 0.13) {
          const sx = wx + 0.2 + hash2i(wx, wz, 0x333) * 0.6;
          const sz = wz + 0.2 + hash2i(wx, wz, 0x444) * 0.6;
          if (!isRiver && col.depth >= 2 && h2 < 0.022) {
            // Coral-orange or crimson Yorkshire coast starfish
            const warm = h1 > 0.5;
            addStarfish(sx, col.bedY, sz, 0.26 + h1 * 0.12, h1 * 6.28,
              warm ? 0.88 : 0.78, warm ? 0.36 : 0.24, warm ? 0.18 : 0.34);
          } else if (h2 < 0.05) {
            // Pale scallop shell / pebble cluster
            addPebble(sx, col.bedY, sz, 0.14 + h1 * 0.08, 0.05, 0.82, 0.78, 0.68);
          } else {
            // Smooth water-worn grey/ochre riverbed cobble
            const tone = 0.34 + h1 * 0.22;
            addPebble(sx, col.bedY, sz, 0.16 + h1 * 0.16, 0.08 + h1 * 0.07, tone, tone * 0.98, tone * 0.92);
          }
        }
      }
    }

    if (kPos.length > 0) {
      const kGeo = new THREE.BufferGeometry();
      kGeo.setAttribute('position', new THREE.Float32BufferAttribute(kPos, 3));
      kGeo.setAttribute('color', new THREE.Float32BufferAttribute(kCol, 3));
      kGeo.setAttribute('aFlex', new THREE.Float32BufferAttribute(kFlex, 1));
      kGeo.setAttribute('aFlow', new THREE.Float32BufferAttribute(kFlow, 2));
      this._kelpMesh = new THREE.Mesh(kGeo, this._kelpMat);
      this._kelpMesh.frustumCulled = false;
      this.group.add(this._kelpMesh);
    }

    if (bPos.length > 0) {
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
      bGeo.computeVertexNormals();
      this._bedMesh = new THREE.Mesh(bGeo, this._bedMat);
      this._bedMesh.frustumCulled = false;
      this.group.add(this._bedMesh);
    }

    this._seedFishAndBubbles();
  }

  _seedFishAndBubbles() {
    const spots = this._waterSpots;
    if (!spots.length) {
      this._fishInst.count = 0;
      for (const f of this._fish) f.active = false;
      return;
    }
    // Sort water spots nearest to camera/player first so rich schooling clusters appear right in view!
    const cx = this._center ? this._center.x : 0;
    const cz = this._center ? this._center.z : 0;
    const nearSpots = spots.slice().sort((a, b) =>
      ((a.x - cx) ** 2 + (a.z - cz) ** 2) - ((b.x - cx) ** 2 + (b.z - cz) ** 2)
    );
    const schoolAnchors = [];
    for (let s = 0; s < 5; s++) {
      const idx = Math.min(nearSpots.length - 1, Math.floor(s * 3 + 2));
      schoolAnchors.push(nearSpots[idx]);
    }
    // Seed tight living fish schools right in the swimmer's visibility band (4..18 blocks)
    for (let i = 0; i < FISH_COUNT; i++) {
      const f = this._fish[i];
      if (f.active && this._center && Math.hypot(f.x - cx, f.z - cz) < 22) continue;
      const anchor = schoolAnchors[i % schoolAnchors.length];
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = 0.55 + (i % 5) * 0.55;
      const fx = anchor.x + Math.cos(ang) * rad;
      const fz = anchor.z + Math.sin(ang) * rad;
      const col = this._waterColumnAt(Math.floor(fx), Math.floor(fz)) || anchor;
      const minY = col.bedY + 0.42;
      const maxY = Math.max(minY + 0.15, col.surfY - 0.38);
      f.active = true;
      f.x = fx;
      f.z = fz;
      f.y = minY + ((i * 0.37) % 1) * (maxY - minY);
      f.river = anchor.river;
      f.yaw = anchor.river ? Math.atan2(-anchor.tx, -anchor.tz) : (ang + 1.2); // river trout hold against current
      f.targetYaw = f.yaw;
      f.pitch = 0;
      f.speed = anchor.river ? (0.95 + (i % 3) * 0.25) : (1.55 + (i % 5) * 0.25);
      f.scale = anchor.river ? (0.78 + (i % 3) * 0.16) : (0.92 + (i % 4) * 0.18);
      f.turnT = 0.8 + (i % 5) * 0.6;
      // Bright silvery-cobalt North Sea herring/mackerel vs speckled golden-olive River Esk brown trout
      if (f.river) {
        _col.setRGB(0.84 + (i % 3) * 0.05, 0.70 + (i % 2) * 0.08, 0.34);
      } else {
        _col.setRGB(0.68 + (i % 3) * 0.08, 0.90 + (i % 2) * 0.05, 1.0);
      }
      this._fishInst.setColorAt(i, _col);
    }
    if (this._fishInst.instanceColor) this._fishInst.instanceColor.needsUpdate = true;

    // Seed ambient seabed/riverbed bubble streams
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = this._bubbleData[i];
      if (b.playerBubble) continue;
      const sp = spots[(i * 11) % spots.length];
      b.active = true;
      b.x = sp.x + (((i * 37) % 100) / 100 - 0.5) * 2.2;
      b.z = sp.z + (((i * 53) % 100) / 100 - 0.5) * 2.2;
      b.surfY = sp.surfY - 0.08;
      b.y = sp.bedY + 0.15 + (((i * 29) % 100) / 100) * Math.max(0.3, sp.depth - 0.4);
      b.vy = 0.65 + ((i * 17) % 100) / 100 * 0.65;
      b.amp = 0.08 + ((i * 13) % 100) / 100 * 0.10;
    }
  }

  emitSwimmerBubbles(x, y, z, surfY, count = 4) {
    let emitted = 0;
    for (let i = BUBBLE_COUNT - 48; i < BUBBLE_COUNT && emitted < count; i++) {
      const b = this._bubbleData[i];
      if (b.active) continue;
      b.active = true;
      b.x = x + (Math.random() - 0.5) * 0.45;
      b.y = y + (Math.random() - 0.5) * 0.22;
      b.z = z + (Math.random() - 0.5) * 0.45;
      b.surfY = surfY - 0.06;
      b.vy = 0.95 + Math.random() * 0.85;
      b.phase = Math.random() * Math.PI * 2;
      b.amp = 0.09 + Math.random() * 0.08;
      emitted++;
    }
  }

  update(dt, playerPos, camPos, sky, submerged = 0, playerSwimming = false) {
    if (!this.world || !playerPos) return;
    this._time += dt;
    this._kelpMat.uniforms.uTime.value = this._time;
    this._fishTime.value = this._time;

    const dayness = (sky && sky.sol) ? sky.sol.dayness : 1.0;
    this._kelpMat.uniforms.uDayness.value = dayness;
    this._kelpMat.uniforms.uSubmerged.value = submerged;
    if (this.scene && this.scene.fog) {
      this._kelpMat.uniforms.uFogColor.value.copy(this.scene.fog.color);
      this._kelpMat.uniforms.uFogNear.value = this.scene.fog.near;
      this._kelpMat.uniforms.uFogFar.value = this.scene.fog.far;
    }

    const focus = camPos || playerPos;
    if (!this._center || Math.hypot(focus.x - this._center.x, focus.z - this._center.z) > REBUILD_DIST) {
      this.rebuildAround(focus.x, focus.z);
    }

    // Animate schooling fish (strictly staying inside B.WATER!)
    let activeFish = 0;
    for (let i = 0; i < FISH_COUNT; i++) {
      const f = this._fish[i];
      if (!f.active) continue;

      f.turnT -= dt;
      if (f.turnT <= 0) {
        f.turnT = 1.1 + ((i * 19 + Math.floor(this._time)) % 10) * 0.25;
        f.targetYaw = f.yaw + (((i * 31 + Math.floor(this._time * 3)) % 100) / 100 - 0.5) * 1.4;
      }

      // Gently dart away if swimmer comes very close
      const dpx = f.x - playerPos.x, dpz = f.z - playerPos.z;
      const dp = Math.hypot(dpx, dpz);
      let spd = f.speed;
      if (dp < 3.6 && dp > 0.01 && Math.abs(f.y - (playerPos.y + 1.0)) < 2.2) {
        f.targetYaw = Math.atan2(dpx, dpz);
        spd *= 2.1;
      }

      // Smooth angular steering
      let dYaw = f.targetYaw - f.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      f.yaw += dYaw * Math.min(1, dt * 2.8);

      const nx = f.x + Math.sin(f.yaw) * spd * dt;
      const nz = f.z + Math.cos(f.yaw) * spd * dt;
      const ny = f.y + Math.sin(this._time * 1.7 + i) * 0.16 * dt;

      // Keep fish strictly in water blocks — bounce smoothly off seabed/banks/surface
      const ahead = this.world.getBlock(Math.floor(nx + Math.sin(f.yaw) * 0.55), Math.floor(ny), Math.floor(nz + Math.cos(f.yaw) * 0.55));
      const inWater = this.world.getBlock(Math.floor(nx), Math.floor(ny), Math.floor(nz)) === B.WATER;
      const aboveWater = this.world.getBlock(Math.floor(nx), Math.floor(ny + 0.42), Math.floor(nz)) === B.WATER;
      const belowWater = this.world.getBlock(Math.floor(nx), Math.floor(ny - 0.35), Math.floor(nz)) === B.WATER;

      if (inWater && ahead === B.WATER) {
        f.x = nx; f.z = nz;
        if (!aboveWater) f.y = Math.min(ny, Math.floor(ny) + 0.48);
        else if (!belowWater) f.y = Math.max(ny, Math.floor(ny) + 0.42);
        else f.y = ny;
      } else {
        // Turn cleanly back into open water
        f.targetYaw = f.yaw + Math.PI * 0.72;
        f.yaw += Math.PI * 0.35 * Math.min(1, dt * 6);
      }

      _dummy.position.set(f.x, f.y, f.z);
      _dummy.rotation.set(Math.sin(this._time * 1.9 + i) * 0.08, f.yaw, 0);
      _dummy.scale.setScalar(f.scale);
      _dummy.updateMatrix();
      this._fishInst.setMatrixAt(activeFish++, _dummy.matrix);
    }
    this._fishInst.count = activeFish;
    if (activeFish > 0) this._fishInst.instanceMatrix.needsUpdate = true;

    // Emit rising breath & swim-stroke bubbles in a natural arc 1.2..2.8m away from the lens (never plastered huge on camera!)
    if (submerged > 0.2 || playerSwimming) {
      this._breathEmitT -= dt;
      if (this._breathEmitT <= 0) {
        this._breathEmitT = submerged > 0.2 ? 0.16 : 0.32;
        const bx = Math.floor(playerPos.x), bz = Math.floor(playerPos.z);
        const col = this._waterColumnAt(bx, bz);
        if (col) {
          const ang = Math.random() * Math.PI * 2;
          const dist = submerged > 0.2 ? (1.2 + Math.random() * 1.8) : (0.4 + Math.random() * 0.7);
          const emitX = (camPos && submerged > 0.2 ? camPos.x : playerPos.x) + Math.cos(ang) * dist;
          const emitZ = (camPos && submerged > 0.2 ? camPos.z : playerPos.z) + Math.sin(ang) * dist;
          const emitY = submerged > 0.2 ? Math.max(col.bedY + 0.18, (camPos ? camPos.y - 0.55 : playerPos.y + 0.85)) : (playerPos.y + 0.65);
          this.emitSwimmerBubbles(emitX, emitY, emitZ, col.surfY + 0.86, submerged > 0.2 ? 3 : 2);
        }
      }
    }

    // Update rising underwater bubbles
    const posArr = this._bubblePos;
    const spots = this._waterSpots;
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = this._bubbleData[i];
      if (!b.active) {
        posArr[i * 3 + 1] = -999;
        continue;
      }
      b.y += b.vy * dt;
      if (b.y >= b.surfY) {
        if (b.playerBubble || !spots.length) {
          b.active = false;
          posArr[i * 3 + 1] = -999;
          continue;
        }
        // Respawn ambient seabed bubble at a sampled column
        const sp = spots[(i * 13 + Math.floor(this._time * 3)) % spots.length];
        b.x = sp.x + (Math.random() - 0.5) * 1.8;
        b.z = sp.z + (Math.random() - 0.5) * 1.8;
        b.y = sp.bedY + 0.14;
        b.surfY = sp.surfY - 0.08;
      }
      const wobX = Math.sin(this._time * 3.1 + b.phase) * b.amp;
      const wobZ = Math.cos(this._time * 2.7 + b.phase) * b.amp;
      posArr[i * 3]     = b.x + wobX;
      posArr[i * 3 + 1] = b.y;
      posArr[i * 3 + 2] = b.z + wobZ;
    }
    this._bubbleGeo.attributes.position.needsUpdate = true;
    this._bubbleMat.opacity = submerged > 0.15 ? 0.92 : 0.58;
  }

  dispose() {
    if (this._kelpMesh) { this.group.remove(this._kelpMesh); this._kelpMesh.geometry.dispose(); this._kelpMesh = null; }
    if (this._bedMesh) { this.group.remove(this._bedMesh); this._bedMesh.geometry.dispose(); this._bedMesh = null; }
    if (this._fishInst) { this.group.remove(this._fishInst); this._fishInst.dispose(); }
    if (this._fishGeo) this._fishGeo.dispose();
    if (this._fishMat) this._fishMat.dispose();
    if (this._kelpMat) this._kelpMat.dispose();
    if (this._bedMat) this._bedMat.dispose();
    if (this._bubblePoints) this.group.remove(this._bubblePoints);
    if (this._bubbleGeo) this._bubbleGeo.dispose();
    if (this._bubbleMat) this._bubbleMat.dispose();
    if (this._bubbleTex) this._bubbleTex.dispose();
    if (this.group && this.group.parent) this.group.parent.remove(this.group);
  }
}
