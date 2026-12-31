// T' Moors Railway steam train, built proper: loco, tender an' carriage as
// separate bodies that bend through t' curves, wi' spoked drivers, working
// coupling rods, a rounded boiler an' a carmine NYMR-style carriage.
// Local +z = direction of travel for every part.
import { softContext } from './softCanvas.js';
import * as THREE from 'three';
import { disposeModel } from './disposeModel.js';
import { finish } from './coachFinishes.js';
import { COACH_BACK } from './trainSeats.js';

const BLACK = 0x16161a, IRON = 0x2a2a30, BRASS = 0xb8923a, RED = 0x7a1f1f,
  CARMINE = 0x6b1f24, CREAM = 0xe8dfc8, ROOF = 0x3a3a40, COAL = 0x111114,
  STEEL = 0x8a8a92, GLASS = 0xaccadd; // CARMINE is now NER crimson lake (single-tone coach livery)
// carriage fit-out — honey veneer, period crimson cloth seating, pale barrel ceiling
const WOOD = 0x9c6a32, WOODDK = 0x6e4622, MOQUETTE = 0x5a2a2c, MOQDK = 0x44201f,
  CEIL = 0xeee9da, RACK = 0xa6acb4, CARPET = 0x6b3a46, ENDDOOR = 0x583a1e;

function box(w, h, d, color, group, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  if (color === WOOD || color === WOODDK || color === ENDDOOR) m.material.map = finish('ash');
  if (color === MOQUETTE || color === CARPET) m.material.map = finish('wool');
  if (m.material.map) {
    // Physical repeat length, independent of the size or orientation of a panel.
    const { uv, normal } = m.geometry.attributes;
    for (let i=0; i<uv.count; i++) {
      const a = normal.getX(i) ? d : w, b = normal.getY(i) ? d : h;
      const u = uv.getX(i)*a, v = uv.getY(i)*b;
      uv.setXY(i, a>b ? u : v, a>b ? v : u);
    }
  }
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

function cyl(r, len, color, group, x, y, z, axis = 'z', seg = 14, mat = null) {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, len, seg),
    mat || new THREE.MeshLambertMaterial({ color })
  );
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  else if (axis === 'x') m.rotation.z = Math.PI / 2;
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

// Lustrous Victorian locomotive materials: gleaming brass fittings + oiled cast iron
let _brassMat = null, _ironSheenMat = null, _lampGlowMat = null, _fireboxMat = null;
function brassMat() {
  if (!_brassMat) _brassMat = new THREE.MeshPhongMaterial({ color: BRASS, specular: 0xffe9a8, shininess: 72 });
  return _brassMat;
}
function ironSheenMat() {
  if (!_ironSheenMat) _ironSheenMat = new THREE.MeshPhongMaterial({ color: BLACK, specular: 0x444c58, shininess: 30 });
  return _ironSheenMat;
}
function lampGlowMat() {
  if (!_lampGlowMat) _lampGlowMat = new THREE.MeshLambertMaterial({ color: 0xfff3cc, emissive: 0xffc864, emissiveIntensity: 1.7 });
  return _lampGlowMat;
}
function fireboxMat() {
  if (!_fireboxMat) _fireboxMat = new THREE.MeshLambertMaterial({ color: 0xff8c28, emissive: 0xe85a12, emissiveIntensity: 1.4 });
  return _fireboxMat;
}

// a spoked driving wheel: rim, hub, six spokes an' a crank pin
function driver(r, color, group, x, y, z) {
  const w = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 8, 20), new THREE.MeshLambertMaterial({ color }));
  w.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 8), new THREE.MeshLambertMaterial({ color: STEEL }));
  hub.rotation.x = Math.PI / 2; // boss along t' axle (t' wheel's own +z)
  w.add(hub);
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, r * 1.9, 0.05), new THREE.MeshLambertMaterial({ color }));
    sp.rotation.z = (i / 6) * Math.PI; // spokes lie IN t' wheel, fanned round t' hub
    w.add(sp);
  }
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 6), new THREE.MeshLambertMaterial({ color: STEEL }));
  pin.rotation.x = Math.PI / 2;            // crank pin parallel to t' axle...
  pin.position.set(0, r * 0.55, 0.08);     // ...set out at t' crank throw, spins wi' t' wheel
  w.add(pin);
  w.rotation.y = Math.PI / 2; // wheel face out t' side
  w.position.set(x, y, z);
  w.userData.r = r; // so t' game spins each wheel at its true rate
  group.add(w);
  return w;
}

