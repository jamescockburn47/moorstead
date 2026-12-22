// src/christmasExpress.js — Public "Moorstead Christmas Express" Solo Adventure (c.1900 Yorkshire Moors).
// Transient solo experience, with no multiplayer or village brain dependency.
//   • Start on snowy Pickering Platform beside Old Father Christmas & waiting N.E.R. No. 1275.
//   • The train NEVER leaves without you — board when ready, ride across the snowy Yorkshire moors,
//     and step off at Levisham, Goathland, and Grosmont to recover 3 Yuletide Mail Parcels while
//     N.E.R. No. 1275 waits patiently at every platform until you climb back aboard!
//   • Reserved empty seat in the decorated Victorian carriage (never sit inside another passenger).
//   • Cold, hunger, fatigue, damage & inventory clutter completely turned off.
import * as THREE from 'three';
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

  // Three seated Victorian passengers across the table (player's seat at +0.55, -0.85 stays 100% clear!)
  const seated = [
    { id: 'james',  role: 'farmer',    x:  0.60, z:  0.86, yaw: Math.PI - 0.2, legCol: 0x3b352c },
    { id: 'glinda', role: 'villager',  x: -0.60, z:  0.86, yaw: Math.PI + 0.2, legCol: 0x4e3c4c },
    { id: 'bess',   role: 'herbalist', x: -0.60, z:  3.00, yaw: Math.PI + 0.15, legCol: 0x2e4538 },
  ];
  for (const cs of seated) {
    const spec = outfitSpecFor(cs.role, cs.id);
    spec.scale = Math.min(0.84, Math.max(0.76, (spec.scale || 1) * 0.80));
    const model = makeVillager(lookFromSpec(spec));
    if (model.legs) for (const leg of model.legs) leg.visible = false;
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
    model.group.add(seatLegs);
    model.group.position.set(cs.x, 1.15, cs.z);
    model.group.rotation.y = cs.yaw;
    g.add(model.group);
  }
}

function makeFatherSign(subtitle) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 680; c.height = 148;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 680, 148);
  ctx.fillStyle = 'rgba(252, 246, 228, 0.97)';
  ctx.strokeStyle = '#1b5e32';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, 652, 120, 22);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#d4a63a';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 632, 100);
  ctx.fillStyle = '#164d29';
  ctx.font = 'bold 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('🎄 Old Father Christmas', 340, 66);
  ctx.fillStyle = '#8e1820';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(subtitle || 'Press [E] or Click to Talk', 340, 106);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(2.45, 0.53, 1);
  sp.position.set(0, 2.48, 0);
  sp.renderOrder = 30;
  return sp;
}

