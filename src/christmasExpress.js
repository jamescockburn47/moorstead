import { softContext } from './softCanvas.js';
import { mountTour } from './expressTour.js';
// src/christmasExpress.js — Public "Moorstead Christmas Express" Solo Adventure (c.1900 Yorkshire Moors).
// Transient solo experience, with no multiplayer or village brain dependency.
//   • Start on snowy Pickering Platform beside the waiting N.E.R. No. 1275.
//   • The train NEVER leaves without you — board when ready, ride across the snowy Yorkshire moors,
//     and step off at Levisham, Goathland, and Grosmont to recover 3 Yuletide Mail Parcels while
//     N.E.R. No. 1275 waits patiently at every platform until you climb back aboard!
//   • Reserved empty seat in the decorated Victorian carriage (never sit inside another passenger).
//   • Cold, hunger, fatigue, damage & inventory clutter completely turned off.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { disposeModel } from './disposeModel.js';
import { postcardPath, postcardUrl } from './postcardLinks.js';
import { makeGrotto } from './whitbyGrotto.js';
import { openMerrills } from './expressMerrills.js';
import { openDraughts } from './expressDraughts.js';
import { makeFatherChristmas } from './fatherChristmas.js';
import { findMail, platformExit } from './expressParcel.js';
import { isSolid, isLiquid } from './defs.js';
import { makeVillager, lookFromSpec, outfitSpecFor } from './entities.js';

export const CHRISTMAS_GREETINGS = [
  { id: 'merry',  label: '🎄 Happy Christmas!',   text: '🎄 A merry Christmastide to thee!' },
  { id: 'aboard', label: '🚂 All aboard!',        text: '🚂 All aboard N.E.R. No. 1275!' },
  { id: 'bells',  label: '🔔 Hark the bells!',    text: '🔔 Hark — the parish bells of Goathland!' },
];
const SAFE_GREETING_SET = new Set(CHRISTMAS_GREETINGS.map(g => g.text));
export function isAllowedChristmasGreeting(text) {
  return SAFE_GREETING_SET.has(String(text || '').trim());
}

const TRAVELLER_NAMES = [
  'Clara of York', 'Arthur of Whitby', 'Elsie of Goathland', 'Thomas of Pickering',
  'Beatrice of Scarborough', 'George of Grosmont', 'Florence of Malton', 'Henry of Levisham',
];
export function pickChristmasSession() {
  const name = TRAVELLER_NAMES[Math.floor(Math.random() * TRAVELLER_NAMES.length)];
  return { room: 'christmas-express-solo', name };
}