// A North Eastern Railway garter crest, painted to a canvas — the NER (formed
// 1854) is who worked these lines in 1900, long before the heritage-era NYMR.
// An original period-style emblem in t' game's own hand (garter, company name,
// a wee engine, the N·E·R initials) — not the company's trade-marked arms.
// Returns null under Node (t' verify probe has no canvas); t' train still builds.
let _nerMat = null;
function nerEmblem() {
  if (typeof document === 'undefined') return null;
  if (_nerMat) return _nerMat;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = softContext(c), cx = S / 2, cy = S / 2;
  const CRIM = '#6b1f24', CRIMD = '#4a141a', GOLD = '#c9a94a', CREAM = '#ece3cc';
  const disc = (r, col) => { x.fillStyle = col; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill(); };
  disc(122, CRIMD); disc(116, GOLD); disc(110, CRIM); disc(84, CREAM);
  // curved company name round t' crimson garter
  x.fillStyle = CREAM; x.textAlign = 'center'; x.textBaseline = 'middle';
  const arc = (str, r, mid, dir) => {
    x.save(); x.translate(cx, cy); x.font = 'bold 19px Georgia';
    const step = 0.135, start = mid - dir * (str.length - 1) * step / 2;
    for (let i = 0; i < str.length; i++) {
      x.save(); x.rotate(start + dir * i * step); x.translate(0, -dir * r);
      if (dir < 0) x.rotate(Math.PI);
      x.fillText(str[i], 0, 0); x.restore();
    }
    x.restore();
  };
  arc('NORTH EASTERN', 97, 0, 1);
  arc('RAILWAY  1854', 97, Math.PI, -1);
  // a wee side-on steam engine, in NER crimson
  x.fillStyle = CRIM;
  const ex = cx - 34, by = cy - 2;
  x.fillRect(ex, by - 13, 50, 13);          // boiler
  x.fillRect(ex + 44, by - 24, 15, 24);     // cab
  x.fillRect(ex + 4, by - 24, 8, 11);       // funnel
  const wheel = w => { x.beginPath(); x.arc(w, by + 3, 6, 0, 7); x.fill(); };
  wheel(ex + 12); wheel(ex + 30); wheel(ex + 49);
  x.beginPath(); x.arc(ex + 6, by - 30, 5, 0, 7); x.arc(ex - 2, by - 36, 4, 0, 7); x.arc(ex - 9, by - 40, 3, 0, 7); x.fill(); // smoke
  x.fillStyle = CRIM; x.font = 'bold 30px Georgia'; x.fillText('N·E·R', cx, cy + 50);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  _nerMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide });
  return _nerMat;
}

// An oval cast cab/tender numberplate — brass rim an' lettering on a dark ground,
// "N.E.R." over the running number. (No.1275 is a real NER 0-6-0 of the period.)
let _nerPlate = null;
function nerPlate() {
  if (typeof document === 'undefined') return null;
  if (_nerPlate) return _nerPlate;
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = softContext(c);
  x.fillStyle = '#17171b'; x.beginPath(); x.ellipse(W / 2, H / 2, 122, 60, 0, 0, 7); x.fill();
  x.strokeStyle = '#b8923a'; x.lineWidth = 7; x.beginPath(); x.ellipse(W / 2, H / 2, 116, 54, 0, 0, 7); x.stroke();
  x.fillStyle = '#d8b95a'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 26px Georgia'; x.fillText('N.E.R.', W / 2, H / 2 - 28);
  x.font = 'bold 58px Georgia'; x.fillText('1275', W / 2, H / 2 + 16);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  _nerPlate = new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide });
  return _nerPlate;
}

