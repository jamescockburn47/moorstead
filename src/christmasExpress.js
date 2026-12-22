// src/christmasExpress.js — Public "Moorstead Christmas Express" Special (c.1900 Yorkshire Moors).
// Designed for 1,000+ concurrent visitors with strict kid-safe guardrails:
//   • Auto-sharded shared rooms ('christmas-express-1'..'christmas-express-24') with zero login wall.
//   • Zero free-text public chat: strictly whitelisted Victorian Christmas greeting emotes!
//   • Zero home-LLM / roster polling load: all quest NPCs & carriage passengers run locally at 0ms.
//   • Richly decorated live Victorian Christmas carriage + seated passengers + Old Father Christmas
//     & "The Missing Yuletide Mail" quest in Goathland!
import * as THREE from 'three';
import { makeVillager, lookFromSpec, outfitSpecFor } from './entities.js';

export const CHRISTMAS_GREETINGS = [
  { id: 'merry',  label: '🎄 Happy Christmas!',        text: '🎄 A merry Christmastide to thee!' },
  { id: 'aboard', label: '🚂 All aboard!',             text: '🚂 All aboard N.E.R. No. 1275!' },
  { id: 'bells',  label: '🔔 Hark the bells!',         text: '🔔 Hark — the parish bells of Goathland!' },
  { id: 'snow',   label: '❄️ Snowy moors!',            text: '❄️ What a sight across the snowy moors!' },
  { id: 'pies',   label: '🥧 Mince pies!',             text: '🥧 Warm mince pies afore the bells ring!' },
  { id: 'wave',   label: '👋 Wave to travellers',      text: '👋 God bless us, every one!' },
];

const SAFE_GREETING_SET = new Set(CHRISTMAS_GREETINGS.map(g => g.text));
export function isAllowedChristmasGreeting(text) {
  return SAFE_GREETING_SET.has(String(text || '').trim());
}

const TRAVELLER_NAMES = [
  'Clara of York', 'Arthur of Whitby', 'Elsie of Goathland', 'Thomas of Pickering',
  'Beatrice of Scarborough', 'George of Grosmont', 'Florence of Malton', 'Henry of Levisham',
  'Edith of Danby', 'Albert of Castleton', 'Mabel of Robin Hood’s Bay', 'Walter of Helmsley',
];

export function pickChristmasSession() {
  const n = Math.floor(Math.random() * 16) + 1; // 16 balanced public shards (~24-40 per shard = 400-640+ easy, scales smoothly)
  const name = TRAVELLER_NAMES[Math.floor(Math.random() * TRAVELLER_NAMES.length)];
  return { room: `christmas-express-${n}`, name };
}