// Dress the live lead passenger carriage with festive Victorian Christmas garlands,
// miniature glowing tabletop trees, brass paraffin lamps, mince pies, gifts & seated passengers!
// Leaves seat (+0.55, -0.85) completely open for the player so they sit face-to-face across the table.
export function dressLiveChristmasCarriage(g) {
  if (!g || g.userData._christmasDressed) return;
  g.userData._christmasDressed = true;

  const coach = g;
  g = new THREE.Group();
  const matPine   = new THREE.MeshLambertMaterial({ color: 0x1c4a2b });
  const matPineLt = new THREE.MeshLambertMaterial({ color: 0x2a663d });
  const matBerry  = new THREE.MeshPhongMaterial({ color: 0xc81e24, specular: 0xffb8b8, shininess: 85 });
  const matVelvet = new THREE.MeshLambertMaterial({ color: 0x9e1822 });
  const matBrass  = new THREE.MeshPhongMaterial({ color: 0xd8aa3c, specular: 0xfff2be, shininess: 85 });
  const matGold   = new THREE.MeshPhongMaterial({ color: 0xe6b83e, specular: 0xfff6cc, shininess: 95 });
  const matLace   = new THREE.MeshLambertMaterial({ color: 0xf6efe0 });
  const matChina  = new THREE.MeshPhongMaterial({ color: 0xfbf8f0, specular: 0xffffff, shininess: 80 });
  const matPie    = new THREE.MeshLambertMaterial({ color: 0xc2813a });
  const matGlass  = new THREE.MeshBasicMaterial({ color: 0xffe49c });
  const matStar   = new THREE.MeshBasicMaterial({ color: 0xfff4b8 });
  const matParcel = new THREE.MeshLambertMaterial({ color: 0x1e5a3e });
  const matPot    = new THREE.MeshLambertMaterial({ color: 0x8d472a });
  const matBoot   = new THREE.MeshLambertMaterial({ color: 0x231712 });

  const boughGeo = new THREE.SphereGeometry(0.08, 6, 4);
  const berryGeo = new THREE.SphereGeometry(0.025, 5, 4);
  const bellGeo  = new THREE.ConeGeometry(0.046, 0.08, 6);

  for (const s of [-1, 1]) {
    const gx = s * 1.03;
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const gz = -3.1 + t * 6.2;
      const swag = Math.abs(Math.sin(t * Math.PI * 3)) * 0.13;
      const gy = 2.58 - swag;
      const bough = new THREE.Mesh(boughGeo, i % 2 === 0 ? matPine : matPineLt);
      bough.position.set(gx, gy, gz); bough.scale.set(0.85, 0.72, 1.35); g.add(bough);
      if (i % 3 === 0) {
        const berry = new THREE.Mesh(berryGeo, matBerry);
        berry.position.set(gx - s * 0.055, gy - 0.02, gz); g.add(berry);
      }
    }
    for (const pz of [-1.1, 1.1]) {
      const bow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.10, 0.15), matVelvet);
      bow.position.set(s * 1.07, 2.56, pz); g.add(bow);
      const bell = new THREE.Mesh(bellGeo, matBrass);
      bell.position.set(s * 1.05, 2.45, pz); g.add(bell);
    }
  }

  for (const ze of [-1, 1]) {
    const wz = ze * 3.44;
    const wreath = new THREE.Group();
    wreath.position.set(0, 2.30, wz);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const lf = new THREE.Mesh(new THREE.SphereGeometry(0.052, 5, 4), k % 2 ? matPine : matPineLt);
      lf.position.set(Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0); wreath.add(lf);
      if (k % 2 === 0) {
        const br = new THREE.Mesh(berryGeo, matBerry);
        br.position.set(Math.cos(a) * 0.22, Math.sin(a) * 0.22, -ze * 0.03); wreath.add(br);
      }
    }
    const wBow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.05), matVelvet);
    wBow.position.set(0, -0.21, -ze * 0.03); wreath.add(wBow);
    g.add(wreath);
  }

  for (const zc of [0, 2.2]) {
    for (const sx of [-1, 1]) {
      const tx = sx * 0.80, ty = 1.555;
      const runner = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.008, 0.84), matLace);
      runner.position.set(tx, ty, zc); g.add(runner);
      const lx = tx + sx * 0.14, lz = zc + 0.24;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.068, 0.04, 8), matBrass);
      base.position.set(lx, ty + 0.02, lz); g.add(base);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.14, 7), matBrass);
      stem.position.set(lx, ty + 0.11, lz); g.add(stem);
      const shade = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), matGlass);
      shade.position.set(lx, ty + 0.21, lz); shade.scale.set(1, 1.15, 1); g.add(shade);

      if (zc === 0) {
        const mx = tx - sx * 0.05, mz = zc - 0.12;
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.046, 0.085, 7), matPot);
        pot.position.set(mx, ty + 0.042, mz); g.add(pot);
        for (const [y, r, h, ti] of [[0.15, 0.15, 0.15, 0], [0.26, 0.11, 0.14, 1], [0.36, 0.075, 0.13, 2]]) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), ti % 2 ? matPineLt : matPine);
          cone.position.set(mx, ty + y, mz); g.add(cone);
          for (let bi = 0; bi < 3; bi++) {
            const a = (bi / 3) * Math.PI * 2 + ti;
            const orb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 5, 4), (bi + ti) % 2 ? matBerry : matGold);
            orb.position.set(mx + Math.cos(a) * r * 0.8, ty + y - 0.025, mz + Math.sin(a) * r * 0.8); g.add(orb);
          }
        }
        const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.036), matStar);
        st.position.set(mx, ty + 0.44, mz); g.add(st);
      }

      const px = tx - sx * 0.04, pz = zc + 0.18;
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.014, 10), matChina);
      plate.position.set(px, ty + 0.008, pz); g.add(plate);
      for (const [ox, oz] of [[-0.026, -0.012], [0.028, -0.01], [0, 0.03]]) {
        const pie = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.02, 7), matPie);
        pie.position.set(px + ox, ty + 0.022, pz + oz); g.add(pie);
      }
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.10, 0.13), matParcel);
      box.position.set(tx + sx * 0.08, ty + 0.055, zc - 0.25); g.add(box);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.156, 0.106, 0.024), matVelvet);
      rib.position.copy(box.position); g.add(rib);
    }
  }

  // Only bake the fixed decorations. Convert the octahedron and indexed
  // primitives to the same format, in coach coordinates, before merging.
  const batches = new Map();
  g.updateMatrixWorld(true);
  g.traverse(o => {
    if (!o.isMesh) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    if (!batches.has(o.material)) batches.set(o.material, []);
    batches.get(o.material).push(geo);
  });
  for (const [material, pieces] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
    mesh.name = 'Christmas trim';
    coach.add(mesh);
    pieces.forEach(piece => piece.dispose());
  }
  g = coach;

  // Three seated Victorian passengers across the table (player's seat at +0.55, -0.85 stays 100% clear!)
  const seated = [
    { id: 'Mrs Whitmore', role: 'herbwife', x: 0.60, z: 0.86, yaw: Math.PI - 0.08, legCol: 0x4e3c4c },
    { id: 'james', role: 'farmer', x: -0.60, z: 0.86, yaw: Math.PI + 0.2, legCol: 0x3b352c },
    { id: 'bess',   role: 'herbalist', x: -0.60, z:  3.00, yaw: Math.PI + 0.15, legCol: 0x2e4538 },
  ];
  for (const cs of seated) {
    const spec = outfitSpecFor(cs.role, cs.id);
    spec.scale = Math.min(0.84, Math.max(0.76, (spec.scale || 1) * 0.80));
    if (cs.id === 'Mrs Whitmore') {
      spec.hair = 0xe2dfd7;
      spec.jacket = 0xc7a19b;
      spec.extras = [{kind:'shawl',color:0x9b2540},{kind:'skirt',color:cs.legCol},{kind:'bonnet',color:0x55344f}];
    }
    const model = makeVillager(lookFromSpec(spec));
    model.group.name = cs.id;
    // The shared rig stores both arms after the two legs.
    for (const leg of model.legs.slice(0,2)) leg.visible = false;
    for (const arm of model.legs.slice(2)) {
      arm.rotation.x = -.54;
      arm.position.z += .12;
    }
    const matTrouser = new THREE.MeshLambertMaterial({ color: cs.legCol });
    const seatLegs = new THREE.Group();
    for (const lx of [-0.12, 0.12]) {
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.135, 0.36), matTrouser);
      thigh.position.set(lx, 0.49, 0.16); seatLegs.add(thigh);
      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.33, 0.135), matTrouser);
      shin.position.set(lx, 0.31, 0.30); seatLegs.add(shin);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.095, 0.20), matBoot);
      boot.position.set(lx, 0.11, 0.34); seatLegs.add(boot);
    }
    model.group.traverse(o => { o.userData.sharedRig = true; });
    model.group.add(seatLegs);
    model.group.position.set(cs.x, 1.15, cs.z);
    model.group.rotation.y = cs.yaw;
    g.add(model.group);
  }
}

function buildFatherChristmas() {
  const model = makeFatherChristmas(1.06);
  const g = model.group;
  g.userData.greeting = { arm: model.arms[0], lanternArm: model.arms[1], lamp: model.lamp, light: model.light };
  return g;
}