function buildLoco() {
  const g = new THREE.Group();
  const matIron = ironSheenMat();
  const matBrass = brassMat();
  const matCopper = new THREE.MeshPhongMaterial({ color: 0xb86b35, specular: 0xffd2a8, shininess: 85 });

  // Main frames, vermilion buffer beams (front & cab-rear) & steel rail-guards (lifeguards)
  box(2.2, 0.45, 6.2, IRON, g, 0, 0.62, 0);
  box(2.14, 0.68, 0.24, RED, g, 0, 0.85, 3.16);                  // front vermilion buffer beam
  for (const s of [-1, 1]) {
    cyl(0.08, 0.34, STEEL, g, s * 0.72, 0.85, 3.30, 'z', 8);     // buffer shank
    cyl(0.18, 0.05, STEEL, g, s * 0.72, 0.85, 3.47, 'z', 12);    // wide circular buffer head
    box(0.06, 0.56, 0.09, IRON, g, s * 0.64, 0.40, 3.08);        // steel rail-guard (lifeguard)
  }
  // Central coupling hook, 3-link chain & curved vacuum-brake swan-neck standpipe
  box(0.08, 0.14, 0.26, STEEL, g, 0, 0.82, 3.34);
  cyl(0.032, 0.52, IRON, g, -0.34, 1.02, 3.24, 'y', 8);
  cyl(0.036, 0.24, RED, g, -0.34, 1.24, 3.30, 'z', 8);

  // Boiler barrel, smokebox & domed cast-iron smokebox door with twin brass dart handles
  cyl(0.86, 3.4, BLACK, g, 0, 1.92, 0.9, 'z', 16, matIron);
  cyl(0.90, 0.74, IRON, g, 0, 1.92, 2.72, 'z', 16, matIron);
  cyl(0.92, 0.12, IRON, g, 0, 1.92, 3.08, 'z', 18, matIron);
  // Twin smokebox door hinge straps & brass locking dart handles
  for (const hy of [1.66, 2.18]) box(0.76, 0.055, 0.04, IRON, g, -0.22, hy, 3.14);
  for (const ang of [0.35, -0.85]) {
    const dart = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.04), matBrass);
    dart.position.set(0, 1.92, 3.16); dart.rotation.z = ang; g.add(dart);
  }
  // Brass boiler bands & full-length polished brass boiler handrails on stanchion knobs
  for (const bz of [-0.1, 0.7, 1.5, 2.3]) cyl(0.875, 0.06, BRASS, g, 0, 1.92, bz, 'z', 16, matBrass);
  for (const s of [-1, 1]) {
    cyl(0.022, 3.9, BRASS, g, s * 0.94, 2.24, 1.12, 'z', 8, matBrass);
    for (const sz of [-0.6, 0.5, 1.6, 2.7]) cyl(0.032, 0.14, BRASS, g, s * 0.88, 2.24, sz, 'x', 6, matBrass);
  }
  // Firebox shoulders, running board & arched brass-beaded driving wheel splashers
  box(1.92, 1.52, 1.45, BLACK, g, 0, 1.60, -0.9);
  box(2.12, 0.16, 4.15, BLACK, g, 0, 1.06, 0.92);
  for (const s of [-1, 1]) {
    for (const wz of [1.5, 0.2, -1.1]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.24, 14, 1, false, 0, Math.PI), matIron);
      sp.rotation.z = Math.PI / 2; sp.rotation.y = Math.PI / 2;
      sp.position.set(s * 0.96, 1.04, wz); g.add(sp);
      const bead = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.025, 6, 14, Math.PI), matBrass);
      bead.rotation.y = Math.PI / 2;
      bead.position.set(s * 1.08, 1.04, wz); g.add(bead);
    }
    // Sandbox & steel sanding pipe dropping to the leading railhead
    box(0.24, 0.28, 0.34, BLACK, g, s * 0.92, 1.24, 2.15);
    cyl(0.022, 0.72, STEEL, g, s * 0.94, 0.70, 2.18, 'y', 6);
    // Cab footplate access steps & vertical brass grab-rails
    box(0.26, 0.05, 0.42, IRON, g, s * 1.12, 0.46, -2.55);
    box(0.26, 0.05, 0.42, IRON, g, s * 1.12, 0.74, -2.55);
    cyl(0.024, 1.05, BRASS, g, s * 1.08, 1.85, -2.92, 'y', 8, matBrass);
  }

  // Tall tapered NER stovepipe chimney with copper-capped rim, gleaming brass steam dome,
  // twin Ramsbottom safety-valve columns with balance lever & upright brass steam whistle!
  const chim = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.27, 0.94, 14), matIron);
  chim.position.set(0, 3.08, 2.60); g.add(chim);
  const chimCap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.18, 14), matCopper);
  chimCap.position.set(0, 3.56, 2.60); g.add(chimCap);
  const fn = new THREE.Vector3(0, 3.66, 2.60);

  cyl(0.38, 0.34, BRASS, g, 0, 2.74, 0.85, 'y', 14, matBrass);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), matBrass);
  dome.position.set(0, 2.91, 0.85); g.add(dome);
  // Twin Ramsbottom safety valves + horizontal balance lever
  for (const vx of [-0.14, 0.14]) cyl(0.075, 0.40, BRASS, g, vx, 2.78, -0.35, 'y', 10, matBrass);
  box(0.46, 0.045, 0.06, BRASS, g, 0, 3.00, -0.35);
  cyl(0.045, 0.36, BRASS, g, 0.26, 2.84, -1.15, 'y', 8, matBrass); // upright NER brass steam whistle

  // Warm glowing firebox ember glare + cab backhead fittings (brass pressure gauge & regulator)
  const fb = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.16), fireboxMat());
  fb.position.set(0, 1.45, -1.62); g.add(fb);
  cyl(0.11, 0.05, BRASS, g, -0.32, 2.18, -1.64, 'z', 10, matBrass); // pressure gauge
  box(0.05, 0.36, 0.05, BRASS, g, 0.12, 2.15, -1.66);               // brass regulator lever

  // Cab with rounded roof, rain strips, glazed brass-rimmed front spectacles & side cut-outs
  box(2.1, 1.3, 1.7, BLACK, g, 0, 1.95, -2.2);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 1.96, 14, 1, false, Math.PI * 0.62, Math.PI * 0.76),
    new THREE.MeshLambertMaterial({ color: ROOF }));
  roof.rotation.x = Math.PI / 2; roof.position.set(0, 2.45, -2.2); g.add(roof);
  for (const s of [-1, 1]) {
    box(0.05, 0.42, 0.42, GLASS, g, s * 1.06, 2.35, -1.85);
    box(0.05, 0.5, 1.6, BLACK, g, s * 1.05, 2.85, -2.2);
    // Brass-rimmed front spectacle windows on the cab weatherboard
    cyl(0.17, 0.06, BRASS, g, s * 0.58, 2.66, -1.34, 'z', 12, matBrass);
    cyl(0.13, 0.08, GLASS, g, s * 0.58, 2.66, -1.34, 'z', 10);
  }

  // Motion: three spoked drivers per side, coupling rod, outside cylinders, crosshead & twin slide-bars
  const wheels = [], rods = [];
  for (const s of [-1, 1]) {
    const drs = [];
    for (let i = 0; i < 3; i++) drs.push(driver(0.62, IRON, g, s * 1.08, 0.62, 1.5 - i * 1.3));
    wheels.push(...drs);
    const rod = box(0.07, 0.11, 2.9, STEEL, g, s * 1.18, 0.62, 0.2);
    rods.push(rod);
    cyl(0.24, 0.96, IRON, g, s * 0.88, 0.74, 2.58, 'z', 12, matIron);
    cyl(0.25, 0.06, BRASS, g, s * 0.88, 0.74, 3.07, 'z', 12, matBrass); // brass cylinder end-cover
    for (const sy of [0.64, 0.84]) box(0.04, 0.04, 1.2, STEEL, g, s * 1.08, sy, 1.65); // twin slide-bars
    box(0.10, 0.16, 0.24, STEEL, g, s * 1.08, 0.74, 1.72); // crosshead block
  }

  // Dual British Express/Passenger Headcode Oil Lamps (buffer beam + smokebox lamp-iron)
  for (const [lx, ly, lz] of [[0, 1.28, 3.18], [-0.56, 1.28, 3.18]]) {
    box(0.24, 0.30, 0.22, IRON, g, lx, ly, lz);
    cyl(0.06, 0.12, BRASS, g, lx, ly + 0.20, lz, 'y', 8, matBrass);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.20, 0.08), lampGlowMat());
    lens.position.set(lx, ly, lz + 0.11); g.add(lens);
  }

  // NER crest on t' smokebox door & cast brass numberplates on each cabside
  const em = nerEmblem();
  if (em) {
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.76), em);
    front.position.set(0, 1.92, 3.17);
    g.add(front);
  }
  const plate = nerPlate();
  if (plate) for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), plate);
    p.position.set(s * 1.07, 2.0, -2.15); p.rotation.y = s * Math.PI / 2; g.add(p);
  }
  return { group: g, wheels, rods, funnel: fn, length: 6.4, halfWidth: 1.18, height: 3.52 };
}