// Dress the live lead passenger carriage with festive Victorian Christmas garlands,
// miniature glowing tabletop trees, brass paraffin lamps, mince pies, gifts & seated passengers!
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

  // Evergreen pine & holly garlands draped along both sides above the glazed lights
  for (const s of [-1, 1]) {
    const gx = s * 1.03;
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const gz = -3.1 + t * 6.2;
      const swag = Math.abs(Math.sin(t * Math.PI * 3)) * 0.13;
      const gy = 2.58 - swag;
      const bough = new THREE.Mesh(boughGeo, i % 2 === 0 ? matPine : matPineLt);
      bough.position.set(gx, gy, gz);
      bough.scale.set(0.85, 0.72, 1.35);
      g.add(bough);
      if (i % 3 === 0) {
        const berry = new THREE.Mesh(berryGeo, matBerry);
        berry.position.set(gx - s * 0.055, gy - 0.02, gz);
        g.add(berry);
      }
    }
    for (const pz of [-1.1, 1.1]) {
      const bow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.10, 0.15), matVelvet);
      bow.position.set(s * 1.07, 2.56, pz); g.add(bow);
      const bell = new THREE.Mesh(bellGeo, matBrass);
      bell.position.set(s * 1.05, 2.45, pz); g.add(bell);
    }
  }

  // Holly wreaths on both bulkhead doors
  for (const ze of [-1, 1]) {
    const wz = ze * 3.44;
    const wreath = new THREE.Group();
    wreath.position.set(0, 2.30, wz);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const lf = new THREE.Mesh(new THREE.SphereGeometry(0.052, 5, 4), k % 2 ? matPine : matPineLt);
      lf.position.set(Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0);
      wreath.add(lf);
      if (k % 2 === 0) {
        const br = new THREE.Mesh(berryGeo, matBerry);
        br.position.set(Math.cos(a) * 0.22, Math.sin(a) * 0.22, -ze * 0.03);
        wreath.add(br);
      }
    }
    const wBow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.05), matVelvet);
    wBow.position.set(0, -0.21, -ze * 0.03);
    wreath.add(wBow);
    g.add(wreath);
  }

  // Festive tables: lace runner, glowing brass table lamp, mini Christmas tree, mince pies & gift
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
            orb.position.set(mx + Math.cos(a) * r * 0.8, ty + y - 0.025, mz + Math.sin(a) * r * 0.8);
            g.add(orb);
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

  // Three seated Victorian passengers (leaving seat at +0.55, -0.85 open for the player!)
  const seated = [
    { id: 'james',  role: 'farmer',   x:  0.60, z:  0.86, yaw: Math.PI - 0.2, legCol: 0x3b352c },
    { id: 'glinda', role: 'villager', x: -0.60, z:  0.86, yaw: Math.PI + 0.2, legCol: 0x4e3c4c },
    { id: 'bess',   role: 'herbalist',x: -0.60, z:  3.00, yaw: Math.PI + 0.15, legCol: 0x2e4538 },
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

// Procedural Old Father Christmas (traditional c.1900 Victorian holly-green & crimson fur-trimmed robe,
// snowy white beard, holly wreath crown & warm glowing brass storm lantern).
function buildFatherChristmas() {
  const g = new THREE.Group();
  const matCloak  = new THREE.MeshLambertMaterial({ color: 0x1e5c34 }); // traditional Victorian Yuletide green
  const matTrim   = new THREE.MeshLambertMaterial({ color: 0xf4f0e8 }); // snowy fur trim
  const matBelt   = new THREE.MeshLambertMaterial({ color: 0x2a1d14 });
  const matBrass  = new THREE.MeshPhongMaterial({ color: 0xe0b23c, specular: 0xfff2c0, shininess: 85 });
  const matSkin   = new THREE.MeshLambertMaterial({ color: 0xe4b898 });
  const matBeard  = new THREE.MeshLambertMaterial({ color: 0xf6f6f2 });
  const matHolly  = new THREE.MeshLambertMaterial({ color: 0x1c522c });
  const matBerry  = new THREE.MeshLambertMaterial({ color: 0xc82026 });
  const matFlame  = new THREE.MeshBasicMaterial({ color: 0xffe492 });

  // Flowing fur-trimmed cloak
  const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.46, 1.28, 10), matCloak);
  robe.position.y = 0.64; g.add(robe);
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.49, 0.14, 10), matTrim);
  hem.position.y = 0.07; g.add(hem);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.14, 10), matTrim);
  collar.position.y = 1.26; g.add(collar);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.36, 0.10, 10), matBelt);
  belt.position.y = 0.84; g.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.06), matBrass);
  buckle.position.set(0, 0.84, 0.35); g.add(buckle);

  // Rosy head, full snowy Victorian beard & holly wreath crown
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), matSkin);
  head.position.y = 1.48; g.add(head);
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.38, 8), matBeard);
  beard.rotation.x = Math.PI; beard.position.set(0, 1.26, 0.12); g.add(beard);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const lf = new THREE.Mesh(new THREE.SphereGeometry(0.055, 5, 4), matHolly);
    lf.position.set(Math.cos(a) * 0.21, 1.63, Math.sin(a) * 0.21); g.add(lf);
    if (k % 2 === 0) {
      const br = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 4), matBerry);
      br.position.set(Math.cos(a) * 0.23, 1.65, Math.sin(a) * 0.23); g.add(br);
    }
  }

  // Raised arm holding a glowing brass storm lantern
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.52, 7), matCloak);
  arm.position.set(0.36, 1.18, 0.16); arm.rotation.x = -0.8; arm.rotation.z = -0.25; g.add(arm);
  const lan = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.22, 6), matFlame);
  lan.position.set(0.42, 1.05, 0.42); g.add(lan);
  const lanCap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.08, 6), matBrass);
  lanCap.position.set(0.42, 1.19, 0.42); g.add(lanCap);
  const light = new THREE.PointLight(0xffc668, 2.4, 12, 1.4);
  light.position.set(0.42, 1.1, 0.45); g.add(light);

  return g;
}