function makeParcelSign(label) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 560; c.height = 116;
  const ctx = softContext(c);
  if (!ctx) return null;
  ctx.clearRect(0, 0, 560, 116);
  ctx.fillStyle = 'rgba(252, 246, 228, 0.96)';
  ctx.strokeStyle = '#c89428';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(12, 12, 536, 92, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#8e1820';
  ctx.font = 'bold 32px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('🎁 ' + (label || 'Yuletide Mail Parcel'), 280, 54);
  ctx.fillStyle = '#185c30';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillText('Walk Here to Collect!', 280, 88);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(2.3, 0.48, 1);
  sp.position.set(0, 2.05, 0);
  sp.renderOrder = 30;
  return sp;
}

function buildMailParcel(colorHex, ribbonHex, label) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.58, 0.72), new THREE.MeshLambertMaterial({ color: colorHex }));
  box.position.y = 0.31; g.add(box);
  const matRib = new THREE.MeshPhongMaterial({ color: ribbonHex, specular: 0xfff0c0, shininess: 85 });
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.11), matRib); r1.position.y = 0.31; g.add(r1);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62, 0.76), matRib); r2.position.y = 0.31; g.add(r2);
  // Tall, unmissable golden sky-beacon + warm point light so parcels are visible from anywhere at the station!
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.38, 22.0, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe078, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false })
  );
  beam.position.y = 11.2; g.add(beam);
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.12, 22.0, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff8cc, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
  );
  core.position.y = 11.2; g.add(core);

  const sign = makeParcelSign(label);
  if (sign) { sign.visible = false; g.userData.sign = sign; g.add(sign); }
  return g;
}

export class ChristmasExpressController {
  constructor(game, session) {
    this.game = game;
    this.session = session;
    this.active = true;
    this.found = new Set();
    this.match = null;
    this.departuresConfirmed = new Set();
    this.completed = false;
    this.carolsMuted = false;
    this.root = new THREE.Group();
    this.parcels = [];
    this.fathers = [];
    this.hudEl = null;
    this.cardEl = null;
    this._t = 0;

    // Safe-circling Yorkshire folklore mode: Barghests & Boggarts circle in the distance with red eyes, NEVER attack!
    if (game.world) game.world.christmasSafeMode = true;

    // Player-paced train controller: Pickering -> Levisham -> Goathland -> Grosmont -> Whitby!
    // Starts cleanly past RAKE (12) so wheels never spin in place at Pickering buffers.
    const rp = game.world?.gen?.geo?.railPath?.();
    const stS = rp?.stationS || [0];
    this.stationS = stS;
    this.stations = game.world?.gen?.geo?.railway?.() || [];
    this.routeStops = [];
    for (const want of ['Pickering', 'Levisham', 'Goathland', 'Grosmont', 'Whitby']) {
      const idx = this.stations.findIndex(s => s.name === want);
      if (idx >= 0) this.routeStops.push(idx);
    }
    if (this.routeStops.length < 2) this.routeStops = this.stations.map((_, i) => i);
    this.routeCursor = 0;
    this.stationIdx = this.routeStops[0] || 0;
    this.targetStationIdx = this.stationIdx;
    this.trainS = Math.max(12.2, stS[this.stationIdx] || 12.2);
    this.trainV = 0;
    this.autoViews = !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.viewTime = 0;
    this.legElapsed = this.legDuration = 0;
    this.trainMode = 'dwell';  // 'dwell' (waiting for player!) | 'run' (gliding to next stop)


    this._setupWorldProps();
    this._mountHud();
  }