function buildTender() {
  const g = new THREE.Group();
  const matIron = ironSheenMat();
  const matBrass = brassMat();
  box(2.14, 0.42, 3.55, IRON, g, 0, 0.62, 0);
  box(2.10, 1.38, 3.25, BLACK, g, 0, 1.50, 0);
  // Flared NER tender coping rails along upper bunker sides & rear
  for (const s of [-1, 1]) box(0.10, 0.16, 3.30, BLACK, g, s * 1.09, 2.24, 0);
  box(2.24, 0.16, 0.12, BLACK, g, 0, 2.24, -1.62);
  // Sculpted mounded coal heap (multi-lobe irregular coal bunker)
  box(1.72, 0.36, 2.25, COAL, g, 0, 2.24, 0.20);
  const coalMound = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), new THREE.MeshLambertMaterial({ color: COAL }));
  coalMound.scale.set(1.25, 0.52, 1.55); coalMound.position.set(0, 2.42, 0.32); g.add(coalMound);
  // Circular rear water-filler hatch + front handbrake stanchion & brass wheel
  cyl(0.28, 0.14, IRON, g, 0, 2.26, -1.18, 'y', 12, matIron);
  cyl(0.032, 0.82, IRON, g, 0.72, 1.85, 1.48, 'y', 8);
  const hWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 6, 12), matBrass);
  hWheel.rotation.x = Math.PI / 2; hWheel.position.set(0.72, 2.28, 1.48); g.add(hWheel);
  // Rear vermilion buffer beam + circular buffers + coupling hook
  box(2.12, 0.56, 0.20, RED, g, 0, 0.85, -1.78);
  for (const s of [-1, 1]) {
    cyl(0.08, 0.26, STEEL, g, s * 0.70, 0.85, -1.92, 'z', 8);
    cyl(0.16, 0.05, STEEL, g, s * 0.70, 0.85, -2.06, 'z', 10);
  }
  // NER numberplate large on each side o' t' tender
  const plate = nerPlate();
  if (plate) for (const s of [-1, 1]) {
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), plate);
    badge.position.set(s * 1.06, 1.5, 0);
    badge.rotation.y = s * Math.PI / 2;
    g.add(badge);
  }
  // Authentic 6-wheel (3-axle) Victorian NER tender with outside axleboxes & leaf-spring hangers
  const wheels = [];
  for (const s of [-1, 1]) {
    for (const wz of [1.10, 0.0, -1.10]) {
      wheels.push(driver(0.45, IRON, g, s * 1.00, 0.45, wz));
      box(0.14, 0.24, 0.24, IRON, g, s * 1.09, 0.46, wz);          // outside axlebox
      box(0.08, 0.08, 0.62, STEEL, g, s * 1.09, 0.68, wz);         // leaf spring
    }
  }
  return { group: g, wheels, length: 3.6, halfWidth: 1.14, height: 2.68 };
}