// Authentic, jolly Victorian English Old Father Christmas (Dickensian c.1900 holly-green fur-trimmed robe,
// lush holly-and-ivy crown wreath with crimson berries, friendly rosy smiling face & neatly tailored snowy beard,
// glowing brass storm lantern, festive holly-trimmed walking staff & overflowing toy sack!).
function buildFatherChristmas(subtitle) {
  const spec = outfitSpecFor('villager', 'father-christmas-green');
  spec.scale = 1.06;
  spec.width = 1.12;
  spec.skin = 0xf4c4a4;
  spec.hair = 0xfafaf6;
  spec.jumper = 0x185c30; // rich Victorian holly-green velvet robe
  spec.skirt = 0x134a26;  // deep evergreen lower robe
  spec.hat = null;
  spec.cap = null;
  spec.shawl = null;
  const model = makeVillager(lookFromSpec(spec));
  const g = model.group;

  const matGreen  = new THREE.MeshLambertMaterial({ color: 0x185c30 });
  const matTrim   = new THREE.MeshLambertMaterial({ color: 0xf8f5ee }); // fluffy snowy white fur trim
  const matBelt   = new THREE.MeshLambertMaterial({ color: 0x261a12 });
  const matBrass  = new THREE.MeshPhongMaterial({ color: 0xe8bc42, specular: 0xfff6cc, shininess: 95 });
  const matBeard  = new THREE.MeshLambertMaterial({ color: 0xfafaf6 });
  const matCheek  = new THREE.MeshLambertMaterial({ color: 0xe68484 });
  const matHolly  = new THREE.MeshLambertMaterial({ color: 0x1e6b38 });
  const matBerry  = new THREE.MeshPhongMaterial({ color: 0xd02028, specular: 0xffc0c0, shininess: 90 });
  const matFlame  = new THREE.MeshBasicMaterial({ color: 0xffe694 });
  const matWood   = new THREE.MeshLambertMaterial({ color: 0x5c3a1e });
  const matSack   = new THREE.MeshLambertMaterial({ color: 0x825c38 });
  const matGift1  = new THREE.MeshLambertMaterial({ color: 0xb02028 });
  const matGift2  = new THREE.MeshLambertMaterial({ color: 0xdca832 });

  // Flowing holly-green mantle shoulders + lavish snowy fur collar, cuffs, vertical trim & floor hem
  const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.42, 0.34, 10), matGreen);
  mantle.position.set(0, 1.14, 0); g.add(mantle);
  const furCollar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.065, 7, 14), matTrim);
  furCollar.rotation.x = Math.PI / 2; furCollar.position.set(0, 1.28, 0); g.add(furCollar);
  const furStrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.96, 0.05), matTrim);
  furStrip.position.set(0, 0.72, 0.21); g.add(furStrip);
  const furHem = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.11, 10), matTrim);
  furHem.position.set(0, 0.18, 0); g.add(furHem);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.09, 0.40), matBelt);
  belt.position.set(0, 0.86, 0); g.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.06), matBrass);
  buckle.position.set(0, 0.86, 0.21); g.add(buckle);

  // Jolly rosy cheeks & softly sculpted snowy beard/moustache sitting cleanly BELOW his eyes & nose!
  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.036, 7, 5), matCheek);
    cheek.position.set(sx * 0.105, 1.46, 0.18); g.add(cheek);
    const stache = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 5), matBeard);
    stache.scale.set(1.3, 0.6, 0.7);
    stache.position.set(sx * 0.055, 1.41, 0.195); g.add(stache);
  }
  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.165, 9, 7), matBeard);
  beard.scale.set(1.0, 1.35, 0.78); beard.position.set(0, 1.26, 0.13); g.add(beard);

  // Traditional Victorian holly-and-ivy crown wreath with gleaming crimson berries atop his white hair!
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const lf = new THREE.Mesh(new THREE.SphereGeometry(0.058, 6, 4), matHolly);
    lf.scale.set(1.2, 0.7, 1.0);
    lf.position.set(Math.cos(a) * 0.215, 1.66, Math.sin(a) * 0.215); g.add(lf);
    if (k % 2 === 0) {
      const br = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 4), matBerry);
      br.position.set(Math.cos(a) * 0.24, 1.68, Math.sin(a) * 0.24); g.add(br);
    }
  }
  // Fur-trimmed holly-green hood resting neatly at the back of his crown
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.36, 10), matGreen);
  hood.position.set(0, 1.78, -0.08); hood.rotation.x = -0.45; g.add(hood);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), matTrim);
  pom.position.set(0, 1.92, -0.22); g.add(pom);

  // Glowing Victorian brass storm lantern held warmly in his right hand
  if (model.arms && model.arms[1]) model.arms[1].rotation.x = -0.7;
  const lan = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.22, 6), matFlame);
  lan.position.set(0.38, 0.98, 0.34); g.add(lan);
  const lanCap = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.08, 6), matBrass);
  lanCap.position.set(0.38, 1.13, 0.34); g.add(lanCap);
  const light = new THREE.PointLight(0xffc868, 2.8, 15, 1.35);
  light.position.set(0.38, 1.10, 0.40); g.add(light);

  // Festive holly-trimmed walking staff + overflowing burlap sack of wrapped Victorian toys!
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 1.75, 7), matWood);
  staff.position.set(-0.42, 0.88, 0.16); g.add(staff);
  const staffBell = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.09, 6), matBrass);
  staffBell.position.set(-0.42, 1.72, 0.22); g.add(staffBell);

  const sack = new THREE.Mesh(new THREE.SphereGeometry(0.30, 9, 7), matSack);
  sack.scale.set(1.0, 1.15, 0.9); sack.position.set(-0.62, 0.30, -0.05); g.add(sack);
  const g1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), matGift1);
  g1.position.set(-0.56, 0.62, -0.02); g1.rotation.y = 0.4; g.add(g1);
  const g2 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), matGift2);
  g2.position.set(-0.70, 0.58, -0.10); g2.rotation.y = -0.3; g.add(g2);

  const sign = makeFatherSign(subtitle);
  if (sign) g.add(sign);

  g.userData.fatherModel = model;
  return g;
}

