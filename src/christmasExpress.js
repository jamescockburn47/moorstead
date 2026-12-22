// src/christmasExpress.js — Public "Moorstead Christmas Express" Solo Adventure (c.1900 Yorkshire Moors).
// 100% client-side solo experience (scales to 100,000+ visitors with zero server/LLM load):
//   • Start on snowy Pickering Platform beside Old Father Christmas & waiting N.E.R. No. 1275.
//   • The train NEVER leaves without you — board when ready, ride across the snowy Yorkshire moors,
//     and step off at Levisham, Moorstead, and Goathland to recover 3 Yuletide Mail Parcels while
//     N.E.R. No. 1275 waits patiently at every platform until you climb back aboard!
//   • Reserved empty seat in the decorated Victorian carriage (never sit inside another passenger).
//   • Cold, hunger, fatigue, damage & inventory clutter completely turned off.
import * as THREE from 'three';
import { B } from './defs.js';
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
    this.steppedOffAt = new Set();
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
    this._arrivedNotice = -1;

    this._setupWorldProps();
    this._mountHud();
  }

  // Spiral search for a genuinely open, dry, well-spaced spot clear of ALL buildings,
  // railway tracks, Christmas trees, and other props so NOTHING ever clips!
  _findOpenSpot(targetX, targetZ, avoidPts = [], minAvoid = 6.5, minRail = 3.8) {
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
        const hy = gen.height(x + dx, z + dz);
        if (Math.abs(hy - sy) > 2) return false;
        for (let dy = 1; dy <= 5; dy++) {
          if (world.getBlock(x + dx, hy + dy, z + dz) !== B.AIR) return false;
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
    return { x: bx, z: bz, y: gen.height(bx, bz) + 1 };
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
      const fc0 = buildFatherChristmas('Press [E] to Talk · Train Waits!');
      fc0.position.set(fcSpot.x + 0.5, fcSpot.y, fcSpot.z + 0.5);
      this.root.add(fc0);
      const fcVec = new THREE.Vector3(fcSpot.x + 0.5, fcSpot.y, fcSpot.z + 0.5);
      this.fathers.push({ mesh: fc0, pos: fcVec, where: 'Pickering' });
      placedPts.push({ x: fcVec.x, z: fcVec.z });

      const spSpot = this._findOpenSpot(fcSpot.x - p0.tx * 5.0, fcSpot.z - p0.tz * 5.0, placedPts, 3.8, 3.5);
      this.startSpawn = {
        x: spSpot.x + 0.5, y: spSpot.y + 0.2, z: spSpot.z + 0.5,
        yaw: Math.atan2(fcSpot.x - spSpot.x, fcSpot.z - spSpot.z),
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
      const fcW = buildFatherChristmas('Whitby Finale · Press [E]');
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
    const stepDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    const riding = g.state === 'riding';

    // If waiting at a station and player is aboard, advance to the next stop on our Pickering -> Whitby route!
    // If the player already stepped off at this station and climbed back aboard, ALWAYS depart (never trap them!).
    if (this.trainMode === 'dwell' && riding) {
      const hereParcel = this.parcels.find(p => p.stIdx === this.stationIdx);
      const needsStopHere = hereParcel && !this.found.has(hereParcel.id) && !this.steppedOffAt.has(this.stationIdx);
      if (!needsStopHere && this.routeCursor < this.routeStops.length - 1) {
        this.routeCursor++;
        this.targetStationIdx = this.routeStops[this.routeCursor];
        const len = geo.railPath().length;
        const destS = Math.min(len - 12.2, this.stationS[this.targetStationIdx]);
        this.legTotalDist = Math.max(40, destS - this.trainS);
        // Relaxed, atmospheric Victorian steam pace (~15–17 blocks/s) so passengers can soak up the snowy moors!
        this.legCruiseV = 16.0;
        this.trainMode = 'run';
        this._arrivedNotice = -1;
        const destName = this.stations[this.targetStationIdx]?.name || 'the next stop';
        g.ui?.toast(`🚂 <b>All aboard for ${destName}!</b> Press <b>[1] Carriage · [2] Footplate · [3] Sky View</b> to soak up the snowy moors!`, 7000);
        g.audio?.chime?.(587, 0.14);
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
        const stName = this.stations[this.stationIdx]?.name || 'the station';
        const pr = this.parcels.find(p => p.stIdx === this.stationIdx && !this.found.has(p.id));
        if (this._arrivedNotice !== this.stationIdx) {
          this._arrivedNotice = this.stationIdx;
          if (pr) {
            g.ui?.toast(`🚉 <b>Arrived at ${stName}!</b> Press <b>[B]</b> or click <b>Step Off</b> to find the glowing golden parcel — <b>the train will wait for you!</b>`, 9000);
          } else if (stName === 'Whitby') {
            g.ui?.toast(`⚓ <b>Welcome to snowy Whitby by the sea!</b> Press <b>[B]</b> to step off and meet <b>Old Father Christmas</b> on the platform!`, 10000);
          } else {
            g.ui?.toast(`🚉 <b>Arrived at ${stName}!</b> The Christmas Express rests at the platform.`, 6000);
          }
        }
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

  // Called when player clicks "Depart to Next Stop" even if they want to keep riding past a stop
  departNow() {
    if (this.trainMode === 'run') return;
    if (this.game.state !== 'riding') this.game.boardNearestTrain?.();
    if (this.routeCursor < this.routeStops.length - 1) {
      this.routeCursor++;
      this.targetStationIdx = this.routeStops[this.routeCursor];
      this.trainMode = 'run';
      const destName = this.stations[this.targetStationIdx]?.name || 'the next stop';
      this.game.ui?.toast(`🚂 Departing for <b>${destName}</b>!`, 5000);
    }
  }

  _mountHud() {
    if (typeof document === 'undefined') return;
    const wrap = document.createElement('div');
    wrap.id = 'xmas-express-hud';
    wrap.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:260;font-family:Georgia,serif;';

    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:7px;align-items:center;background:rgba(16,22,36,0.92);border:2px solid rgba(230,189,90,0.78);border-radius:12px;padding:8px 12px;pointer-events:auto;backdrop-filter:blur(6px);color:#f7ecd2;font-size:13px;box-shadow:0 6px 24px rgba(0,0,0,0.45);max-width:96vw;';
    const mkBtn = (html, fn, primary = false) => {
      const b = document.createElement('button');
      b.innerHTML = html;
      b.style.cssText = primary
        ? 'background:linear-gradient(180deg,#b8222a,#85141a);color:#fff8e6;border:2px solid #f0c860;border-radius:8px;padding:7px 14px;cursor:pointer;font:700 13px Georgia,serif;box-shadow:0 0 14px rgba(240,200,96,0.4);'
        : 'background:rgba(142,26,34,0.85);color:#fff7e2;border:1px solid rgba(226,186,86,0.6);border-radius:6px;padding:6px 10px;cursor:pointer;font:600 12px Georgia,serif;';
      b.addEventListener('click', fn);
      return b;
    };

    const g = this.game;
    this.hopBtn = mkBtn('🚂 Board Christmas Train (FREE!) [B]', () => {
      if (g.state === 'riding') {
        if (this.trainMode === 'dwell' && this.trainV <= 0.1) {
          this.steppedOffAt.add(this.stationIdx);
          g.dismountTrain?.();
        } else {
          const dest = this.stations[this.targetStationIdx]?.name || 'the next station';
          g.ui?.toast(`🚂 Hold tight! Wait until N.E.R. No. 1275 stops at <b>${dest}</b> before stepping off.`, 4000);
        }
      } else {
        g.boardNearestTrain?.();
      }
      this._syncButtons();
    }, true);
    bar.appendChild(this.hopBtn);

    this.departBtn = mkBtn('🚂 Continue to Next Stop', () => {
      this.steppedOffAt.add(this.stationIdx);
      if (g.state !== 'riding') g.boardNearestTrain?.();
      this._syncButtons();
    });
    this.departBtn.style.display = 'none';
    bar.appendChild(this.departBtn);

    this.talkFatherBtn = mkBtn('🎄 Talk to Father Christmas [E]', () => this.talkToFatherChristmas(), true);
    this.talkFatherBtn.style.background = 'linear-gradient(180deg,#1a6b36,#114a24)';
    bar.appendChild(this.talkFatherBtn);

    this.questPill = document.createElement('span');
    this.questPill.style.cssText = 'padding:5px 10px;background:rgba(24,78,42,0.92);border:1px solid rgba(226,186,86,0.55);border-radius:6px;font-weight:700;cursor:pointer;';
    this.questPill.textContent = '🎁 Parcels: 0 / 3 · At Pickering';
    this.questPill.addEventListener('click', () => this.talkToFatherChristmas());
    bar.appendChild(this.questPill);

    const musicBtn = mkBtn('🎵 Carols: Soft', () => {
      this.carolsMuted = !this.carolsMuted;
      musicBtn.innerHTML = this.carolsMuted ? '🔇 Carols: Off' : '🎵 Carols: Soft';
      if (this.carolsMuted && g.carolBox) g.carolBox.stop();
    });
    bar.appendChild(musicBtn);

    // Prominent bottom-center Camera Switcher Dock — shown whenever aboard N.E.R. No. 1275!
    const camDock = document.createElement('div');
    camDock.id = 'xmas-camera-dock';
    camDock.style.cssText = 'position:absolute;bottom:20px;left:50%;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;background:rgba(14,20,34,0.92);border:2px solid rgba(240,200,96,0.88);border-radius:14px;padding:9px 14px 10px;pointer-events:auto;backdrop-filter:blur(6px);box-shadow:0 8px 28px rgba(0,0,0,0.55);max-width:96vw;';
    const camLbl = document.createElement('div');
    camLbl.style.cssText = 'font:700 11px Georgia,serif;letter-spacing:1.4px;text-transform:uppercase;color:#f5d57a;';
    camLbl.textContent = '🎥 Switch Camera View — Press 1, 2, or 3 (Mouse to Look Around)';
    camDock.appendChild(camLbl);
    const camRow = document.createElement('div');
    camRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:center;';
    this.camBtns = {};
    for (const [viewKey, label] of [
      ['seat',     '1 · 🪑 Cosy Carriage'],
      ['driver',   '2 · 🚂 Engine Footplate'],
      ['overhead', '3 · 🦅 Moorland Sky View'],
    ]) {
      const cb = document.createElement('button');
      cb.textContent = label;
      cb.style.cssText = 'background:rgba(28,38,58,0.9);color:#f7ecd2;border:2px solid rgba(226,186,86,0.55);border-radius:9px;padding:8px 15px;cursor:pointer;font:700 13px Georgia,serif;transition:all 0.15s ease;';
      cb.addEventListener('click', () => {
        if (g.state !== 'riding') g.boardNearestTrain?.();
        g.setRideView?.(viewKey);
        this._syncButtons();
      });
      camRow.appendChild(cb);
      this.camBtns[viewKey] = cb;
    }
    camDock.appendChild(camRow);
    wrap.appendChild(camDock);
    this.camDock = camDock;

    this._onKey = (e) => {
      if (!this.active || e.repeat) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Escape' && this.cardEl) {
        e.preventDefault();
        this.cardEl.remove(); this.cardEl = null;
        if (g.state === 'paused') g.state = 'playing';
        g.ui?.show?.(null);
        if (!g.touch?.active) g.lockPointer?.();
        return;
      }
      if (e.code === 'KeyB') {
        e.preventDefault();
        if (g.state === 'riding') {
          if (this.trainMode === 'dwell' && this.trainV <= 0.1) this.steppedOffAt.add(this.stationIdx);
          g.dismountTrain?.();
        } else {
          g.boardNearestTrain?.();
        }
        this._syncButtons();
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        this.talkToFatherChristmas();
      }
    };
    window.addEventListener('keydown', this._onKey);

    wrap.appendChild(bar);
    document.body.appendChild(wrap);
    this.hudEl = wrap;
  }

  _syncButtons() {
    if (!this.hopBtn) return;
    const riding = this.game.state === 'riding';
    const stName = this.stations[this.stationIdx]?.name || 'Station';
    const nextName = this.stations[this.targetStationIdx]?.name || stName;
    const moving = this.trainMode === 'run' || this.trainV > 0.1;
    let etaText = '';
    if (moving) {
      const destS = this.stationS[this.targetStationIdx] || this.trainS;
      const rem = Math.max(0, destS - this.trainS);
      const sec = Math.max(1, Math.ceil(rem / Math.max(6, this.trainV || this.legCruiseV || 22)));
      etaText = ` · ~${sec}s`;
    }
    if (riding) {
      this.hopBtn.innerHTML = moving
        ? `🚂 Gliding to ${nextName}${etaText}`
        : `🚉 Step Off at ${stName} [B]`;
      this.hopBtn.disabled = moving;
      this.hopBtn.style.opacity = moving ? '0.82' : '1';
      this.hopBtn.style.cursor = moving ? 'default' : 'pointer';
    } else {
      this.hopBtn.innerHTML = `🚂 Board Train & Depart (FREE!) [B]`;
      this.hopBtn.disabled = false;
      this.hopBtn.style.opacity = '1';
      this.hopBtn.style.cursor = 'pointer';
    }
    const statusLoc = moving ? `En route → ${nextName}${etaText}` : `Waiting at ${stName}`;
    // Live compass + distance guide when on foot at a station with an uncollected parcel!
    let parcelGuide = '';
    const hereP = this.parcels.find(pr => pr.stIdx === this.stationIdx && !this.found.has(pr.id));
    if (!riding && hereP && this.game.player?.pos) {
      const p = this.game.player.pos;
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
    this.questPill.textContent = `🎁 Parcels: ${this.found.size} / ${this.parcels.length} · ${statusLoc}${parcelGuide}`;
    if (this.departBtn) {
      const canSkip = riding && !moving && hereP && this.routeCursor < this.routeStops.length - 1;
      this.departBtn.style.display = canSkip ? 'inline-block' : 'none';
      if (canSkip) {
        const nextStopName = this.stations[this.routeStops[this.routeCursor + 1]]?.name || 'Next Stop';
        this.departBtn.textContent = `🚂 Depart for ${nextStopName}`;
      }
    }
    if (this.camDock) {
      this.camDock.style.display = riding ? 'flex' : 'none';
      const curView = this.game.rideView || 'seat';
      for (const [k, btn] of Object.entries(this.camBtns || {})) {
        const active = k === curView;
        btn.style.background = active ? 'linear-gradient(180deg,#b8222a,#85141a)' : 'rgba(28,38,58,0.92)';
        btn.style.borderColor = active ? '#ffe282' : 'rgba(226,186,86,0.45)';
        btn.style.boxShadow = active ? '0 0 14px rgba(255,226,130,0.55)' : 'none';
        btn.style.color = active ? '#fffdf4' : '#e6d7b8';
      }
    }
  }

  talkToFatherChristmas() {
    if (this.completed) { this._showPostcard(); return; }
    if (this.found.size >= this.parcels.length) {
      this.completed = true;
      this._showPostcard();
      return;
    }
    if (this.cardEl || typeof document === 'undefined') return;
    this.game.ui?.show?.(null);
    const nextP = this.parcels.find(p => !this.found.has(p.id));
    const card = document.createElement('div');
    card.style.cssText = 'position:fixed;inset:0;z-index:320;display:flex;align-items:center;justify-content:center;background:rgba(8,14,24,0.68);backdrop-filter:blur(4px);font-family:Georgia,serif;';
    card.innerHTML = `
      <div style="max-width:520px;margin:16px;padding:26px 28px;background:#fcf6e6;color:#231712;border:4px solid #185c30;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,0.65);text-align:center;">
        <div style="font-size:13px;letter-spacing:2px;color:#185c30;font-weight:700;text-transform:uppercase;">🎄 Old Father Christmas · Moorstead Christmas Express</div>
        <h3 style="margin:10px 0 8px;font-size:26px;color:#8e1820;">“Ho ho! A Merry Christmastide to thee!”</h3>
        <p style="font-size:16px;line-height:1.55;margin:0 0 16px;">
          “Welcome to the snowy Yorkshire Moors! Climb aboard <b>N.E.R. No. 1275</b> whenever you’re ready — <b>she’s free for every soul tonight and will NEVER leave without you!</b><br/><br/>
          Three Yuletide Mail parcels slipped onto the snow along the line at <b>Levisham</b>, <b>Goathland</b>, and <b>Grosmont</b> — bring them all the way to me at snowy <b>Whitby</b> by the sea!
          ${nextP ? `Your next parcel awaits at <b>${nextP.stName}</b> — look for the glowing golden lantern beacon!` : ''}”
        </p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button id="fc-board" style="background:#8e1820;color:#fff7e2;border:2px solid #d4a63a;border-radius:8px;padding:10px 20px;font:700 14px Georgia,serif;cursor:pointer;">🚂 Board Train & Depart (Free)</button>
          <button id="fc-close" style="background:#185c30;color:#fff7e2;border:2px solid #d4a63a;border-radius:8px;padding:10px 18px;font:700 14px Georgia,serif;cursor:pointer;">Explore Platform</button>
        </div>
      </div>`;
    document.body.appendChild(card);
    this.cardEl = card;
    document.exitPointerLock?.();
    card.querySelector('#fc-close')?.addEventListener('click', () => {
      card.remove(); this.cardEl = null;
      if (this.game.state === 'paused') this.game.state = 'playing';
      this.game.ui?.show?.(null);
      if (!this.game.touch?.active) this.game.lockPointer?.();
    });
    card.querySelector('#fc-board')?.addEventListener('click', () => {
      card.remove(); this.cardEl = null;
      this.game.boardNearestTrain?.();
      this._syncButtons();
    });
  }

  _showPostcard() {
    if (this.cardEl || typeof document === 'undefined') return;
    this.game.ui?.show?.(null);
    const card = document.createElement('div');
    card.style.cssText = 'position:fixed;inset:0;z-index:320;display:flex;align-items:center;justify-content:center;background:rgba(8,14,24,0.74);backdrop-filter:blur(4px);font-family:Georgia,serif;';
    card.innerHTML = `
      <div style="max-width:520px;margin:16px;padding:28px 30px;background:#fcf5e4;color:#231712;border:4px solid #8e1820;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,0.65);text-align:center;">
        <div style="font-size:13px;letter-spacing:2px;color:#185c30;font-weight:700;text-transform:uppercase;">North Eastern Railway · c. 1900</div>
        <h2 style="margin:10px 0 6px;font-size:30px;color:#185c30;">Happy Christmas from Moorstead</h2>
        <div style="width:160px;height:2px;margin:10px auto 14px;background:linear-gradient(90deg,transparent,#c99a32,transparent);"></div>
        <p style="font-size:16px;line-height:1.5;margin:0 0 14px;">
          You rode <b>N.E.R. No. 1275</b> all the way across the snowy Yorkshire Moors from <b>Pickering</b> through <b>Levisham</b>, <b>Goathland</b>, and <b>Grosmont</b> to <b>Whitby</b> by the sea, delivering all three Yuletide Mail parcels to Old Father Christmas!
        </p>
        <p style="font-size:16px;font-style:italic;color:#6e3a20;margin:0 0 20px;">Love from James (45) and Henry (9)</p>
        <button id="xmas-card-close" style="background:#8e1820;color:#fff7e2;border:2px solid #d4a63a;border-radius:8px;padding:9px 20px;font:700 14px Georgia,serif;cursor:pointer;">Keep Riding &amp; Exploring</button>
      </div>`;
    document.body.appendChild(card);
    this.cardEl = card;
    document.exitPointerLock?.();
    card.querySelector('#xmas-card-close')?.addEventListener('click', () => {
      card.remove(); this.cardEl = null;
      if (this.game.state === 'paused') this.game.state = 'playing';
      this.game.ui?.show?.(null);
      if (!this.game.touch?.active) this.game.lockPointer?.();
    });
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
        const gy = g.world.gen.height(cx, cz);
        let blocked = false;
        for (let dy = 1; dy <= 5; dy++) {
          if (g.world.getBlock(cx, gy + dy, cz) !== B.AIR) { blocked = true; break; }
        }
        if (blocked) {
          const sp = g.world.gen.geo.samplePos(this.stationS[pr.stIdx]);
          const open = this._findOpenSpot(sp.x - sp.tz * 6.5, sp.z + sp.tx * 6.5, [], 6.5, 4.0);
          pr.pos.set(open.x + 0.5, open.y, open.z + 0.5);
          pr.baseY = open.y;
          pr.mesh.position.set(pr.pos.x, pr.baseY, pr.pos.z);
        }
        pr._verifiedLoaded = true;
      }
      pr.mesh.position.y = pr.baseY + Math.sin(this._t * 2.4 + pr.pos.x) * 0.14;
      pr.mesh.rotation.y += dt * 0.9;
      if (g.state !== 'riding' && Math.hypot(p.x - pr.pos.x, p.z - pr.pos.z) < 3.2 && Math.abs(p.y - pr.pos.y) < 4.0) {
        this.found.add(pr.id);
        pr.mesh.visible = false;
        g.audio?.chime?.(784, 0.20);
        if (this.found.size >= this.parcels.length) {
          g.ui?.toast(`🔔 Found <b>${pr.label}</b> (3/3)! Climb back aboard <b>[B]</b> to ride on to snowy <b>Whitby</b> by the sea and meet Old Father Christmas!`, 9000);
        } else {
          const nextP = this.parcels.find(x => !this.found.has(x.id));
          g.ui?.toast(`🎁 Found <b>${pr.label}</b> (${this.found.size}/3)! Climb back aboard <b>[B]</b> to ride on to <b>${nextP?.stName || 'the next stop'}</b>!`, 8000);
        }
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
      if (!this.completed && this.found.size >= this.parcels.length &&
          g.state !== 'riding' && Math.hypot(p.x - fc.pos.x, p.z - fc.pos.z) < 4.2) {
        this.completed = true;
        this._showPostcard();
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