// A proper open coach: carmine/cream livery outside, but a honey-veneer
// saloon within — big glazed lights tha can actually see t' moor through,
// blue moquette seats in facing pairs, luggage racks an' a pale barrel roof.
function buildCarriage() {
  const g = new THREE.Group();
  const W = 2.4, L = 7.2, HALF = W / 2;

  // glazing: crystal-clear low-tint panes so the snowy Yorkshire moors shine through unobstructed!
  const glassMat = new THREE.MeshLambertMaterial({ color: GLASS, transparent: true, depthWrite: false, opacity: 0.06, side: THREE.DoubleSide });
  const pane = (w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassMat);
    m.position.set(x, y, z); m.name = 'window'; m.userData.glass = true; g.add(m); return m;
  };

  // underframe an' a maroon carpet
  box(W, 0.22, L, IRON, g, 0, 1.0, 0);
  box(W - 0.14, 0.05, L - 0.14, CARPET, g, 0, 1.15, 0);

  // three grand panoramic picture-window bays down t' coach — tall & clear for moorland views
  const bayZ = [-2.2, 0, 2.2];                 // window + table centres
  const pillarZ = [-3.35, -1.1, 1.1, 3.35];    // mullions on t' seat-back lines
  const winBot = 1.58, winTop = 2.62;          // tall panoramic light straddling eye level (2.2)
  const topY = 2.74;                           // wee toplights above

  for (const s of [-1, 1]) {
    const wx = s * HALF;
    box(0.08, 0.48, L, CARMINE, g, wx, 1.34, 0);              // carmine dado (outside)
    box(0.05, 0.44, L, WOOD, g, s * (HALF - 0.07), 1.34, 0);  // wood dado (inside)
    box(0.10, 0.08, L, BRASS, g, wx, 1.56, 0);                // waist beading
    box(0.08, 0.24, L, CARMINE, g, wx, 2.90, 0);              // crimson cantrail (NER single-tone)
    box(0.05, 0.20, L, WOOD, g, s * (HALF - 0.06), 2.88, 0);  // wood cant rail (inside)
    for (const pz of pillarZ) {                               // pillars: carmine out, wood in
      box(0.09, 1.2, 0.16, CARMINE, g, wx, 2.16, pz);
      box(0.06, 1.16, 0.13, WOOD, g, s * (HALF - 0.05), 2.16, pz);
    }
    for (let i = 0; i < bayZ.length; i++) {                   // a main light an' a toplight per bay
      const z = bayZ[i];
      const wWin = (i === 0 || i === bayZ.length - 1) ? 1.9 : 2.0;
      pane(0.05, winTop - winBot, wWin, s * (HALF - 0.04), (winTop + winBot) / 2, z);
      box(0.06, 0.05, wWin, WOODDK, g, s * (HALF - 0.05), winTop + 0.05, z); // transom
      pane(0.05, 0.22, wWin, s * (HALF - 0.04), topY, z);
    }
    // aluminium luggage rack — unlit constant shade so it reads even as it
    // catches no lamp on its underside; slim, hugging t' wall over t' lights
    const rackMat = new THREE.MeshBasicMaterial({ color: RACK });
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, L - 0.6), rackMat);
    rack.position.set(s * (HALF - 0.24), 2.6, 0); rack.rotation.z = s * 0.14; g.add(rack);
    for (const bz of [-2.4, -0.8, 0.8, 2.4]) {
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 6), rackMat);
      br.rotation.z = Math.PI / 2; br.position.set(s * (HALF - 0.22), 2.64, bz); g.add(br);
    }
  }

  // ends: carmine out, wood within, wi' a glazed door through to t' next coach
  for (const ze of [-1, 1]) {
    const z = ze * L / 2;
    box(W, 1.9, 0.12, CARMINE, g, 0, 1.95, z);
    box(W - 0.1, 1.7, 0.06, WOOD, g, 0, 1.85, z - ze * 0.08);
    box(0.86, 1.5, 0.05, ENDDOOR, g, 0, 1.85, z - ze * 0.12);
    pane(0.5, 0.5, 0.04, 0, 2.3, z - ze * 0.14);
  }

  // roof: dark barrel outside, a pale cream ceiling within
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, L + 0.25, 14, 1, false, Math.PI * 0.65, Math.PI * 0.7),
    new THREE.MeshLambertMaterial({ color: ROOF }));
  roof.rotation.x = Math.PI / 2; roof.position.set(0, 2.6, 0); g.add(roof);
  // cream ceiling: a shallow barrel whose haunches come down to t' cant rail an'
  // run t' full length, so no gap to t' sky shows at t' eaves or t' ends
  const ceil = new THREE.Mesh(new THREE.CylinderGeometry(1.40, 1.40, L + 0.1, 16, 1, false, Math.PI * 0.695, Math.PI * 0.61),
    new THREE.MeshLambertMaterial({ color: CEIL, side: THREE.DoubleSide }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 2.05, 0); g.add(ceil);
  for (const cz of [-2.2, -1.1, 0, 1.1, 2.2]) {              // round vents + glowing oil ceiling globes
    cyl(0.11, 0.04, 0x4a4a50, g, 0, 3.0, cz, 'y', 10);
    cyl(0.075, 0.07, 0xfff2cf, g, 0, 2.95, cz + 0.55, 'y', 8, lampGlowMat());
  }
  // a warm glow within, so t' saloon reads bright an' airy under t' roof
  for (const lz of [-2.4, 0, 2.4]) {
    const lamp = new THREE.PointLight(0xfff1d6, 0.95, 12, 1.2);
    lamp.position.set(0, 2.95, lz); g.add(lamp);
  }

  // seating: blue moquette facing pairs wi' wood backs, ends an' a window table
  const wheels = [];
  const benchAt = (x, z, face) => {
    box(0.82, 0.16, 0.74, MOQUETTE, g, x, 1.5, z);           // cushion
    box(0.82, 0.10, 0.74, MOQDK, g, x, 1.41, z);             // cushion shade
    const bz = z - face * 0.33;
    box(0.82, 0.62, 0.12, MOQUETTE, g, x, 1.78, bz);         // back
    box(0.86, 0.10, 0.16, WOODDK, g, x, 2.10, bz);           // wood capping
    for (const ex of [-0.42, 0.42]) box(0.07, 0.66, 0.78, WOODDK, g, x + ex, 1.72, z); // ends
  };
  for (const zc of bayZ) {
    for (const sx of [-1, 1]) {
      const x = sx * 0.66;
      benchAt(x, zc - 0.85, 1);   // faces forrard
      benchAt(x, zc + 0.85, -1);  // faces back
      box(0.62, 0.06, 0.95, WOODDK, g, sx * 0.82, 1.52, zc);  // table at t' window
      box(0.07, 0.4, 0.10, 0x3a3a40, g, sx * 0.82, 1.30, zc); // table leg
    }
  }

  // Raised Victorian Clerestory roof monitor + torpedo ventilators along the crown
  box(1.06, 0.24, L - 0.5, CARMINE, g, 0, 3.36, 0);
  box(1.18, 0.08, L - 0.35, ROOF, g, 0, 3.50, 0);
  for (const s of [-1, 1]) {
    for (const cz of [-2.2, -0.75, 0.75, 2.2]) {
      const cl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 1.1), lampGlowMat());
      cl.position.set(s * 0.54, 3.36, cz); g.add(cl);
    }
  }
  for (const vz of [-2.4, -0.8, 0.8, 2.4]) {
    cyl(0.06, 0.10, 0x3a3a40, g, 0, 3.58, vz, 'y', 8);
    cyl(0.11, 0.06, 0x2c2c32, g, 0, 3.65, vz, 'y', 10);
  }
  // Full-length wooden passenger footboards, brass door commode handles, underframe vacuum cylinder,
  // Fox bogies with axleboxes & concertina gangway bellows at both ends!
  for (const s of [-1, 1]) {
    box(0.24, 0.06, L - 0.2, WOODDK, g, s * (HALF + 0.12), 0.76, 0); // full-length footboard
    for (const pz of pillarZ) cyl(0.018, 0.36, BRASS, g, s * (HALF + 0.05), 1.92, pz, 'y', 6, brassMat());
  }
  cyl(0.24, 0.85, IRON, g, 0.2, 0.72, 0, 'z', 10); // underframe vacuum brake cylinder
  for (const ze of [-1, 1]) {
    box(0.86, 1.56, 0.24, 0x262426, g, 0, 1.88, ze * (L / 2 + 0.14)); // concertina gangway bellows
    box(W - 0.08, 0.30, 0.14, RED, g, 0, 0.86, ze * (L / 2 + 0.06));
    for (const s of [-1, 1]) {
      cyl(0.07, 0.24, STEEL, g, s * 0.72, 0.86, ze * (L / 2 + 0.18), 'z', 8);
      cyl(0.14, 0.04, STEEL, g, s * 0.72, 0.86, ze * (L / 2 + 0.30), 'z', 10);
    }
  }
  // bogies: four spoked wheels + outside axleboxes at each end
  for (const ze of [2.6, -2.6]) {
    box(1.65, 0.30, 1.45, IRON, g, 0, 0.50, ze);
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      const wz = ze + 0.45 - i * 0.9;
      wheels.push(driver(0.34, IRON, g, s * 1.0, 0.34, wz));
      box(0.12, 0.20, 0.20, IRON, g, s * 1.08, 0.36, wz);
    }
  }

  // NER crest on each side, low on t' crimson waist
  const em = nerEmblem();
  if (em) for (const s of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), em);
    b.position.set(s * (HALF + 0.02), 1.4, 0);
    b.rotation.y = s * Math.PI / 2;
    g.add(b);
  }
  // seat anchor: seat 0 of the shared plan in trainSeats.js, at a rider's eye height
  const seat = new THREE.Vector3(0.55, 2.2, -0.85);
  return { group: g, wheels, seat, length: 7.6, halfWidth: 1.29, height: 3.08 };
}