  // Spiral search for a genuinely open, dry, well-spaced spot clear of ALL buildings,
  // railway tracks, Christmas trees, and other props so NOTHING ever clips!
  _findOpenSpot(targetX, targetZ, avoidPts = [], minAvoid = 6.5, minRail = 3.8, loadedOnly = false) {
    const g = this.game;
    const world = g.world, gen = world.gen, geo = gen.geo;
    const firPts = (geo.villages || []).map(v => v._christmasFir).filter(Boolean);
    const allAvoid = avoidPts.concat(firPts);
    const isClear = (x, z) => {
      if (geo.nearTownBuilding && geo.nearTownBuilding(x, z, 3)) return false;
      if (geo.railInfo) {
        const ri = geo.railInfo(x, z);
        if (ri && ri.d < minRail) return false;
      }
      if (geo.riverWaterLevel && geo.riverWaterLevel(x, z) != null) return false;
      for (const ap of allAvoid) {
        if (Math.hypot(x + 0.5 - ap.x, z + 0.5 - ap.z) < minAvoid) return false;
      }
      const sy = gen.height(x, z);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (loadedOnly && !world.isLoaded(x + dx, z + dz)) return false;
        const hy = gen.height(x + dx, z + dz);
        if (Math.abs(hy - sy) > 2) return false;
        for (let dy = 1; dy <= 5; dy++) {
          const block = world.getBlock(x + dx, hy + dy, z + dz);
          if (isSolid(block) || isLiquid(block)) return false;
        }
      }
      return true;
    };
    const bx = Math.round(targetX), bz = Math.round(targetZ);
    if (isClear(bx, bz)) return { x: bx, z: bz, y: gen.height(bx, bz) + 1 };
    for (let r = 2; r <= 24; r += 2) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const x = bx + Math.round(r * Math.cos(ang));
        const z = bz + Math.round(r * Math.sin(ang));
        if (isClear(x, z)) return { x, z, y: gen.height(x, z) + 1 };
      }
    }
    return loadedOnly ? null : { x: bx, z: bz, y: gen.height(bx, bz) + 1 };
  }

  _setupWorldProps() {
    const g = this.game;
    const geo = g.world?.gen?.geo;
    if (!geo) return;
    const stList = this.stations;
    const placedPts = [];
    // Keep exactly two lights in the render list. Hidden props retain their
    // local light transforms so the moving lantern still follows the arm.
    this.lamps = [new THREE.PointLight(0xffd39a, 9, 13, 1.35), new THREE.PointLight(0xffd268, 0, 16, 1.3)];
    this.root.add(...this.lamps);

    // Face the waiting locomotive from the open approach to the platform.
    if (stList[this.stationIdx]) {
      const p = geo.samplePos(this.trainS);
      const spot = this._findOpenSpot(p.x + p.tx*14 + p.tz*6, p.z + p.tz*14 - p.tx*6, placedPts, 3.8, 3.5);
      // The lamp spill keeps the black boiler and brasswork legible at night.
      const glow = this.lamps[0];
      glow.position.set(p.x + p.tx*10 + p.tz*4, spot.y+3.2, p.z + p.tz*10 - p.tx*4);

      this.startSpawn = {
        x: spot.x + .5, y: spot.y + .2, z: spot.z + .5,
        yaw: Math.atan2(spot.x - p.x - p.tx*10, spot.z - p.z - p.tz*10),
      };
    }

    // 2. Place 3 Yuletide Mail Parcels cleanly spaced at Levisham, Goathland & Grosmont!
    const parcelSpecs = [
      { name: 'Levisham',  id: 'levisham',  label: 'Levisham Yuletide Mail Sack',  col: 0x9e1c24, rib: 0xe6b83e },
      { name: 'Goathland', id: 'goathland', label: 'Goathland Caroller Parcel',    col: 0x185c30, rib: 0xe6b83e },
      { name: 'Grosmont',  id: 'grosmont',  label: 'Grosmont Brass Handbell Box',  col: 0x244888, rib: 0xf4e8c4 },
    ];
    for (const ps of parcelSpecs) {
      const stIdx = stList.findIndex(s => s.name === ps.name);
      if (stIdx < 0 || stIdx >= this.stationS.length) continue;
      const sp = geo.samplePos(this.stationS[stIdx]);
      const along = ps.id === 'goathland' ? -12 : 11;
      const exit = platformExit(sp);
      const pSpot = {x: exit.x - sp.tz*14 + sp.tx*along, z: exit.z + sp.tx*14 + sp.tz*along, y:sp.deck+1};
      const mesh = buildMailParcel(ps.col, ps.rib, ps.label);
      mesh.visible = false;
      mesh.position.set(pSpot.x + 0.5, pSpot.y, pSpot.z + 0.5);
      this.root.add(mesh);
      const pVec = new THREE.Vector3(pSpot.x + 0.5, pSpot.y, pSpot.z + 0.5);
      this.parcels.push({ ...ps, sp, exit, along, stIdx, stName: ps.name, pos: pVec, mesh, baseY: pSpot.y, _verifiedLoaded: false });
      placedPts.push({ x: pVec.x, z: pVec.z });
    }

    // 3. Place Old Father Christmas awaiting your grand arrival cleanly beside snowy WHITBY Platform!
    const whitbyIdx = stList.findIndex(s => s.name === 'Whitby');
    if (whitbyIdx >= 0 && whitbyIdx < this.stationS.length) {
      const ws = geo.samplePos(this.stationS[whitbyIdx]);
      // Stand on the level platform, three blocks before the station marker.
      const x = Math.round(ws.x - ws.tx*3 - ws.tz*4) + .5;
      const z = Math.round(ws.z - ws.tz*3 + ws.tx*4) + .5;
      const pos = new THREE.Vector3(x, ws.deck+1, z);
      const mesh = buildFatherChristmas();
      mesh.position.copy(pos);
      mesh.visible = false;
      this.grotto = makeGrotto();
      const cabin = this.grotto.root;
      cabin.position.copy(pos);
      cabin.rotation.y = Math.atan2(-ws.tx,-ws.tz);
      this.root.add(mesh,cabin);
      this.finaleLights = [cabin.getObjectByProperty('isPointLight', true), mesh.userData.greeting.light];
      this.root.traverse(o => {
        if (o.isPointLight && !this.lamps.includes(o)) o.visible = false;
      });
      this.fathers.push({mesh,pos,where:'Whitby'});
      this.grottoBounds = {parts:[{group:cabin,halfWidth:2.04,height:3.45,length:2.4}]};
    }

    g.scene.add(this.root);
  }

  // Player-paced train kinematics: NEVER leaves without you!
  // Departs smoothly to the next station ONLY when you are aboard and ready.
  stepTrain(dt, geo) {
    const g = this.game;
    // Integrate slow frames in small steps. Stop immediately upon arrival.
    if (dt > 0.05) {
      const steps = Math.ceil(Math.min(dt, 0.2) / 0.05);
      let state;
      for (let i = 0; i < steps; i++) {
        state = this.stepTrain(Math.min(dt, 0.2) / steps, geo);
        if (state.mode === 'dwell') break;
      }
      return state;
    }
    const stepDt = Math.max(0.001, dt || 0.016);
    const riding = g.state === 'riding';

    // If waiting at a station and player is aboard, advance to the next stop on our Pickering -> Whitby route!
    // An uncollected parcel requires an explicit choice to forward the mail.
    if (this.trainMode === 'dwell' && riding) {
      const hereParcel = this.parcels.find(p => p.stIdx === this.stationIdx);
      const needsStopHere = hereParcel && !this.found.has(hereParcel.id) && !this.departuresConfirmed.has(this.stationIdx);
      if (!needsStopHere && this.routeCursor < this.routeStops.length - 1) {
        this.routeCursor++;
        this.targetStationIdx = this.routeStops[this.routeCursor];
        const len = geo.railPath().length;
        const destS = Math.min(len - 12.2, this.stationS[this.targetStationIdx]);
        // Seven seconds gathering speed and five braking. Integrating the
        // two ramps leaves six seconds less than the full run at cruise.
        this.legStart = this.trainS;
        this.legElapsed = this.viewTime = 0;
        this.legDuration = Math.max(42, (destS-this.trainS)/11.5 + 6);
        this.legCruiseV = (destS-this.trainS)/(this.legDuration-6);
        this.trainMode = 'run';

        if (this.routeCursor === 1) g.audio?.whistle?.(0.32);
        else g.audio?.chime?.(587, 0.14);
        // Default to the Guided Victorian Stories & automatic scenic cameras on departure!
        if (this.routeCursor === 1 && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          this.autoViews = true;
          this.viewTime = 0;
        }
      }
    }

    if (this.trainMode === 'run') {
      const len = geo.railPath().length;
      const destS = Math.min(len - 12.2, this.stationS[this.targetStationIdx]);
      const t = this.legElapsed = Math.min(this.legDuration, this.legElapsed+stepDt);
      const left = this.legDuration-t, v = this.legCruiseV;
      if (this.autoViews && riding && !this.cardEl) this.viewTime += stepDt;
      if (left <= 0) {
        this.trainS = destS;
        this.trainV = 0;
        this.stationIdx = this.targetStationIdx;
        this.trainMode = 'dwell';
      } else if (t<7) {
        this.trainV = v*t/7;
        this.trainS = this.legStart + this.trainV*t/2;
      } else if (left<5) {
        this.trainV = v*left/5;
        this.trainS = destS - this.trainV*left/2;
      } else {
        this.trainV = v;
        this.trainS = this.legStart + v*(t-3.5);
      }
    } else {
      this.trainV = 0;
    }

    return {
      s: this.trainS,
      mode: this.trainMode,
      dir: 0,
      i: this.stationIdx,
      speed: this.trainV,
    };
  }

  _mountHud() {
    if (typeof document === 'undefined') return;
    const g = this.game;
    const wrap = document.createElement('div');
    wrap.id = 'xmas-express-hud';
    wrap.hidden = true;
    wrap.innerHTML = `
      <div class="express-bar">
        <span class="express-progress"></span>
        <button class="express-hop"></button>
        <button class="express-ticket-btn">Your ticket</button>
        <button class="express-skip"></button>
        <button class="express-tour" aria-controls="express-stories" hidden></button>
        <button class="express-play"></button>
        <button class="express-draughts"></button>
        <button class="express-music" aria-label="Toggle carols"></button>
        <button class="express-settings" aria-label="Journey settings">⚙</button>
      </div>
      <div class="express-help"></div>
      <aside id="express-stories" aria-label="Victorian Christmas on the moors" hidden></aside>
      <div id="xmas-camera-dock" hidden>
        <small></small>
        <div><button class="express-auto" aria-label="Automatic camera changes">Auto</button><button data-view="seat"></button><button data-view="driver"></button><button data-view="overhead"></button></div>
      </div>`;
    const find = sel => wrap.querySelector(sel);
    this.hudEl = wrap;
    this.questPill = find('.express-progress');
    this.hopBtn = find('.express-hop');
    this.departBtn = find('.express-skip');
    this.ticketBtn = find('.express-ticket-btn');
    find('.express-settings').onclick = () => this.showSettings();
    this.musicBtn = find('.express-music');
    this.playBtn = find('.express-play');
    this.playBtn.onclick = () => openMerrills(this);
    this.draughtsBtn = find('.express-draughts');
    this.draughtsBtn.onclick = () => openDraughts(this);
    this.help = find('.express-help');
    this.syncTour = mountTour(this, find('#express-stories'), find('.express-tour'));
    this.camDock = find('#xmas-camera-dock');
    this.autoBtn = find('.express-auto');
    this.autoBtn.onclick = () => {
      this.autoViews = !this.autoViews;
      this.viewTime = 0;
      this._syncButtons();
    };
    this.camBtns = [...wrap.querySelectorAll('[data-view]')];
    this.camBtns.forEach(btn => btn.onclick = () => {
      g.setRideView(btn.dataset.view);
      this._syncButtons();
    });
    this.hopBtn.onclick = () => this._hop();
    this.departBtn.onclick = () => this._skip();
    this.ticketBtn.onclick = () => this.showTicket();
    this.musicBtn.onclick = () => {
      if (g.audio.muted) { this.showSettings(); return; }
      if (!g.audio.ctx || g.audio.ctx.state === 'suspended') this.carolsMuted = false;
      else this.carolsMuted = !this.carolsMuted;
      if (this.carolsMuted) g.carolBox?.stop();
      else g.unlockChristmasAudio();
      this._syncButtons();
    };
    this._onKey = e => {
      if (!this.active || e.repeat || g.state === 'loading') return;
      if (this.cardEl) {
        if (e.code === 'Escape') this._closeCard();
        return;
      }
      if (e.code === 'KeyB') this._hop();
      else if (e.code === 'KeyE') this.atWhitby ? this.talkToFatherChristmas() : this.showTicket();
      else if (e.code === 'KeyM') openMerrills(this);
      else if (e.code === 'KeyD') openDraughts(this);
      else return;
      e.preventDefault();
    };
    // Put the touch target above the walking and camera touch zones.
    this.giftTarget = document.createElement('button');
    this.giftTarget.className = 'express-present';
    this.giftTarget.setAttribute('aria-label','Unwrap your gift');
    this.giftTarget.hidden = true;
    this.giftTarget.onclick = () => this.talkToFatherChristmas();
    wrap.prepend(this.giftTarget);
    this.giftScreen = new THREE.Vector3();
    window.addEventListener('keydown', this._onKey);
    document.body.appendChild(wrap);
  }

  get atWhitby() {
    return this.trainMode === 'dwell' && this.stations[this.stationIdx]?.name === 'Whitby';
  }

  get hereParcel() {
    return this.parcels.find(pr => pr.stIdx === this.stationIdx && !this.found.has(pr.id));
  }

  _hop() {
    if (this.trainMode !== 'dwell' || this.game.state === 'loading') return;
    if (this.game.state === 'riding') this.game.dismountTrain();
    else if (this.atWhitby) this.talkToFatherChristmas();
    else if (this.hereParcel) this._skip();
    else this.game.boardNearestTrain();
    this._syncButtons();
  }

  _skip() {
    if (!this.hereParcel || this.trainMode !== 'dwell') return;
    const next = this.stations[this.routeStops[this.routeCursor + 1]].name;
    this._card('Leave this parcel?', 'The stationmaster can forward it for you. You’ll still get a Christmas postcard in Whitby.',
      'Stay here', 'Depart for ' + next, () => {
        this.departuresConfirmed.add(this.stationIdx);
        if (this.game.state !== 'riding') this.game.boardNearestTrain();
      });
  }

  openActivityChooser() {
    if (this.cardEl || typeof document === 'undefined') return;
    const el = document.createElement('dialog');
    el.className = 'express-dialog activity-chooser';
    el.setAttribute('aria-label', 'Choose your train journey activity');
    const hasMerrills = this.match?.state.winner === null;
    const hasDraughts = this.draughtsMatch && this.draughtsMatch.state.pliesSinceAction >= 0 && this.draughtsMatch.last;
    el.innerHTML = `
      <small>N.E.R. No. 1275 · Carriage Accompaniment</small>
      <h2>How shall we pass the miles?</h2>
      <p>Choose your accompaniment for the snowy ride across the Yorkshire Moors — you can switch anytime.</p>
      <div class="activity-grid">
        <button data-act="tour">
          <b>🖼️ Guided Victorian Scenery &amp; Stories</b>
          <span>20 illustrated classic Victorian Christmas facts &amp; tales with automatic scenic camera views.</span>
        </button>
        <button data-act="merrills">
          <b>♟️ ${hasMerrills ? 'Resume' : 'Play'} Nine Men’s Merrills</b>
          <span>Classic Yorkshire mill-board game across the table with Mrs Whitmore (Easy / Medium / Hard).</span>
        </button>
        <button data-act="draughts">
          <b>♛ ${hasDraughts ? 'Resume' : 'Play'} Victorian English Draughts</b>
          <span>Traditional 1900 parlour checkers across the table with Mr Aldridge (Easy / Medium / Hard).</span>
        </button>
        <button data-act="scenery">
          <b>❄️ Just Watch the Snowy Moors</b>
          <span>Clear carriage view — switch between Carriage, Footplate &amp; Sky views freely.</span>
        </button>
      </div>`;
    const pick = act => {
      this._closeCard();
      this.activityChosen = act;
      if (act === 'tour') {
        this.syncTour.setEnabled(true);
      } else if (act === 'merrills') {
        this.syncTour.setEnabled(false);
        openMerrills(this);
      } else if (act === 'draughts') {
        this.syncTour.setEnabled(false);
        openDraughts(this);
      } else {
        this.syncTour.setEnabled(false);
      }
      this._syncButtons();
    };
    el.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => pick(b.dataset.act); });
    el.oncancel = e => { e.preventDefault(); pick('scenery'); };
    document.body.appendChild(el);
    el.showModal();
    this.cardEl = el;
    this.game.unlockPointer?.();
  }

  _syncButtons() {
    if (!this.hopBtn) return;
    const g = this.game;
    const touch = g.touch?.active;
    const riding = g.state === 'riding';
    const moving = this.trainMode === 'run';
    const stName = this.stations[this.stationIdx]?.name;
    const nextName = this.stations[this.targetStationIdx]?.name;
    const label = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    const hereP = this.hereParcel;
    label(this.playBtn, (this.match?.state.winner === null ? '♟️ Resume Merrills' : '♟️ Merrills') + (touch ? '' : ' [M]'));
    label(this.draughtsBtn, (this.draughtsMatch?.last ? '♛ Resume Draughts' : '♛ Draughts') + (touch ? '' : ' [D]'));
    this.draughtsBtn.hidden = !riding && !this.draughtsMatch?.last;
    const p = g.player.pos;
    const sp = !riding && g.world.gen.geo.samplePos(this.trainS);
    const far = sp && Math.hypot(p.x - sp.x, p.z - sp.z) > 18;
    const action = riding ? 'Step off' : this.atWhitby ? (this.completed ? 'Postcard' : 'Open gift')
      : hereP ? 'Leave without parcel' : far ? 'Return to train' : 'Board train';
    this.hopBtn.hidden = moving;
    label(this.hopBtn, action + (touch ? '' : !riding && this.atWhitby ? ' [E]' : ' [B]'));
    this.ticketBtn.hidden = riding || this.atWhitby || this.routeCursor !== 0;
    label(this.ticketBtn, 'Your ticket' + (touch ? '' : ' [E]'));
    this.departBtn.hidden = !riding || moving || !hereP;
    if (!this.departBtn.hidden) label(this.departBtn, 'Depart for ' + this.stations[this.routeStops[this.routeCursor + 1]].name);
    const secs = Math.ceil(this.legDuration - this.legElapsed);
    const statusLoc = moving ? (secs <= 4 ? 'Arriving at ' + nextName
      : '→ ' + nextName + ' · ' + secs + 's') : stName;
    const music = g.audio.muted || this.carolsMuted || !g.audio.ctx || g.audio.ctx.state === 'suspended' ? 'Off'
      : g.carolBox?.inst ? 'On' : 'Loading…';
    label(this.musicBtn, '♫ ' + music);
    this.musicBtn.setAttribute('aria-pressed', String(music !== 'Off'));
    // Live compass + distance guide when on foot at a station with an uncollected parcel!
    let parcelGuide = '';
    if (!riding && hereP) {
      const dx = hereP.pos.x - p.x, dz = hereP.pos.z - p.z;
      const dist = Math.round(Math.hypot(dx, dz));
      const worldAng = Math.atan2(dx, dz);
      // Player looks along (-sin(yaw), -cos(yaw)); compute relative bearing for arrow
      const lookAng = Math.atan2(-Math.sin(this.game.player.yaw || 0), -Math.cos(this.game.player.yaw || 0));
      let rel = worldAng - lookAng;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      const arrows = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'];
      const arrow = arrows[((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8];
      parcelGuide = ` · ${arrow} Parcel ${dist}m`;
    }
    label(this.questPill, '🎁 ' + this.found.size + '/3 · ' + statusLoc + parcelGuide);
    this.camDock.hidden = !riding;
    this.autoBtn.setAttribute('aria-pressed', String(this.autoViews));
    const compact = touch || window.innerWidth < 700;
    const views = compact ? ['Carriage', 'Engine', 'Sky'] : ['1 · Cosy Carriage', '2 · Engine Footplate', '3 · Moorland Sky View'];
    this.camBtns.forEach((btn, i) => {
      label(btn, views[i]);
      btn.setAttribute('aria-pressed', String(btn.dataset.view === g.rideView));
    });
    const touring = this.syncTour();
    const cameraHint = this.autoViews && moving ? 'Auto camera · Choose a view to keep it' :
      g.rideView === 'overhead' ? 'Sky view follows the train' :
      touch ? 'Swipe to look around' : 'Drag to look around · Choose a view or press 1, 2, 3';
    label(this.camDock.querySelector('small'), cameraHint);
    let hint = '';
    if (riding && moving && !touring && this.legElapsed < 14 && !this.cardEl) {
      hint = 'Choose 📖 Stories, ♟️ Merrills, or ♛ Draughts in the top bar — or soak up the snowy moors!';
    }
    if (riding && !moving) hint = this.atWhitby ? 'Step off for your postcard' : 'Step off to find the parcel. The train will wait.';
    if (!riding && !this.completed) {
      if (this.routeCursor === 0) hint = touch
        ? '🎁 Quest: Board the train · Step off at each village to explore & find 3 lost presents · Santa awaits at Whitby with a special gift!'
        : '🎁 Quest: Board [B] · Step off at each stop to explore & collect 3 presents · Santa awaits at Whitby with a special gift!';
      else if (this.atWhitby) hint = 'Father Christmas has a gift for you! '+(touch ? 'Tap the present.' : 'Press E to open it.');
      else if (hereP) hint = 'Look for the golden light. The train will wait.';
      else hint = 'Parcel collected! Board for ' + this.stations[this.routeStops[this.routeCursor + 1]].name;
    }
    label(this.help, hint);
    this.help.hidden = !hint;
  }

  showSettings() {
    if (this.cardEl) return;
    const game = this.game;
    this._card('Journey settings', 'Leaving for the title screen ends this journey.',
      'Back to journey', 'End journey & exit', () => location.assign('/'));
    const panel = document.createElement('div');
    const sound = document.createElement('button'), graphics = document.createElement('button');
    const sync = () => {
      sound.textContent = game.audio.muted ? 'Unmute all sounds' : 'Mute all sounds';
      graphics.textContent = game.ui.btnGfx.textContent;
    };
    sound.onclick = () => {
      game.audio.setMuted(!game.audio.muted);
      if (!game.audio.muted) game.unlockChristmasAudio();
      sync();
    };
    graphics.onclick = () => { game.ui.btnGfx.click(); sync(); };
    panel.append(sound, graphics);
    this.cardEl.querySelector('p').before(panel);
    sync();
  }

  _closeCard() {
    this.closeMatch?.();
    this.viewTime = 0;
    this.closeMatch = null;
    this.cardEl?.remove();
    this.cardEl = null;
    this._syncButtons();
  }

  _card(title, body, close, action, onAction, gold = false) {
    if (this.cardEl) return;
    const card = document.createElement('dialog');
    card.className = 'express-dialog' + (gold ? ' express-gold' : '');
    card.innerHTML = `<small>North Eastern Railway · 1900</small><h2>${title}</h2>
      <p>${body}</p><button class="express-close">${close}</button>
      <button class="express-action">${action}</button>`;
    card.querySelector('.express-close').onclick = () => this._closeCard();
    card.querySelector('.express-action').onclick = () => { this._closeCard(); onAction(); };
    card.oncancel = e => { e.preventDefault(); this._closeCard(); };
    document.body.appendChild(card);
    this.cardEl = card;
    this.game.clearKeys();
    document.exitPointerLock?.();
    card.showModal();
  }

  talkToFatherChristmas() {
    if (this.cardEl || this.game.state === 'loading') return;
    if (this.atWhitby && this.game.state === 'playing') {
      if (!this.completed && !this.carolsMuted) this.game.audio?.chime?.(1046,.18);
      this.completed = true;
      const gold = this.found.size === this.parcels.length;
      const message = gold ? '<b>★ All three parcels delivered! ★</b><br>Every present is here in time for Christmas morning.'
        : 'The stationmaster sent the remaining mail ahead. Every parcel reached Whitby in time for Christmas!';
      this._card('Happy Christmas from Moorstead', message +
        '<br><em>Love from James (45) and Henry (9)</em>' +
        '<a href="/" target="_blank" rel="noopener">Come back and play the full game for free in your browser ↗</a>',
        'Explore Whitby', 'Ride again', () => {
          if (this.game._updateCheck?.pending) location.assign('/?christmas');
          else this.game.startChristmasExpress();
        }, gold);
      this.cardEl.querySelector('.express-close').focus();
      this.cardEl.classList.add('whitby-postcard');
      const url = postcardUrl(gold);
      const share = document.createElement('div');
      share.className = 'postcard-share';
      share.innerHTML = `<a href="${postcardPath(gold)}.png" download="Moorstead-Whitby${gold ? '-Gold' : ''}.png">Download PNG</a>
        <a href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}" target="_blank" rel="noopener noreferrer">Share on LinkedIn ↗</a>
        <button type="button">Copy link</button>
        <input hidden readonly aria-label="Postcard link" value="${url}">`;
      const copy = share.querySelector('button');
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = 'Link copied';
        } catch {
          const field = share.querySelector('input');
          field.hidden = false;
          field.select();
        }
      };
      const preview = document.createElement('figure');
      preview.innerHTML = `<img src="${postcardPath(gold)}.png" alt="Whitby Christmas postcard">
        <figcaption>On a phone, press and hold the postcard to save it.</figcaption>`;
      if (navigator.share) {
        const native = document.createElement('button');
        native.textContent = 'Share…';
        native.onclick = async () => {
          try { await navigator.share({ title: 'Happy Christmas from Moorstead', url }); }
          catch (e) {
            if (e.name !== 'AbortError') native.textContent = 'Sharing unavailable · use Copy link';
          }
        };
        share.append(native);
      }
      this.cardEl.querySelector('.express-close').before(preview, share);
      this.cardEl.querySelector('small').textContent = 'Whitby · Christmas Eve 1900';
      return;
    }
  }

  showTicket() {
    if (this.game.state !== 'playing' || this.routeCursor !== 0) return;
    this._card('The Christmas mail', 'Father Christmas is waiting in <b>Whitby</b>. Three parcels fell from the mail van. Follow the golden lights at <b>Levisham, Goathland and Grosmont</b> to bring them back and earn a gold postcard.<br><br>Explore the whole North York Moors in voxels. The train will wait. Watch for red eyes after dark. Barghests and Boggarts keep their distance.',
      'Explore Pickering', 'Board train', () => this._hop());
  }

  update(dt) {
    if (!this.active) return;
    this._t += dt;
    const g = this.game;
    const p = g.player?.pos;
    if (!p) return;

    if (g.train?.carriage?.group) dressLiveChristmasCarriage(g.train.carriage.group);
    if (this.autoViews && this.trainMode === 'run' && g.state === 'riding' && !this.cardEl) {
      if (this.viewTime >= 10 && this.legDuration-this.legElapsed > 4) {
        this.viewTime = 0;
        const tour = { seat:'overhead', overhead:'driver', driver:'seat' };
        g.setRideView(tour[g.rideView] || 'seat', true);
      }
    }
    this.updateMatch?.();
    this._syncButtons();

    for (const pr of this.parcels) {
      if (pr.mesh.userData.sign) pr.mesh.userData.sign.visible =
        g.state === 'playing' && pr === this.hereParcel && this.trainMode === 'dwell';
      if (this.found.has(pr.id)) continue;
      if (!pr._verifiedLoaded && Math.hypot(p.x-pr.exit.x,p.z-pr.exit.z)<36 &&
          g.world.isLoaded(pr.exit.x,pr.exit.z) && !(this._t < pr.retryAt)) {
        const open = findMail(g.world,pr.sp,pr.along);
        if (!open) { pr.retryAt = this._t + .5; continue; }
        pr.mesh.visible = true;
        const stillFacing = g.state === 'playing' && this.hereParcel === pr &&
          g.player.yaw === pr.exitYaw && Math.hypot(p.x-pr.exit.x-.5,p.z-pr.exit.z-.5)<.8;
        pr.pos.set(open.x + 0.5, open.y, open.z + 0.5);
        if (stillFacing) g.player.yaw = Math.atan2(p.x-pr.pos.x,p.z-pr.pos.z) + Math.sign(pr.along)*.22;
        pr.baseY = open.y;
        pr.mesh.position.copy(pr.pos);
        pr._verifiedLoaded = true;
      }
      pr.mesh.position.y = pr.baseY + Math.sin(this._t * 2.4 + pr.pos.x) * 0.14;
      pr.mesh.rotation.y += dt * 0.9;
      if (pr._verifiedLoaded && this.stationIdx === pr.stIdx && g.state === 'playing' && Math.hypot(p.x - pr.pos.x, p.z - pr.pos.z) < 3.2 && Math.abs(p.y - pr.pos.y) < 4.0) {
        this.found.add(pr.id);
        pr.mesh.visible = false;
        g.audio?.chime?.(784, 0.20);
        this._syncButtons();
      }
    }

    for (const fc of this.fathers) {
      fc.mesh.visible = this.grotto.root.visible = this.atWhitby && g.state === 'playing';
      if (!fc.mesh.visible) continue;
      this.grotto.update(this._t, this.completed);
      if (this.giftTarget) {
        const v = this.grotto.gift.getWorldPosition(this.giftScreen).project(g.camera);
        this.giftTarget.hidden = this.completed || Math.abs(v.z)>1 || Math.abs(v.x)>1 || Math.abs(v.y)>1;
        if (!this.giftTarget.hidden) {
          this.giftTarget.style.left = (1+v.x)*50+'%';
          this.giftTarget.style.top = (1-v.y)*50+'%';
        }
      }
      fc.mesh.rotation.y = Math.atan2(p.x - fc.pos.x, p.z - fc.pos.z);
      const { arm, lanternArm, lamp, light } = fc.mesh.userData.greeting;
      const wave = Math.max(0, Math.cos(this._t * .95));
      arm.rotation.x = -.27 - wave * 1.82;
      arm.rotation.z = -.28 - wave * (.36 + .25 * Math.sin(this._t * 6));
      lanternArm.rotation.x = -.41 + Math.sin(this._t * 1.6) * .055;
      lamp.rotation.x = .41 - Math.sin(this._t * 1.6 - .4) * .065;
      lamp.rotation.z = -.22;
      light.intensity = 1.46 + .06 * Math.sin(this._t * 5);
    }
    if (this.grotto?.root.visible) {
      this.finaleLights.forEach((source, i) => {
        const lamp = this.lamps[i];
        source.getWorldPosition(lamp.position);
        lamp.color.copy(source.color);
        lamp.intensity = source.intensity + (i === 0 ? .8 : 0);
        lamp.distance = source.distance;
        lamp.decay = source.decay;
      });
    } else if (this.lamps) {
      const parcel = this.trainMode === 'run'
        ? this.parcels.find(pr => pr.stIdx === this.targetStationIdx) : this.hereParcel;
      const lamp = this.lamps[1];
      if (this.routeCursor > 0) this.lamps[0].intensity = 0;
      lamp.intensity = parcel?._verifiedLoaded ? 2.6 : 0;
      if (parcel) { lamp.position.copy(parcel.mesh.position); lamp.position.y += 1.2; }
    }
  }

  dispose() {
    this.closeMatch?.();
    this.active = false;
    if (this.game?.world) this.game.world.christmasSafeMode = false;
    if (this._onKey) { window.removeEventListener('keydown', this._onKey); this._onKey = null; }
    if (this.root) disposeModel(this.root);
    if (this.hudEl) { this.hudEl.remove(); this.hudEl = null; }
    if (this.cardEl) { this.cardEl.remove(); this.cardEl = null; }
  }
}