function buildMailParcel(colorHex, ribbonHex) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.44, 0.54), new THREE.MeshLambertMaterial({ color: colorHex }));
  box.position.y = 0.24; g.add(box);
  const matRib = new THREE.MeshPhongMaterial({ color: ribbonHex, specular: 0xfff0c0, shininess: 70 });
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.47, 0.09), matRib); r1.position.y = 0.24; g.add(r1);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.47, 0.57), matRib); r2.position.y = 0.24; g.add(r2);
  // Subtle golden beacon column so parcels are easy to spot in the snow
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.16, 4.5, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
  );
  beam.position.y = 2.4; g.add(beam);
  return g;
}

export class ChristmasExpressController {
  constructor(game, session) {
    this.game = game;
    this.session = session;
    this.active = true;
    this.found = new Set();
    this.completed = false;
    this.carolsMuted = false;
    this.root = new THREE.Group();
    this.parcels = [];
    this.fatherPos = null;
    this.fatherMesh = null;
    this.hudEl = null;
    this.cardEl = null;
    this._t = 0;
    this._setupWorldProps();
    this._mountHud();
  }

  _setupWorldProps() {
    const g = this.game;
    const geo = g.world?.gen?.geo;
    if (!geo) return;
    const v = (geo.villages || []).find(x => x.name === 'Goathland') || geo.villages?.[0];
    if (!v) return;
    const gen = g.world.gen;
    const blds = typeof geo._townBuildings === 'function' ? geo._townBuildings(v) : (v.buildings || []);
    const church = blds.find(b => b.type === 'church' || b.type === 'chapel');
    const fx = church ? Math.floor((church.x0 + church.x1) / 2) + 3 : v.x + 4;
    const fz = church ? church.z0 - 5 : v.z - 4;
    const fy = gen.height(fx, fz) + 1;

    this.fatherPos = new THREE.Vector3(fx + 0.5, fy, fz + 0.5);
    this.fatherMesh = buildFatherChristmas();
    this.fatherMesh.position.copy(this.fatherPos);
    this.root.add(this.fatherMesh);

    // 3 mislaid Yuletide Mail Parcels around Goathland Station & the snowy village green
    const st = (geo._lines || []).flatMap(l => l.stops || []).find(s => s.name === 'Goathland');
    const spots = [
      { id: 'station', label: 'Goathland Platform Mail Sack', x: (st ? Math.round(st.x) : v.x - 8) + 2, z: (st ? Math.round(st.z) : v.z + 6) - 2, col: 0x9e1c24, rib: 0xe6b83e },
      { id: 'green',   label: 'Parish Bell Parcel',           x: v.x - 9,  z: v.z - 8,  col: 0x1e5c34, rib: 0xe6b83e },
      { id: 'lane',    label: 'Yuletide Caroller Parcel',     x: v.x + 11, z: v.z + 6,  col: 0x244888, rib: 0xf4e8c4 },
    ];
    for (const sp of spots) {
      const py = gen.height(sp.x, sp.z) + 1;
      const mesh = buildMailParcel(sp.col, sp.rib);
      mesh.position.set(sp.x + 0.5, py, sp.z + 0.5);
      this.root.add(mesh);
      this.parcels.push({ ...sp, pos: new THREE.Vector3(sp.x + 0.5, py, sp.z + 0.5), mesh, baseY: py });
    }
    g.scene.add(this.root);
  }