// An open 2-axle goods wagon: planked wooden body on iron solebars, carrying a heap
// of moor mineral wi' a crate or two roped on. Two ride the tail of every rake for
// the freight traffic (ironstone, jet, coal an' such).
function buildWagon() {
  const g = new THREE.Group();
  const W = 2.2, L = 5.0, PLANK = 0x6e4622, CAP = 0x8a5e30, ORE = 0x4a3a2e, CRATE = 0x7a5e40;
  box(W, 0.34, L, IRON, g, 0, 0.6, 0);                              // iron solebars / underframe
  box(W, 0.92, 0.14, PLANK, g, 0, 1.18, L / 2 - 0.07);             // end walls
  box(W, 0.92, 0.14, PLANK, g, 0, 1.18, -(L / 2 - 0.07));
  box(0.14, 0.92, L, PLANK, g, W / 2 - 0.07, 1.18, 0);            // side walls
  box(0.14, 0.92, L, PLANK, g, -(W / 2 - 0.07), 1.18, 0);
  for (const ze of [1, -1]) box(W, 0.09, 0.18, CAP, g, 0, 1.68, ze * (L / 2 - 0.07)); // capping rails
  for (const s of [-1, 1]) box(0.18, 0.09, L, CAP, g, s * (W / 2 - 0.07), 1.68, 0);
  box(W - 0.5, 0.5, L - 0.7, ORE, g, 0, 1.28, 0);                  // mineral load, heaped below the rim
  box(0.8, 0.5, 0.8, CRATE, g, 0.25, 1.55, 0.6);                   // a crate or two on top
  box(0.62, 0.42, 0.62, CRATE, g, -0.4, 1.5, -0.7);
  for (const ze of [1, -1]) {                                       // buffer beams + circular buffers, both ends
    box(W - 0.08, 0.46, 0.16, RED, g, 0, 0.86, ze * (L / 2 + 0.03));
    for (const s of [-1, 1]) {
      cyl(0.07, 0.24, STEEL, g, s * 0.62, 0.86, ze * (L / 2 + 0.14), 'z', 8);
      cyl(0.14, 0.04, STEEL, g, s * 0.62, 0.86, ze * (L / 2 + 0.26), 'z', 10);
    }
  }
  // Iron side-strapping knees, W-iron axlebox guards, leaf springs & steel side-lever handbrake!
  for (const s of [-1, 1]) {
    for (const kz of [-1.8, -0.6, 0.6, 1.8]) box(0.05, 0.94, 0.08, IRON, g, s * (W / 2 + 0.01), 1.18, kz);
    box(0.05, 0.07, 1.45, STEEL, g, s * (W / 2 + 0.04), 0.54, -0.45); // side handbrake lever
  }
  const wheels = [];
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    const wz = 0.9 - i * 1.8;
    wheels.push(driver(0.4, IRON, g, s * 0.95, 0.4, wz));
    box(0.12, 0.22, 0.22, IRON, g, s * 1.04, 0.42, wz);
    box(0.06, 0.07, 0.58, STEEL, g, s * 1.04, 0.62, wz);
  }
  // Glowing red Victorian guard's tail-lamp mounted on rear buffer beam
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2820 });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.14), tailMat);
  tail.position.set(0.55, 1.24, -(L / 2 + 0.08)); g.add(tail);
  return { group: g, wheels, length: 5.3, halfWidth: 1.12, height: 2.14 };
}