function makeParcelSign(label) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 560; c.height = 116;
  const ctx = c.getContext('2d');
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
  const glow = new THREE.PointLight(0xffd268, 2.6, 16, 1.3);
  glow.position.y = 1.2; g.add(glow);
  const sign = makeParcelSign(label);
  if (sign) g.add(sign);
  return g;
}

export class ChristmasExpressController {
  constructor(game, session) {
    this.game = game;
    this.session = session;
    this.active = true;
    this.found = new Set();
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
    this.legCruiseV = 16.0;
    this.legTotalDist = 490;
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

    // 1. Place Old Father Christmas cleanly beside Pickering Platform — guaranteed clear of trees, buildings & rails!
    const pick = stList[this.stationIdx];
    if (pick) {
      const p0 = geo.samplePos(this.trainS);
      const wantX = p0.x - p0.tz * 5.5, wantZ = p0.z + p0.tx * 5.5;
      const fcSpot = this._findOpenSpot(wantX, wantZ, placedPts, 7.0, 4.0);
      const fc0 = buildFatherChristmas('The train will wait!');
      fc0.position.set(fcSpot.x + 0.5, fcSpot.y, fcSpot.z + 0.5);
      this.root.add(fc0);
      const fcVec = new THREE.Vector3(fcSpot.x + 0.5, fcSpot.y, fcSpot.z + 0.5);
      this.fathers.push({ mesh: fc0, pos: fcVec, where: 'Pickering' });
      placedPts.push({ x: fcVec.x, z: fcVec.z });

      const spSpot = this._findOpenSpot(fcSpot.x - p0.tx * 5.0, fcSpot.z - p0.tz * 5.0, placedPts, 3.8, 3.5);
      this.startSpawn = {
        x: spSpot.x + 0.5, y: spSpot.y + 0.2, z: spSpot.z + 0.5,
        yaw: Math.atan2(spSpot.x - fcSpot.x, spSpot.z - fcSpot.z),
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
      const pSpot = this._findOpenSpot(sp.x - sp.tz * 7.5 + sp.tx * 3, sp.z + sp.tx * 7.5 + sp.tz * 3, placedPts, 7.0, 4.2);
      const mesh = buildMailParcel(ps.col, ps.rib, ps.label);
      mesh.position.set(pSpot.x + 0.5, pSpot.y, pSpot.z + 0.5);
      this.root.add(mesh);
      const pVec = new THREE.Vector3(pSpot.x + 0.5, pSpot.y, pSpot.z + 0.5);
      this.parcels.push({ ...ps, stIdx, stName: ps.name, pos: pVec, mesh, baseY: pSpot.y, _verifiedLoaded: false });
      placedPts.push({ x: pVec.x, z: pVec.z });
    }

    // 3. Place Old Father Christmas awaiting your grand arrival cleanly beside snowy WHITBY Platform!
    const whitbyIdx = stList.findIndex(s => s.name === 'Whitby');
    if (whitbyIdx >= 0 && whitbyIdx < this.stationS.length) {
      const ws = geo.samplePos(this.stationS[whitbyIdx]);
      const wSpot = this._findOpenSpot(ws.x - ws.tz * 6.0, ws.z + ws.tx * 6.0, placedPts, 7.0, 4.0);
      const fcW = buildFatherChristmas('Welcome to Whitby!');
      fcW.position.set(wSpot.x + 0.5, wSpot.y, wSpot.z + 0.5);
      this.root.add(fcW);
      this.fathers.push({ mesh: fcW, pos: new THREE.Vector3(wSpot.x + 0.5, wSpot.y, wSpot.z + 0.5), where: 'Whitby' });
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
        this.legTotalDist = Math.max(40, destS - this.trainS);
        // Relaxed, atmospheric Victorian steam pace (~15–17 blocks/s) so passengers can soak up the snowy moors!
        this.legCruiseV = 16.0;
        this.trainMode = 'run';

        if (this.routeCursor === 1) g.audio?.whistle?.(0.32);
        else g.audio?.chime?.(587, 0.14);
      }
    }

    if (this.trainMode === 'run') {
      const len = geo.railPath().length;
      const destS = Math.min(len - 12.2, this.stationS[this.targetStationIdx]);
      const rem = destS - this.trainS;
      if (rem <= 0.35) {
        this.trainS = destS;
        this.trainV = 0;
        this.stationIdx = this.targetStationIdx;
        this.trainMode = 'dwell';
      } else {
        const cruise = this.legCruiseV || 16.0;
        const brakeV = Math.sqrt(rem * 5.2);
        const wantV = Math.min(cruise, Math.max(2.6, brakeV));
        this.trainV += (wantV - this.trainV) * Math.min(1, stepDt * 1.8);
        this.trainS = Math.min(destS, this.trainS + this.trainV * stepDt);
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
        <button class="express-talk">Father Christmas</button>
        <button class="express-skip"></button>
        <button class="express-music" aria-label="Toggle carols"></button>
      </div>
      <div class="express-help"></div>
      <div id="xmas-camera-dock" hidden>
        <small></small>
        <div><button data-view="seat"></button><button data-view="driver"></button><button data-view="overhead"></button></div>
      </div>`;
    const find = sel => wrap.querySelector(sel);
    this.hudEl = wrap;
    this.questPill = find('.express-progress');
    this.hopBtn = find('.express-hop');
    this.departBtn = find('.express-skip');
    this.talkFatherBtn = find('.express-talk');
    this.musicBtn = find('.express-music');
    this.help = find('.express-help');
    this.camDock = find('#xmas-camera-dock');
    this.camBtns = [...wrap.querySelectorAll('[data-view]')];
    this.camBtns.forEach(btn => btn.onclick = () => {
      g.setRideView(btn.dataset.view);
      this._syncButtons();
    });
    this.hopBtn.onclick = () => this._hop();
    this.departBtn.onclick = () => this._skip();
    this.talkFatherBtn.onclick = () => this.talkToFatherChristmas();
    this.musicBtn.onclick = () => {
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
      else if (e.code === 'KeyE') this.talkToFatherChristmas();
      else return;
      e.preventDefault();
    };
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
    const p = g.player.pos;
    const sp = !riding && g.world.gen.geo.samplePos(this.trainS);
    const far = sp && Math.hypot(p.x - sp.x, p.z - sp.z) > 18;
    const action = riding ? 'Step off' : this.atWhitby ? 'Meet Father Christmas'
      : far ? 'Return to train' : 'Board train';
    this.hopBtn.hidden = moving;
    label(this.hopBtn, action + (touch ? '' : ' [B]'));
    this.talkFatherBtn.hidden = riding || this.atWhitby || this.routeCursor !== 0;
    label(this.talkFatherBtn, 'Father Christmas' + (touch ? '' : ' [E]'));
    this.departBtn.hidden = !riding || moving || !hereP;
    if (!this.departBtn.hidden) label(this.departBtn, 'Depart for ' + this.stations[this.routeStops[this.routeCursor + 1]].name);
    const secs = Math.max(1, Math.ceil((this.stationS[this.targetStationIdx] - this.trainS) / this.legCruiseV));
    const statusLoc = moving ? '→ ' + nextName + ' · ~' + secs + 's' : stName;
    const music = this.carolsMuted || !g.audio.ctx || g.audio.ctx.state === 'suspended' ? 'Off'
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
    const compact = touch || window.innerWidth < 700;
    const views = compact ? ['Carriage', 'Engine', 'Sky'] : ['1 · Cosy Carriage', '2 · Engine Footplate', '3 · Moorland Sky View'];
    this.camBtns.forEach((btn, i) => {
      label(btn, views[i]);
      btn.setAttribute('aria-pressed', String(btn.dataset.view === g.rideView));
    });
    const cameraHint = g.rideView === 'overhead' ? 'Sky view follows the train' :
      touch ? 'Swipe to look around' : 'Drag to look around · Choose a view or press 1, 2, 3';
    label(this.camDock.querySelector('small'), cameraHint);
    let hint = '';
    if (riding && !moving) hint = this.atWhitby ? 'Step off for your postcard' : 'Step off to find the parcel. The train will wait.';
    if (!riding && !this.completed) {
      if (this.routeCursor === 0) hint = touch ? 'Left stick to walk · Swipe on the right to look' :
        'WASD to walk · Click to look around · Esc frees the cursor';
      else if (this.atWhitby) hint = 'Meet Father Christmas for your postcard';
      else if (hereP) hint = 'Walk to the golden beacon. The train will wait.';
      else hint = 'Parcel collected! Board for ' + this.stations[this.routeStops[this.routeCursor + 1]].name;
    }
    label(this.help, hint);
    this.help.hidden = !hint;
  }

  _closeCard() {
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
      this.completed = true;
      const gold = this.found.size === this.parcels.length;
      const message = gold ? '<b>★ All three parcels delivered! ★</b><br>Every present is here in time for Christmas morning.'
        : 'The stationmaster sent the remaining mail ahead. Every parcel reached Whitby in time for Christmas!';
      this._card('Happy Christmas from Moorstead', message +
        '<br><br>Thank you for riding No. 1275 across the snowy Yorkshire Moors.<br><br><em>Love from James (45) and Henry (9)</em>',
        'Explore Whitby', 'Ride again', () => this.game.startChristmasExpress(), gold);
      return;
    }
    if (this.game.state !== 'playing' || this.routeCursor !== 0) return;
    this._card('Old Father Christmas', '“Three parcels slipped onto the snow at Levisham, Goathland and Grosmont. Look for a golden beacon at each stop. I’ll meet you in Whitby!”',
      'Explore platform', 'Board train', () => this._hop());
  }

  update(dt) {
    if (!this.active) return;
    this._t += dt;
    const g = this.game;
    const p = g.player?.pos;
    if (!p) return;

    if (g.train?.carriage?.group) dressLiveChristmasCarriage(g.train.carriage.group);
    this._syncButtons();

    for (const pr of this.parcels) {
      if (this.found.has(pr.id)) continue;
      // Once this parcel's station chunks actually stream in, re-verify it isn't buried inside
      // a generated tree, station shed, or roof — and snap it cleanly onto open snow beside the platform!
      if (!pr._verifiedLoaded && Math.hypot(p.x - pr.pos.x, p.z - pr.pos.z) < 42 && g.world?.gen?.geo) {
        const cx = Math.floor(pr.pos.x), cz = Math.floor(pr.pos.z);
        if (!g.world.isLoaded(cx, cz) || this._t < (pr.retryAt || 0)) continue;
        // A walkable platform may have grass and be inside the town building buffer.
        // Keep a clear original spot. Only apply the wider search to a blocked parcel.
        const world = g.world;
        const ground = world.gen.height(cx, cz);
        let clear = isSolid(world.getBlock(cx, ground, cz));
        for (let dy = 1; dy <= 5 && clear; dy++) {
          const block = world.getBlock(cx, ground + dy, cz);
          clear = !isSolid(block) && !isLiquid(block);
        }
        const open = clear ? { x: cx, y: ground + 1, z: cz }
          : this._findOpenSpot(cx, cz, [], 6.5, 4.0, true);
        if (!open) { pr.retryAt = this._t + 0.5; continue; }
        pr.pos.set(open.x + 0.5, open.y, open.z + 0.5);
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
      // If a village's Christmas tree streamed in after launch and landed near Father Christmas,
      // gracefully relocate him to a clean open spot >= 7 blocks from the tree & buildings!
      if (!fc._checkedFir && g.world?.gen?.geo?.villages) {
        for (const vv of g.world.gen.geo.villages) {
          if (vv._christmasFir && Math.hypot(fc.pos.x - vv._christmasFir.x, fc.pos.z - vv._christmasFir.z) < 6.5) {
            const sp = this._findOpenSpot(fc.pos.x, fc.pos.z, [vv._christmasFir], 7.5, 4.0);
            fc.pos.set(sp.x + 0.5, sp.y, sp.z + 0.5);
            fc.mesh.position.copy(fc.pos);
            fc._checkedFir = true;
            break;
          }
        }
      }
      fc.mesh.rotation.y = Math.atan2(p.x - fc.pos.x, p.z - fc.pos.z);
      const fm = fc.mesh.userData.fatherModel;
      if (fm && fm.arms && fm.arms[0]) fm.arms[0].rotation.x = -0.55 - Math.sin(this._t * 3.0) * 0.22;
      if (!this.completed && this.atWhitby && fc.where === 'Whitby' &&
          g.state === 'playing' && Math.hypot(p.x - fc.pos.x, p.z - fc.pos.z) < 4.2) {
        this.talkToFatherChristmas();
      }
    }
  }

  dispose() {
    this.active = false;
    if (this.game?.world) this.game.world.christmasSafeMode = false;
    if (this._onKey) { window.removeEventListener('keydown', this._onKey); this._onKey = null; }
    if (this.root && this.root.parent) this.root.parent.remove(this.root);
    if (this.hudEl) { this.hudEl.remove(); this.hudEl = null; }
    if (this.cardEl) { this.cardEl.remove(); this.cardEl = null; }
  }
}