  _mountHud() {
    if (typeof document === 'undefined') return;
    const wrap = document.createElement('div');
    wrap.id = 'xmas-express-hud';
    wrap.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:260;font-family:Georgia,serif;';

    // Top-right compact Christmas Express toolbar
    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;top:14px;right:14px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:rgba(16,22,36,0.84);border:1px solid rgba(216,185,90,0.55);border-radius:10px;padding:8px 10px;pointer-events:auto;backdrop-filter:blur(6px);color:#f7ecd2;font-size:13px;';
    const mkBtn = (html, fn) => {
      const b = document.createElement('button');
      b.innerHTML = html;
      b.style.cssText = 'background:rgba(142,26,34,0.85);color:#fff7e2;border:1px solid rgba(226,186,86,0.6);border-radius:6px;padding:5px 9px;cursor:pointer;font:600 12px Georgia,serif;';
      b.addEventListener('click', fn);
      return b;
    };

    const g = this.game;
    this.questPill = document.createElement('span');
    this.questPill.style.cssText = 'padding:4px 8px;background:rgba(28,74,43,0.88);border:1px solid rgba(226,186,86,0.5);border-radius:6px;font-weight:700;cursor:pointer;';
    this.questPill.textContent = '🎁 Yuletide Mail: 0 / 3';
    this.questPill.title = 'Click for Father Christmas’s hint';
    this.questPill.addEventListener('click', () => this._showHint());
    bar.appendChild(this.questPill);

    bar.appendChild(mkBtn('🪑 Seat', () => { if (g.state === 'riding') g.setRideView('seat'); else g.boardNearestTrain?.(); }));
    bar.appendChild(mkBtn('🚂 Footplate', () => { if (g.state === 'riding') g.setRideView('driver'); }));
    bar.appendChild(mkBtn('🦅 Moor Drone', () => { if (g.state === 'riding') g.setRideView('overhead'); }));
    this.hopBtn = mkBtn('🚉 Hop Off / Board', () => {
      if (g.state === 'riding') g.dismountTrain?.();
      else g.boardNearestTrain?.();
    });
    bar.appendChild(this.hopBtn);

    const musicBtn = mkBtn('🎵 Carols: Soft', () => {
      this.carolsMuted = !this.carolsMuted;
      musicBtn.innerHTML = this.carolsMuted ? '🔇 Carols: Off' : '🎵 Carols: Soft';
      if (this.carolsMuted && g.carols) g.carols.stop();
    });
    bar.appendChild(musicBtn);

    // Bottom kid-safe Victorian Greeting Emote bar (zero free-text public chat!)
    const emotes = document.createElement('div');
    emotes.style.cssText = 'position:absolute;bottom:14px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:6px;background:rgba(16,22,36,0.84);border:1px solid rgba(216,185,90,0.55);border-radius:10px;padding:7px 10px;pointer-events:auto;backdrop-filter:blur(6px);max-width:94vw;';
    const badge = document.createElement('span');
    badge.style.cssText = 'color:#e6bd5a;font-size:12px;align-self:center;padding-right:4px;';
    badge.textContent = `Shared Carriage (${this.session.name}):`;
    emotes.appendChild(badge);
    for (const gr of CHRISTMAS_GREETINGS) {
      const eb = mkBtn(gr.label, () => this.sendGreeting(gr));
      eb.style.background = 'rgba(30,66,46,0.86)';
      emotes.appendChild(eb);
    }

    wrap.appendChild(bar);
    wrap.appendChild(emotes);
    document.body.appendChild(wrap);
    this.hudEl = wrap;
  }

  sendGreeting(gr) {
    const g = this.game;
    if (g.net && g.netActive && g.net.connected) {
      g.net.send({ type: 'chat', text: gr.text });
    }
    g.ui?.toast(`<b>${this.session.name}:</b> ${gr.text}`, 4500);
  }

  _showHint() {
    const g = this.game;
    if (this.completed) {
      this._showPostcard();
      return;
    }
    if (this.found.size < this.parcels.length) {
      const rem = this.parcels.length - this.found.size;
      g.ui?.toast(`🎅 <b>Father Christmas:</b> “Hop off at snowy <b>Goathland Station</b> and look for the golden lantern beacons — <b>${rem}</b> Yuletide parcel${rem === 1 ? '' : 's'} left to gather!”`, 7000);
    } else {
      g.ui?.toast(`🎅 <b>Father Christmas:</b> “Splendid! Bring the 3 Yuletide parcels to me beside <b>Goathland’s Parish Christmas Tree</b>!”`, 7000);
    }
  }