// Don't stack trailing freight bodies on the same clamped end sample at a terminus.
export function partOnTrack(part, chainage, length) {
  const half = part.length / 2;
  return part.offset >= -COACH_BACK[1] || (chainage >= half && chainage <= length - half);
}

// T' whole rake as articulated parts. Each part carries a chainage offset
// frae t' schedule position; t' game poses each at its own spot on t' spline
// so she bends honestly through t' curves.
export function buildTrain() {
  const loco = buildLoco();
  const tender = buildTender();
  const carriage = buildCarriage();
  const carriage2 = buildCarriage();
  const wagon1 = buildWagon();
  const wagon2 = buildWagon();
  return {
    parts: [
      { ...loco, offset: 0 },        // schedule chainage = loco centre
      { ...tender, offset: -5.3 },
      { ...carriage, offset: -COACH_BACK[0] },
      { ...carriage2, offset: -COACH_BACK[1] }, // a second coach on the rake
      { ...wagon1, offset: -25.7 },    // two goods wagons on the tail for the freight
      { ...wagon2, offset: -31.2 },
    ],
    funnel: loco.funnel,
    seat: carriage.seat,
    loco, tender, carriage,
    coaches: [carriage, carriage2], // indexed by a seat's `coach` (trainSeats.js)
  };
}

export function disposeTrain(train) {
  const shared = new Set([_brassMat, _ironSheenMat, _lampGlowMat, _fireboxMat, _nerMat, _nerPlate]);
  for (const part of train.parts) disposeModel(part.group, shared);
}