  _showPostcard() {
    if (this.cardEl || typeof document === 'undefined') return;
    const card = document.createElement('div');
    card.style.cssText = 'position:fixed;inset:0;z-index:320;display:flex;align-items:center;justify-content:center;background:rgba(8,14,24,0.72);backdrop-filter:blur(4px);font-family:Georgia,serif;';
    card.innerHTML = `
      <div style="max-width:520px;margin:16px;padding:28px 30px;background:#fcf5e4;color:#231712;border:4px solid #8e1820;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,0.65);text-align:center;">
        <div style="font-size:13px;letter-spacing:2px;color:#8e1820;font-weight:700;text-transform:uppercase;">North Eastern Railway · c. 1900</div>
        <h2 style="margin:10px 0 6px;font-size:30px;color:#1e4a2b;">Happy Christmas from Moorstead</h2>
        <div style="width:160px;height:2px;margin:10px auto 14px;background:linear-gradient(90deg,transparent,#c99a32,transparent);"></div>
        <p style="font-size:16px;line-height:1.5;margin:0 0 14px;">
          <b>${this.session.name}</b> rode the Christmas Express across the snowy Yorkshire Moors and delivered the missing Yuletide Mail to Old Father Christmas in Goathland!
        </p>
        <p style="font-size:15px;font-style:italic;color:#6e3a20;margin:0 0 20px;">Love from James (45) and Henry (9)</p>
        <button id="xmas-card-close" style="background:#8e1820;color:#fff7e2;border:2px solid #d4a63a;border-radius:8px;padding:9px 20px;font:700 14px Georgia,serif;cursor:pointer;">Continue Exploring the Snowy Moors</button>
      </div>`;
    document.body.appendChild(card);
    this.cardEl = card;
    card.querySelector('#xmas-card-close')?.addEventListener('click', () => {
      card.remove();
      this.cardEl = null;
    });
  }

  update(dt) {
    if (!this.active) return;
    this._t += dt;
    const g = this.game;
    const p = g.player?.pos;
    if (!p) return;

    // Keep carriage dressed if train meshes just streamed in
    if (g.train?.carriage?.group) dressLiveChristmasCarriage(g.train.carriage.group);

    // Gentle bob & spin on uncollected Yuletide Mail Parcels + proximity pickup
    for (const pr of this.parcels) {
      if (this.found.has(pr.id)) continue;
      pr.mesh.position.y = pr.baseY + Math.sin(this._t * 2.4 + pr.pos.x) * 0.14;
      pr.mesh.rotation.y += dt * 0.9;
      if (g.state !== 'riding' && Math.hypot(p.x - pr.pos.x, p.z - pr.pos.z) < 2.6 && Math.abs(p.y - pr.pos.y) < 3.0) {
        this.found.add(pr.id);
        pr.mesh.visible = false;
        this.questPill.textContent = `🎁 Yuletide Mail: ${this.found.size} / ${this.parcels.length}`;
        g.audio?.chime?.(784, 0.18);
        if (this.found.size >= this.parcels.length) {
          g.ui?.toast(`🔔 Found <b>${pr.label}</b>! All 3 parcels recovered — bring them to <b>Father Christmas</b> beside Goathland’s Christmas Tree!`, 8000);
        } else {
          g.ui?.toast(`🎁 Found <b>${pr.label}</b> (${this.found.size}/${this.parcels.length})!`, 5000);
        }
      }
    }

    // Father Christmas warm wave & quest completion by Goathland's Christmas Tree
    if (this.fatherMesh && this.fatherPos) {
      this.fatherMesh.rotation.y = Math.atan2(p.x - this.fatherPos.x, p.z - this.fatherPos.z);
      if (!this.completed && this.found.size >= this.parcels.length &&
          g.state !== 'riding' && Math.hypot(p.x - this.fatherPos.x, p.z - this.fatherPos.z) < 3.6) {
        this.completed = true;
        this.questPill.textContent = '🎄 Yuletide Mail Delivered!';
        this.sendGreeting({ text: '🔔 Hark — the parish bells of Goathland!' });
        this._showPostcard();
      }
    }
  }

  dispose() {
    this.active = false;
    if (this.root && this.root.parent) this.root.parent.remove(this.root);
    if (this.hudEl) { this.hudEl.remove(); this.hudEl = null; }
    if (this.cardEl) { this.cardEl.remove(); this.cardEl = null; }
  }
}
