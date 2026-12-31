import { softContext } from '../softCanvas.js';
import { anchorDetail } from '../facadeDetails.js';
import { litWindowTexture } from '../sash.js';
// festivals/christmas.js — the Christmas (Christmastide) dressing for the moor.
// Moved verbatim from the old festiveLayer.build(): one decorated fir per
// village (with carol singers), door wreaths, candlelit window glow, holly
// sprigs, and hopping robins. NO snowmen (the host owns those) and NO gating
// in here — SeasonalLayer only calls this inside the Christmastide window,
// so the whole module is the festive dressing itself.
//
// Period-accurate c.1900 refit (Slice 4):
//   • The parish fir is re-sited to the chapel forecourt (not the village green)
//     — the church was the custodian of the communal tree, not the market square.
//   • No present-pile under the public tree (an anachronism; gifts were given
//     indoors on Twelfth Night, not piled publicly under a parish tree).
//   • Parlour-window trees in farmhouses + a sparse subset of cottages — the
//     domestic tree lived behind glass, lit candles glowing out into the night.
//   • The chapel is decked with holly/ivy swags along the front (z0) wall,
//     reflecting the church's actual custom of dressing with evergreen boughs.
import * as THREE from 'three';
import { hash2i } from '../noise.js';
import { B, TILE } from '../defs.js';
import { addBillboard, addWindowGlow, isOpenGround, makeLanternString, nearbyBuildingPairs } from '../festivalKit.js';

const RADIUS = 48;

// 'Fine' window pane: warmer + brighter so the ACES/bloom stack catches it.
// Plain keeps addWindowGlow's stock amber untouched.
const FINE_PANE = { color: 0xffbe55, opacity: 0.92 };

// ctx = { scene, world, gen, cx, cz, season, snowAccum, objects, lit, robins, fx, fine }
export function buildChristmas(ctx) {
  const { scene, world, gen, cx, cz, objects, lit, robins } = ctx;
  const fine = !!ctx.fine;
  const fx = ctx.fx || [];

  // Winter firs — one per village, whole festive season (no deep-snow gate)
  for (const v of (gen.geo.villages || [])) {
    if (Math.abs(v.x - cx) > RADIUS || Math.abs(v.z - cz) > RADIUS) continue;
    const blds = townBuildingsOf(gen, v);
    const fp = chapelFirPlacement(world, v, blds);
    if (fp) {
      v._christmasFir = { x: fp.x + 0.5, z: fp.z + 0.5 };
      const g = buildFir(fine);
      g.position.set(fp.x + 0.5, gen.height(fp.x, fp.z) + 1, fp.z + 0.5);
      scene.add(g);
      objects.push(g);
      g.traverse(c => { if (c.isMesh && c.userData.flicker) lit.push(c); });

      // -- 'Fine': the tree candles actually GLIMMER — the unlit candle/star
      // materials pulse above white so the bloom catches each waver. One fx
      // callback per fir; the materials are per-fir so teardown disposes them.
      if (fine) {
        const glims = [];
        g.traverse(c => {
          if (c.isMesh && c.material && c.material.userData && c.material.userData.glimmer &&
              glims.indexOf(c.material) < 0) glims.push(c.material);
        });
        const bases = glims.map(m => m.color.clone());
        fx.push(t => {
          for (let i = 0; i < glims.length; i++) {
            // candlelight waver: 1.1×..1.8× base — over the bloom threshold at the peaks
            const k = 1.1 + 0.35 * (1 + Math.sin(t * 4.3 + i * 2.1)) * (0.7 + 0.3 * Math.sin(t * 9.7 + i));
            glims[i].color.copy(bases[i]).multiplyScalar(k);
          }
        });
      }

      // -- 'Fine': LANTERN STRINGS — catenaries of warm emissive lanterns strung
      // between the buildings round the parish tree, swaying gently. Up to 3
      // strings per village, ≤9 lanterns each (pooled meshes, no per-frame alloc).
      if (fine) {
        const pairs = nearbyBuildingPairs({ ...v, buildings: blds }, fp.x, fp.z, 3, 18);
        for (let pi = 0; pi < pairs.length; pi++) {
          const [a, b] = pairs[pi];
          const ax = (a.x0 + a.x1) / 2, az = (a.z0 + a.z1) / 2;
          const bx = (b.x0 + b.x1) / 2, bz = (b.z0 + b.z1) / 2;
          const p0 = { x: ax + 0.5, y: gen.height(Math.round(ax), Math.round(az)) + 3.6, z: az + 0.5 };
          const p1 = { x: bx + 0.5, y: gen.height(Math.round(bx), Math.round(bz)) + 3.6, z: bz + 0.5 };
          if (Math.hypot(p1.x - p0.x, p1.z - p0.z) < 3) continue; // same stoop — skip
          const str = makeLanternString(p0, p1, { seed: pi * 0.37 });
          scene.add(str);
          objects.push(str);
          fx.push(t => str.swayTick(t));
        }
      }

      // -- carol singers: 4 Victorian children clustered tightly to one side of the
      // fir, clear of the foliage footprint (base tier hw=3, so ≥4 blocks
      // off trunk). Lead singer holds a warm glowing brass storm lantern!
      const carolOffsets = [
        { dx: -0.45, dz: 4.2 },
        { dx:  0.45, dz: 4.2 },
        { dx: -0.40, dz: 4.95 },
        { dx:  0.40, dz: 4.95 },
      ];
      for (let ci = 0; ci < carolOffsets.length; ci++) {
        const { dx, dz } = carolOffsets[ci];
        const cx2 = fp.x + dx;
        const cz2 = fp.z + dz;
        const rcx = Math.round(cx2), rcz = Math.round(cz2);
        if (!clearOfBuildings(v, rcx, rcz, 1, blds)) continue;
        if (gen.geo.railInfo && gen.geo.railInfo(rcx, rcz)?.d < 3.5) continue;
        const cy  = gen.height(rcx, rcz) + 1;
        if (world.getBlock(rcx, cy, rcz) !== B.AIR) continue;
        const carol = buildCaroller(ci, fine);
        // Face toward the fir centre
        carol.rotation.y = Math.atan2(fp.x - cx2, fp.z - cz2);
        carol.position.set(cx2 + 0.5, cy, cz2 + 0.5);
        scene.add(carol);
        objects.push(carol);
        carol.traverse(c => { if (c.isMesh && c.userData.flicker) lit.push(c); });
        if (fine) {
          const baseY = carol.rotation.y;
          fx.push(t => {
            carol.rotation.z = Math.sin(t * 2.1 + ci * 1.4) * 0.045;
            carol.rotation.y = baseY + Math.sin(t * 1.2 + ci * 0.9) * 0.06;
            if (carol.userData.breath) {
              const p = (t * 0.45 + ci * 0.37) % 1;
              carol.userData.breath.position.y = 0.72 + p * 0.42;
              carol.userData.breath.position.z = 0.16 + p * 0.22;
              const s = 0.5 + p * 1.1;
              carol.userData.breath.scale.setScalar(s);
              carol.userData.breath.material.opacity = Math.sin(p * Math.PI) * 0.34;
            }
          });
        }
      }

      // -- Cast-iron Victorian street braziers flanking the parish fir --
      for (const side of [-1, 1]) {
        const bx = fp.x + side * 4;
        const bz = fp.z + 2;
        if (!clearOfBuildings(v, bx, bz, 2, blds)) continue;
        if (gen.geo.railInfo && gen.geo.railInfo(bx, bz)?.d < 4) continue;
        const by = gen.height(bx, bz) + 1;
        if (world.getBlock(bx, by, bz) !== B.AIR) continue;
        const brazier = buildBrazier(fine, side * 1.7);
        brazier.position.set(bx + 0.5, by, bz + 0.5);
        scene.add(brazier);
        objects.push(brazier);
        brazier.traverse(c => { if (c.isMesh && c.userData.flicker) lit.push(c); });
        if (fine && brazier.userData.tick) fx.push(brazier.userData.tick);
      }
    }
  }

  // -- Railway Station Christmastide Dressing (Victorian gas lamps, garlands, chestnut brazier) --
  const stationList = (gen.geo.stations || []).concat(...(gen.geo._lines || []).map(l => l.stops || []));
  const seenSt = new Set();
  for (const st of stationList) {
    if (!st || !Number.isFinite(st.x) || !Number.isFinite(st.z)) continue;
    const sk = `${Math.round(st.x)},${Math.round(st.z)}`;
    if (seenSt.has(sk)) continue;
    seenSt.add(sk);
    if (Math.abs(st.x - cx) > RADIUS + 12 || Math.abs(st.z - cz) > RADIUS + 12) continue;
    dressStation(scene, objects, lit, fx, gen, st, fine, world.christmasSafeMode && st.name === 'Whitby');
  }

  // -- Door wreaths on cottages (whole festive season, no deep-snow gate) --
  // -- Parlour-window trees on farmhouses + sparse cottages                --
  // -- Church greenery (holly swags) on the chapel front wall              --
  for (const v of (gen.geo.villages || [])) {
    if (Math.abs(v.x - cx) > RADIUS || Math.abs(v.z - cz) > RADIUS) continue;
    for (const b of townBuildingsOf(gen, v)) {
      const midX = Math.floor((b.x0 + b.x1) / 2);

      // ---- church / chapel: holly/ivy greenery swags along front wall ----
      if (b.type === 'chapel' || b.type === 'church') {
        deckChapel(scene, objects, b, midX, gen);
        continue; // no wreath or generic window-glow on the chapel
      }

      // ---- door wreaths (cottage / shop / pub) ----
      if (b.type !== 'cottage' && b.type !== 'shop' && b.type !== 'pub' && b.type !== 'farmhouse') continue;

      // Wreath + frosted eaves icicles & festive door garland on cottages/shops/pubs
      if (b.type !== 'farmhouse') {
        const doorX = midX + 0.5;
        const doorZ = b.z0;
        const doorY = (b.g ?? gen.height(midX, doorZ)) + 2; // head height above ground
        addBillboard(scene, objects, TILE.WREATH, doorX, doorY, doorZ - 0.15, 0);
        anchorDetail(objects.at(-1), midX, doorY + 1, doorZ, false);
        if (fine) addEaveIcicles(scene, objects, b, gen.height(midX, doorZ) + 4.05);
      }

      // -- Candlelit window glow (Victorian: unlit warm MeshBasicMaterial) --
      // Mirror the worldgen window rule from stampBuildingColumn:
      //   perimeter cells, not corner, not doorway, (x+z)%3===0 → B.WINDOW at g+2
      // Each qualifying cell gets a warm quad facing outward from the wall.
      const g = b.g ?? gen.height(midX, Math.floor((b.z0 + b.z1) / 2));
      const glowY = g + 2.5; // centred on the window block (g+2, height 1)
      for (let wx = b.x0; wx <= b.x1; wx++) {
        for (let wz = b.z0; wz <= b.z1; wz++) {
          const onPerim = wx === b.x0 || wx === b.x1 || wz === b.z0 || wz === b.z1;
          if (!onPerim) continue;
          const corner = (wx === b.x0 || wx === b.x1) && (wz === b.z0 || wz === b.z1);
          if (corner) continue;
          // doorway: south wall (z===b.z0), centre x
          const isDoor = (wz === b.z0) && (wx === midX);
          if (isDoor) continue;
          if ((wx + wz) % 3 !== 0) continue;

          // Determine which wall this perimeter cell is on → outward yaw + offset
          // yaw=0 faces south (-z), yaw=π faces north (+z),
          // yaw=π/2 faces west (-x), yaw=-π/2 / 3π/2 faces east (+x)
          let glowX, glowZ, yaw;
          if (wz === b.z0) {
            // south wall — face outward (south = -z direction, yaw=0)
            glowX = wx + 0.5;
            glowZ = wz - 0.05;
            yaw   = 0;
          } else if (wz === b.z1) {
            // north wall — face outward (north = +z direction, yaw=π)
            glowX = wx + 0.5;
            glowZ = wz + 1.05;
            yaw   = Math.PI;
          } else if (wx === b.x0) {
            // west wall — face outward (west = -x direction, yaw=π/2)
            glowX = wx - 0.05;
            glowZ = wz + 0.5;
            yaw   = Math.PI / 2;
          } else {
            // east wall — face outward (east = +x direction, yaw=-π/2)
            glowX = wx + 1.05;
            glowZ = wz + 0.5;
            yaw   = -Math.PI / 2;
          }
          addWindowGlow(scene, objects, glowX, glowY, glowZ, yaw, { ...(fine ? FINE_PANE : {}), map: litWindowTexture() });
          const pane = objects.at(-1);
          anchorDetail(pane, wx, g+2, wz);
          ctx.panes?.add(pane.userData.wall.key);
        }
      }

      // -- Parlour-window tree: farmhouse (always) + ~1-2 cottages per village --
      // The domestic tree lived in the best parlour, small + lit, visible through
      // the front window. Placed just inside the south (z0) wall at window height.
      const wantsParlourTree = b.type === 'farmhouse' ||
        (b.type === 'cottage' && hash2i(b.x0, b.z0, gen.geo.seed ^ 0xc7d3) < 0.18);
      if (wantsParlourTree) {
        addParlourTree(scene, objects, lit, b, g, fine);
      }
    }
  }

  // -- Robins & holly sprigs on village greens (whole festive season) --
  // Robins are now 3D hopping bird groups (not billboards). Holly stays billboard.
  for (const v of (gen.geo.villages || [])) {
    if (Math.abs(v.x - cx) > RADIUS || Math.abs(v.z - cz) > RADIUS) continue;
    let hollyCount = 0, robinCount = 0;
    for (let r = 2; r < 16 && (hollyCount < 5 || robinCount < 4); r++) {
      for (let a = 0; a < 12; a++) {
        const x = v.x + Math.round(r * Math.cos((a / 12) * Math.PI * 2));
        const z = v.z + Math.round(r * Math.sin((a / 12) * Math.PI * 2));
        const col = gen.geo.villageColumn(x, z);
        if (!isOpenGround(world, v, x, z, col)) continue;   // green/closes in the stylised world; any open ground in the real moor
        const sy = gen.height(x, z);
        // deterministic sparse gate — different offsets for holly vs robin
        const hval = hash2i(x, z, gen.geo.seed ^ 0xb4c7);
        if (hollyCount < 5 && hval < 0.22) {
          const yaw = hash2i(x, z, 0x4f3a) * Math.PI * 2;
          addBillboard(scene, objects, TILE.HOLLY_SPRIG, x + 0.5, sy + 1, z + 0.5, yaw);
          hollyCount++;
        } else if (robinCount < 4 && hval > 0.78 && hval < 0.92) {
          const yaw = hash2i(x, z, 0x9e2b) * Math.PI * 2;
          const groundY = sy + 1;
          const robin = buildRobin();
          robin.rotation.y = yaw;
          robin.position.set(x + 0.5, groundY, z + 0.5);
          robin.userData.groundY = groundY;
          robin.userData.hopPhase = robinCount * 1.3 + r * 0.4; // vary per bird
          scene.add(robin);
          objects.push(robin);
          robins.push(robin);
          robinCount++;
        }
      }
    }
  }
}

// The fir's base tier is hw=3 (see the carol-singer comment in buildChristmas),
// so a valid site needs every cell within FIR_CLEAR of the trunk clear of ALL
// building footprints — the old single-cell check let the canopy wedge into a
// snicket between two walls (James's screenshot, 2026-07-03).
function townBuildingsOf(gen, v) {
  if (v && v.buildings && v.buildings.length) return v.buildings;
  if (gen && gen.geo && typeof gen.geo._townBuildings === 'function') return gen.geo._townBuildings(v) || [];
  return [];
}

const FIR_CLEAR = 5;
function clearOfBuildings(v, x, z, r = FIR_CLEAR, buildings = null) {
  const blds = buildings || v.buildings || [];
  return !blds.some(b =>
    x >= b.x0 - r && x <= b.x1 + r && z >= b.z0 - r && z <= b.z1 + r);
}

// Strict collision-free footprint check for the 5-block-wide sculpted Christmas spruce:
// guarantees generous clearance from every village/farm building, railway track & platform,
// water, and existing solid blocks (walls, station houses, trees) across ALL villages!
function isFirFootprintClear(world, gen, v, x, z, blds) {
  if (!clearOfBuildings(v, x, z, FIR_CLEAR, blds)) return false;
  const geo = gen.geo;
  if (geo.nearTownBuilding && geo.nearTownBuilding(x, z, FIR_CLEAR)) return false;
  if (geo.railInfo) {
    const ri = geo.railInfo(x, z);
    if (ri && ri.d < 6.5) return false;
  }
  if (geo.riverWaterLevel && geo.riverWaterLevel(x, z) != null) return false;
  const sy = gen.height(x, z);
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const hy = gen.height(x + dx, z + dz);
      if (Math.abs(hy - sy) > 2) return false; // avoid steep cliff edges
      if (world.getBlock(x + dx, hy + 1, z + dz) !== B.AIR) return false;
      if (world.getBlock(x + dx, hy + 2, z + dz) !== B.AIR) return false;
    }
  }
  return true;
}

// Re-site the parish fir to the church/chapel forecourt (south / z0 face).
// Scans candidate cells south of the church/chapel front, picks the first open-ground
// cell whose WHOLE canopy footprint clears every building, station & rail.
function chapelFirPlacement(world, v, buildings = null) {
  const gen = world.gen;
  const blds = buildings || townBuildingsOf(gen, v);
  const chapel = blds.find(b => b.type === 'church' || b.type === 'chapel');
  if (chapel) {
    const centreX = Math.floor((chapel.x0 + chapel.x1) / 2);
    for (let dz = FIR_CLEAR; dz <= FIR_CLEAR + 7; dz++) {
      for (let dx = -5; dx <= 5; dx++) {
        const x = centreX + dx;
        const z = chapel.z0 - dz;
        if (isFirFootprintClear(world, gen, v, x, z, blds)) return { x, z };
      }
    }
  }
  return firPlacement(world, v, blds);
}

function firPlacement(world, v, buildings = null) {
  const gen = world.gen;
  const blds = buildings || townBuildingsOf(gen, v);
  const isPreferred = kind => kind === 'green' || kind === 'closes' || kind === 'path';
  const isOpen = (x, z, col) => {
    if (col && (col.kind === 'building' || col.kind === 'farm')) return false;
    if (!col && !isOpenGround(world, v, x, z, col)) return false;
    return isFirFootprintClear(world, gen, v, x, z, blds);
  };
  const maxR = Math.max(18, Math.round((v.radius || 14) + 6));
  for (let r = 5; r <= maxR; r++) {
    for (let ai = 0; ai < 16; ai++) {
      const angle = (ai / 16) * Math.PI * 2;
      const x = v.x + Math.round(r * Math.cos(angle));
      const z = v.z + Math.round(r * Math.sin(angle));
      if (x === v.x && z === v.z) continue;
      const col = gen.geo.villageColumn(x, z);
      if (!col || !isPreferred(col.kind)) continue;
      if (!isOpen(x, z, col)) continue;
      return { x, z };
    }
  }
  for (let r = 5; r <= maxR; r++) {
    for (let ai = 0; ai < 16; ai++) {
      const angle = (ai / 16) * Math.PI * 2;
      const x = v.x + Math.round(r * Math.cos(angle));
      const z = v.z + Math.round(r * Math.sin(angle));
      if (x === v.x && z === v.z) continue;
      const col = gen.geo.villageColumn(x, z);
      if (!isOpen(x, z, col)) continue;
      return { x, z };
    }
  }
  return null;
}

// Place holly/ivy greenery swags along the chapel's front (south, z0) wall.
// Several HOLLY_SPRIG billboards at head height across the front face, plus
// one centred over the door arch — period church would dress with evergreen
// boughs hung from the eaves and the porch, not a tree.
function deckChapel(scene, objects, b, midX, gen) {
  const wallY = gen.height(midX, b.z0) + 2.4; // slightly above head height — eave level
  const doorY = gen.height(midX, b.z0) + 2.8; // a touch higher over the door arch

  // One sprig every 2 blocks across the south face (not corner cells)
  for (let wx = b.x0 + 1; wx <= b.x1 - 1; wx += 2) {
    const yaw = hash2i(wx, b.z0, 0xd3c9) * Math.PI * 2;
    addBillboard(scene, objects, TILE.HOLLY_SPRIG, wx + 0.5, wallY, b.z0 - 0.1, yaw);
  }

  // Extra sprig centred over the door — slightly higher (porch arch)
  const doorYaw = hash2i(midX, b.z0, 0xa7f1) * Math.PI * 2;
  addBillboard(scene, objects, TILE.HOLLY_SPRIG, midX + 0.5, doorY, b.z0 - 0.1, doorYaw);
}

// Build a small lit parlour-window tree Group, placed just inside the south
// (z0) face of the building at window height, with a warm glow quad in front
// of it. The tree is a miniature stepped conifer (~1 block tall, 3 layers of
// green MeshLambertMaterial boxes + a tiny warm cap) — the parlour tree lived
// inside and was small enough to fit on a side-table. The glow reads from
// outside as a lit, ornamented tree silhouette behind glass.
function addParlourTree(scene, objects, lit, b, groundY, fine = false) {
  // Position: just inside the south wall (z = b.z0 + 0.6) at window height (groundY + 2)
  // Centred on the building's x (the main front window bay).
  const door = Math.floor((b.x0+b.x1)/2);
  let wx = b.x0+1;
  while (wx < b.x1 && (wx === door || (wx+b.z0)%3 !== 0)) wx++;
  if (wx >= b.x1) return;
  const midX = wx + .5;
  const treeZ = b.z0 + 1.32;
  const treeY = groundY + 2;   // window-sill height — sits on the table, in the window

  const treeGroup = new THREE.Group();

  const matLeaf  = new THREE.MeshLambertMaterial({ color: 0x225132 }); // deep spruce green
  const matStar  = new THREE.MeshBasicMaterial({ color: 0xfff2b0 });   // pale gold, unlit (flickers)
  const matCandle = new THREE.MeshBasicMaterial({ color: 0xffdf8a });

  // Three tapered spruce whorls + tiny glowing candles — unmistakable tree silhouette behind glass.
  const layers = [
    { yOff: 0.22, r: 0.30, h: 0.34 },
    { yOff: 0.50, r: 0.23, h: 0.30 },
    { yOff: 0.76, r: 0.15, h: 0.28 },
  ];
  for (let li = 0; li < layers.length; li++) {
    const { yOff, r, h } = layers[li];
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), matLeaf);
    m.position.set(0, yOff, 0);
    m.rotation.y = li * 0.45;
    treeGroup.add(m);
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.SphereGeometry(0.032, 5, 4), matCandle);
      c.position.set(s * r * 0.72, yOff - 0.04, -r * 0.45);
      c.userData.flicker = true;
      treeGroup.add(c);
    }
  }

  // Tiny star at the top — tagged flicker so the SeasonalLayer animates it
  const starGeo = new THREE.OctahedronGeometry(0.075);
  const star = new THREE.Mesh(starGeo, matStar);
  star.position.set(0, 1.10, 0);
  star.userData.flicker = true;
  treeGroup.add(star);

  treeGroup.position.set(midX, treeY, treeZ);
  scene.add(treeGroup);
  objects.push(treeGroup);
  treeGroup.traverse(c => { if (c.isMesh && c.userData.flicker) lit.push(c); });

  anchorDetail(treeGroup, wx, treeY, b.z0);
}

// Build a rich Victorian child caroller figure Group, feet at y=0, height ≈1.15.
// Includes wool coat, fur trim, knitted scarf + hanging tail, mittens, top hat/bonnet,
// open cream/crimson carol hymnal, and (for the lead singer) a glowing brass storm lantern!
function buildCaroller(i, fine = false) {
  const g = new THREE.Group();

  const coatColor  = [0x9e2a2b, 0x265c42, 0x24427a, 0x6b3d8f][i % 4];
  const scarfColor = [0xd4a438, 0xb83232, 0xe8e0cc, 0x2f7a56][i % 4];
  const matCoat   = new THREE.MeshLambertMaterial({ color: coatColor });
  const matScarf  = new THREE.MeshLambertMaterial({ color: scarfColor });
  const matSkin   = new THREE.MeshLambertMaterial({ color: 0xd8ab8a });
  const matHat    = new THREE.MeshLambertMaterial({ color: 0x1d1c1e });
  const matBook   = new THREE.MeshLambertMaterial({ color: 0xf4ecda });
  const matCover  = new THREE.MeshLambertMaterial({ color: 0x7c1d1d });
  const matBoot   = new THREE.MeshLambertMaterial({ color: 0x2c1e16 });

  // Boots
  for (const dx of [-0.08, 0.08]) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.15), matBoot);
    boot.position.set(dx, 0.07, 0.02);
    g.add(boot);
  }
  // Flared Victorian winter coat
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.46, 0.24), matCoat);
  body.position.y = 0.36;
  g.add(body);
  // Knitted scarf wrap + trailing tail
  const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.26), matScarf);
  scarf.position.y = 0.59;
  g.add(scarf);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.06), matScarf);
  tail.position.set(0.10, 0.48, 0.13);
  tail.rotation.z = -0.14;
  g.add(tail);
  // Sleeves + mittens holding the carol book
  for (const dx of [-0.19, 0.19]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.26, 0.10), matCoat);
    arm.position.set(dx, 0.44, 0.07);
    arm.rotation.x = -0.65;
    g.add(arm);
    const mitten = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), matScarf);
    mitten.position.set(dx * 0.65, 0.41, 0.16);
    g.add(mitten);
  }
  // Head + rosy cheeks
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 8, 6), matSkin);
  head.position.y = 0.75;
  g.add(head);
  // Top hat with crimson ribbon band
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.03, 8), matHat);
  brim.position.y = 0.87;
  g.add(brim);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.18, 8), matHat);
  cap.position.y = 0.96;
  g.add(cap);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.122, 0.035, 8), matScarf);
  band.position.y = 0.90;
  g.add(band);

  // Open carol hymnal (red cover + pale open pages)
  const cover = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.15, 0.025), matCover);
  cover.position.set(0, 0.44, 0.19);
  cover.rotation.x = -0.35;
  g.add(cover);
  const book = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.03), matBook);
  book.position.set(0, 0.445, 0.20);
  book.rotation.x = -0.35;
  g.add(book);

  // Lead singer holds a warm glowing brass storm lantern!
  if (i === 0) {
    const matBrass = new THREE.MeshLambertMaterial({ color: 0xb88b32 });
    const matGlow = new THREE.MeshBasicMaterial({ color: 0xffe28a });
    matGlow.userData.glimmer = true;
    const lanCap = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.08, 6), matBrass);
    lanCap.position.set(0.24, 0.50, 0.19);
    g.add(lanCap);
    const lanPane = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.14, 0.10), matGlow);
    lanPane.position.set(0.24, 0.40, 0.19);
    lanPane.userData.flicker = true;
    g.add(lanPane);
    const lanBase = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.12), matBrass);
    lanBase.position.set(0.24, 0.32, 0.19);
    g.add(lanBase);
  }

  // Frosty visible breath puff in Fine mode
  if (fine) {
    const bMat = new THREE.MeshBasicMaterial({ color: 0xe6f2ff, transparent: true, opacity: 0.25, depthWrite: false });
    const breath = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), bMat);
    breath.position.set(0, 0.72, 0.16);
    g.add(breath);
    g.userData.breath = breath;
  }

  return g;
}

// Cast-iron Victorian street brazier with glowing orange coal bed & rising embers.
function buildBrazier(fine = false, phase = 0) {
  const g = new THREE.Group();
  const matIron = new THREE.MeshLambertMaterial({ color: 0x26282c });
  const matCoal = new THREE.MeshBasicMaterial({ color: 0xff6e1a });
  const matFlame = new THREE.MeshBasicMaterial({ color: 0xffdf7a });
  matCoal.userData.glimmer = true;
  matFlame.userData.glimmer = true;

  // Tripod stand + iron basket
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.16, 0.65, 6), matIron);
  post.position.y = 0.32;
  g.add(post);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.20, 0.34, 8), matIron);
  bowl.position.y = 0.78;
  g.add(bowl);
  const coals = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.12, 8), matCoal);
  coals.position.y = 0.94;
  coals.userData.flicker = true;
  g.add(coals);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.36, 6), matFlame);
  flame.position.y = 1.15;
  flame.userData.flicker = true;
  g.add(flame);

  if (fine) {
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffa838, transparent: true, opacity: 0.22, depthWrite: false });
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), haloMat);
    halo.position.y = 1.05;
    g.add(halo);
    const embers = [];
    const eGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    for (let i = 0; i < 4; i++) {
      const em = new THREE.Mesh(eGeo, matFlame);
      g.add(em);
      embers.push(em);
    }
    g.userData.tick = t => {
      flame.scale.set(1 + Math.sin(t * 9 + phase) * 0.12, 0.85 + Math.sin(t * 13 + phase) * 0.25, 1 + Math.cos(t * 8 + phase) * 0.12);
      haloMat.opacity = 0.18 + 0.08 * Math.sin(t * 7 + phase);
      for (let i = 0; i < embers.length; i++) {
        const p = (t * 0.55 + i * 0.25 + phase) % 1;
        embers[i].position.set(Math.sin(t * 3 + i * 2) * 0.18 * p, 1.05 + p * 1.15, Math.cos(t * 2.5 + i) * 0.18 * p);
        embers[i].scale.setScalar(1 - p * 0.75);
      }
    };
  }
  return g;
}

// Glistening frosted icicles along cottage/pub/shop front eaves (Fine mode).
function addEaveIcicles(scene, objects, b, eaveY) {
  const g = new THREE.Group();
  const matIce = new THREE.MeshBasicMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.82 });
  const geo = new THREE.ConeGeometry(0.045, 0.36, 4);
  for (let wx = b.x0; wx <= b.x1; wx++) {
    const h = hash2i(wx, b.z0, 0x5c3e);
    if (h < 0.32) continue;
    const m = new THREE.Mesh(geo, matIce);
    m.rotation.x = Math.PI;
    m.scale.set(1, 0.65 + h * 0.85, 1);
    m.position.set(wx + 0.5, eaveY - 0.18, b.z0 - 0.08);
    g.add(m);
  }
  if (g.children.length) { scene.add(g); objects.push(g); }
}

// Dress a Victorian railway station platform for Christmastide: warm brass gas lamps,
// evergreen garlands, a station wreath, and a glowing hot-chestnut brazier!
function dressStation(scene, objects, lit, fx, gen, st, fine = false, grotto = false) {
  const sy = gen.height(Math.round(st.x), Math.round(st.z)) + 1;
  const g = new THREE.Group();
  const matPost = new THREE.MeshLambertMaterial({ color: 0x1e2426 });
  const matBrass = new THREE.MeshLambertMaterial({ color: 0xc99c38 });
  const matGlow = new THREE.MeshBasicMaterial({ color: 0xffe492 });
  const matPine = new THREE.MeshLambertMaterial({ color: 0x245232 });
  const matBow = new THREE.MeshLambertMaterial({ color: 0xb22828 });
  matGlow.userData.glimmer = true;

  // Align the 4 Victorian gas-lamp standards strictly along the platform edges
  // (perpendicular to the rail tangent at ±5.2 blocks) so NO pole ever lands on the track!
  const geo = gen.geo;
  let tx = 1, tz = 0;
  if (geo?.railPath && geo?.samplePos) {
    const rp = geo.railPath();
    const stIdx = (geo.railway?.() || []).findIndex(s => s.name === st.name);
    if (stIdx >= 0 && rp?.stationS?.[stIdx] != null) {
      const sp = geo.samplePos(rp.stationS[stIdx]);
      const mag = Math.hypot(sp.tx || 0, sp.tz || 0);
      if (mag > 0.01) { tx = sp.tx / mag; tz = sp.tz / mag; }
    }
  }
  const nx = -tz, nz = tx; // perpendicular to track
  const sideA = 5.2, sideB = grotto ? 6.6 : 5.2;
  const lampSpecs = [
    [-5.5, -sideA], [5.5, -sideA],
    [-5.5,  sideB], [5.5,  sideB],
  ];
  const lampTops = [];
  for (const [along, across] of lampSpecs) {
    let lx = Math.round(st.x + tx * along + nx * across);
    let lz = Math.round(st.z + tz * along + nz * across);
    // Double-check against ALL rail lines (including junctions) — push outward if within 3.8 blocks
    if (geo?.railInfo) {
      const ri = geo.railInfo(lx, lz);
      if (ri && ri.d < 3.8) {
        const push = across >= 0 ? 3.2 : -3.2;
        lx = Math.round(st.x + tx * along + nx * (across + push));
        lz = Math.round(st.z + tz * along + nz * (across + push));
        const ri2 = geo.railInfo(lx, lz);
        if (ri2 && ri2.d < 3.6) continue;
      }
    }
    const ly = gen.height(lx, lz) + 1;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 3.2, 6), matPost);
    post.position.set(lx + 0.5, ly + 1.6, lz + 0.5);
    g.add(post);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.20, 0.32), matPine);
    collar.position.set(lx + 0.5, ly + 2.75, lz + 0.5);
    g.add(collar);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.36), matBow);
    bow.position.set(lx + 0.5, ly + 2.72, lz + 0.5);
    g.add(bow);
    const globe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.28), matGlow);
    globe.position.set(lx + 0.5, ly + 3.35, lz + 0.5);
    globe.userData.flicker = true;
    g.add(globe);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 4), matBrass);
    cap.position.set(lx + 0.5, ly + 3.64, lz + 0.5);
    cap.rotation.y = Math.PI / 4;
    g.add(cap);
    lampTops.push({ x: lx + 0.5, y: ly + 3.2, z: lz + 0.5 });
  }
  scene.add(g);
  objects.push(g);
  g.traverse(c => { if (c.isMesh && c.userData.flicker) lit.push(c); });

  // Warm swaying lantern garlands strung along each platform edge (never sagging across the track!)
  if (fine && lampTops.length >= 4) {
    for (const [a, b, seed] of [[0, 1, 0.11], [2, 3, 0.43]]) {
      const str = makeLanternString(lampTops[a], lampTops[b], { seed });
      scene.add(str);
      objects.push(str);
      fx.push(t => str.swayTick(t));
    }
  }
  // Glowing hot-chestnut brazier safely placed on the platform edge (clear of the track)
  const bx = Math.round(st.x + tx * 2.5 - nx * 4.8);
  const bz = Math.round(st.z + tz * 2.5 - nz * 4.8);
  if (!geo?.railInfo || !(geo.railInfo(bx, bz)?.d < 3.6)) {
    const by = gen.height(bx, bz) + 1;
    const brazier = buildBrazier(fine, 0.9);
    brazier.position.set(bx + 0.5, by, bz + 0.5);
    scene.add(brazier);
    objects.push(brazier);
    brazier.traverse(c => { if (c.isMesh && c.userData.flicker) lit.push(c); });
    if (fine && brazier.userData.tick) fx.push(brazier.userData.tick);
  }
}

// Build a tiny robin, feet at y=0, ~0.3 tall — a wee 3D bird that hops on the
// ground (animated in update()). Brown body, orange-red breast, beak, legs.
function buildRobin() {
  const g = new THREE.Group();
  const matBody   = new THREE.MeshLambertMaterial({ color: 0x6b4a2f }); // brown
  const matBreast = new THREE.MeshLambertMaterial({ color: 0xc4502a }); // robin red-breast
  const matBeak   = new THREE.MeshLambertMaterial({ color: 0x2a2118 });
  const matLeg    = new THREE.MeshLambertMaterial({ color: 0x3a2a1a });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), matBody);
  body.scale.set(1, 0.9, 1.2); body.position.y = 0.16; g.add(body);

  const breast = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), matBreast);
  breast.position.set(0, 0.14, 0.08); g.add(breast);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), matBody);
  head.position.set(0, 0.27, 0.08); g.add(head);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 6), matBeak);
  beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.27, 0.17); g.add(beak);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.11), matBody);
  tail.position.set(0, 0.17, -0.13); tail.rotation.x = -0.4; g.add(tail);

  for (const dx of [-0.04, 0.04]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.08, 0.015), matLeg);
    leg.position.set(dx, 0.04, 0.02); g.add(leg);
  }
  return g;
}

// Build a blocky stepped-pyramid conifer Group, feet at y=0, total height ≈7.
// Build a richly sculpted, authentic Victorian Yorkshire parish Norway spruce (~7.6 blocks tall):
// oak stave planter barrel with wrought-iron hoops & holly rim, tapered spruce trunk,
// 7 overlapping layered conifer whorls with radiating drooping pine boughs in 3 natural greens,
// delicate sculpted snow cushions on bough tips (no clunky cube!), and full Victorian dressing.
function buildFir(fine = false) {
  const g = new THREE.Group();
  const matBark   = new THREE.MeshLambertMaterial({ color: 0x4b3420 });
  const matOak    = new THREE.MeshLambertMaterial({ color: 0x6c4829 });
  const matIron   = new THREE.MeshLambertMaterial({ color: 0x25272b });
  const matSoil   = new THREE.MeshLambertMaterial({ color: 0x2b2016 });
  const matHolly  = new THREE.MeshLambertMaterial({ color: 0x1d4d2a });
  const matBerry  = new THREE.MeshLambertMaterial({ color: 0xb82026 });
  const matGreens = [
    new THREE.MeshLambertMaterial({ color: 0x193c26 }), // deep inner pine shadow
    new THREE.MeshLambertMaterial({ color: 0x224f31 }), // rich Norway spruce
    new THREE.MeshLambertMaterial({ color: 0x2b623c }), // sunlit outer bough tips
  ];
  const matSnow   = new THREE.MeshLambertMaterial({ color: 0xe8f1f8 });

  // ---- Victorian oak stave planter barrel + iron hoops + holly rim (y=0..0.88) ----
  const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.56, 0.82, 10), matOak);
  tub.position.y = 0.41;
  g.add(tub);
  for (const hy of [0.22, 0.66]) {
    const hr = hy < 0.4 ? 0.62 : 0.72;
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(hr + 0.02, hr + 0.02, 0.065, 10), matIron);
    hoop.position.y = hy;
    g.add(hoop);
  }
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.06, 10), matSoil);
  soil.position.y = 0.80;
  g.add(soil);
  const berryGeo = new THREE.SphereGeometry(0.045, 5, 4);
  const hollyGeo = new THREE.BoxGeometry(0.22, 0.07, 0.14);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = new THREE.Mesh(hollyGeo, matHolly);
    h.position.set(Math.cos(a) * 0.68, 0.84, Math.sin(a) * 0.68);
    h.rotation.set(0.18, -a, 0.12);
    g.add(h);
    const b = new THREE.Mesh(berryGeo, matBerry);
    b.position.set(Math.cos(a) * 0.72, 0.88, Math.sin(a) * 0.72);
    g.add(b);
  }

  // ---- Tapered spruce trunk (y=0.75..6.85) ----
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.30, 6.1, 8), matBark);
  trunk.position.y = 3.80;
  g.add(trunk);

  // ---- 7 layered Norway spruce whorls + radiating drooping pine boughs + snow cushions ----
  const tiers = [
    { y: 1.55, botR: 2.55, topR: 1.05, h: 1.40, fronds: 10, frondLen: 1.15, frondW: 0.62, snow: true },
    { y: 2.45, botR: 2.22, topR: 0.90, h: 1.32, fronds: 9,  frondLen: 1.02, frondW: 0.56, snow: true },
    { y: 3.30, botR: 1.88, topR: 0.74, h: 1.24, fronds: 8,  frondLen: 0.88, frondW: 0.50, snow: true },
    { y: 4.10, botR: 1.52, topR: 0.58, h: 1.16, fronds: 8,  frondLen: 0.74, frondW: 0.44, snow: true },
    { y: 4.85, botR: 1.16, topR: 0.42, h: 1.08, fronds: 7,  frondLen: 0.60, frondW: 0.38, snow: true },
    { y: 5.55, botR: 0.82, topR: 0.26, h: 0.96, fronds: 6,  frondLen: 0.45, frondW: 0.32, snow: false },
    { y: 6.22, botR: 0.50, topR: 0.04, h: 0.95, fronds: 5,  frondLen: 0.28, frondW: 0.22, snow: false },
  ];

  for (let ti = 0; ti < tiers.length; ti++) {
    const t = tiers[ti];
    // Core tapered whorl
    const whorl = new THREE.Mesh(
      new THREE.CylinderGeometry(t.topR, t.botR, t.h, 9),
      matGreens[ti % 2]
    );
    whorl.position.y = t.y;
    whorl.rotation.y = ti * 0.42;
    g.add(whorl);

    // Individual radiating drooping pine boughs for organic feathery silhouette
    const frondGeo = new THREE.ConeGeometry(t.frondW * 0.55, t.frondLen, 5);
    const snowGeo = t.snow ? new THREE.ConeGeometry(t.frondW * 0.42, t.frondLen * 0.78, 5) : null;
    for (let fi = 0; fi < t.fronds; fi++) {
      const a = (fi / t.fronds) * Math.PI * 2 + ti * 0.55;
      const rMid = t.botR * 0.76;
      const bx = Math.cos(a) * rMid;
      const bz = Math.sin(a) * rMid;
      const by = t.y - t.h * 0.22 + ((fi % 2) * 0.09);

      const bough = new THREE.Mesh(frondGeo, matGreens[(ti + fi) % matGreens.length]);
      bough.position.set(bx, by, bz);
      // Point outward radially and droop gently downward
      bough.rotation.order = 'YXZ';
      bough.rotation.y = Math.atan2(bx, bz);
      bough.rotation.x = Math.PI * 0.5 + 0.24; // drooping ~14 deg below horizontal
      g.add(bough);

      // Tapered snow dusting nestled organically along the upper ridge of alternate pine boughs
      if (snowGeo && fi % 2 === 0) {
        const sn = new THREE.Mesh(snowGeo, matSnow);
        sn.position.set(Math.cos(a) * (t.botR * 0.80), by + 0.10, Math.sin(a) * (t.botR * 0.80));
        sn.rotation.order = 'YXZ';
        sn.rotation.y = Math.atan2(bx, bz);
        sn.rotation.x = Math.PI * 0.5 + 0.22;
        sn.scale.set(0.88, 1.0, 0.36);
        g.add(sn);
      }
    }
  }

  // Slender spruce leader tip at apex (y=6.6..7.22)
  const leader = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.72, 6), matGreens[2]);
  leader.position.y = 6.86;
  g.add(leader);

  dressFir(g, fine);
  // NOTE: buildPresents() is defined below but no longer called here.
  // The present-pile was anachronistic for c.1900 — gifts were given indoors,
  // not stacked under a public tree. The function is retained for reference.
  return g;
}

// buildPresents: defined but no longer called (removed from buildFir in Slice 4).
// Retained as dead code rather than deleted, in case a future slice wants a
// private indoor gift-pile scene.
// Add ~22 wrapped present boxes piled in a ring/heap around the trunk base (y≈0).
// Three rings: inner (r≈0.9, 6 presents), mid (r≈1.6, 9 presents), outer (r≈2.4, 7 presents).
function buildPresents(g) { // eslint-disable-line no-unused-vars
  const boxColors    = [0xb23b3b, 0x2f6e4f, 0xc9a13b, 0x7a4da8, 0xe8e0c8, 0xc25c2a];
  const ribbonColors = [0xc9a13b, 0xe8e0c8, 0xb23b3b, 0xe8e0c8, 0x7a4da8, 0xc9a13b];

  // 22 presents across three rings — deterministic positions.
  const presents = [
    // --- inner ring r≈0.9 (6 presents, tight around trunk) ---
    { dx:  0.80, dz:  0.40, s: 0.40, yaw:  0.30 },
    { dx: -0.75, dz:  0.50, s: 0.38, yaw: -0.50 },
    { dx:  0.40, dz: -0.80, s: 0.35, yaw:  0.85 },
    { dx: -0.50, dz: -0.70, s: 0.42, yaw: -0.20 },
    { dx:  0.85, dz: -0.35, s: 0.36, yaw:  1.10 },
    { dx: -0.80, dz: -0.35, s: 0.38, yaw: -0.70 },
    // --- mid ring r≈1.6 (9 presents) ---
    { dx:  1.55, dz:  0.50, s: 0.48, yaw:  0.60 },
    { dx:  1.10, dz: -1.20, s: 0.44, yaw:  1.20 },
    { dx: -1.50, dz:  0.80, s: 0.50, yaw: -0.45 },
    { dx: -1.30, dz: -1.10, s: 0.42, yaw:  0.80 },
    { dx:  0.30, dz:  1.60, s: 0.46, yaw:  1.35 },
    { dx: -0.25, dz: -1.65, s: 0.44, yaw: -0.95 },
    { dx:  1.55, dz: -0.70, s: 0.40, yaw:  0.40 },
    { dx: -1.60, dz: -0.60, s: 0.52, yaw: -0.30 },
    { dx:  0.60, dz:  1.50, s: 0.38, yaw:  0.70 },
    // --- outer ring r≈2.3 (7 presents) ---
    { dx:  2.20, dz:  0.60, s: 0.50, yaw:  0.55 },
    { dx:  1.60, dz: -1.65, s: 0.46, yaw:  1.05 },
    { dx: -2.10, dz:  0.90, s: 0.48, yaw: -0.50 },
    { dx: -1.80, dz: -1.50, s: 0.44, yaw:  0.75 },
    { dx:  0.20, dz:  2.25, s: 0.45, yaw:  1.25 },
    { dx: -0.40, dz: -2.20, s: 0.52, yaw: -0.85 },
    { dx:  2.15, dz: -0.50, s: 0.42, yaw:  0.30 },
  ];

  for (let i = 0; i < presents.length; i++) {
    const { dx, dz, s, yaw } = presents[i];
    const ci = i % boxColors.length;
    const matBox    = new THREE.MeshLambertMaterial({ color: boxColors[ci] });
    const matRibbon = new THREE.MeshLambertMaterial({ color: ribbonColors[ci] });

    // Box — sits on the ground (y = s/2 so base is at y=0)
    const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), matBox);
    box.position.set(dx, s * 0.5, dz);
    box.rotation.y = yaw;
    g.add(box);

    // Ribbon band 1: runs front-to-back
    const r = 0.05;
    const ribbonGeo1 = new THREE.BoxGeometry(r, s + r * 2, s + r * 2);
    const rb1 = new THREE.Mesh(ribbonGeo1, matRibbon);
    rb1.position.set(dx, s * 0.5, dz);
    rb1.rotation.y = yaw;
    g.add(rb1);

    // Ribbon band 2: runs side-to-side (perpendicular cross)
    const ribbonGeo2 = new THREE.BoxGeometry(s + r * 2, s + r * 2, r);
    const rb2 = new THREE.Mesh(ribbonGeo2, matRibbon);
    rb2.position.set(dx, s * 0.5, dz);
    rb2.rotation.y = yaw;
    g.add(rb2);
  }
}

// Dress the sculpted Norway spruce with rich Victorian ornaments:
// 36 beeswax candles on brass clip-on saucers, 34 glossy blown-glass baubles with brass caps,
// hanging brass bells, crimson velvet ribbon bows, a sweeping 48-bead gilded garland,
// and an ornate 8-pointed radiant Bethlehem star on a brass spire finial.
function makeSoftGlowMaterial(colorHex, opacity) {
  let map = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = softContext(c);
    if (ctx && typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0.0, 'rgba(255,244,200,1)');
      grad.addColorStop(0.35, 'rgba(255,204,104,0.55)');
      grad.addColorStop(0.75, 'rgba(255,168,64,0.12)');
      grad.addColorStop(1.0, 'rgba(255,150,40,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      map = new THREE.CanvasTexture(c);
    }
  }
  return new THREE.SpriteMaterial({
    color: colorHex,
    map,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

function dressFir(g, fine = false) {
  // --- materials -------------------------------------------------------
  const matCandle = new THREE.MeshBasicMaterial({ color: 0xffe290 }); // warm candlelight
  const matWax    = new THREE.MeshLambertMaterial({ color: 0xf8f0dc }); // beeswax taper
  const matBrass  = new THREE.MeshPhongMaterial({ color: 0xd4a63a, specular: 0xfff0b8, shininess: 70 });
  const matVelvet = new THREE.MeshLambertMaterial({ color: 0x9e1b24 }); // crimson velvet bows
  const matStar   = new THREE.MeshBasicMaterial({ color: 0xfff5be }); // radiant Bethlehem star
  const matHalo   = fine ? makeSoftGlowMaterial(0xffd27a, 0.58) : null;
  const matStarHalo = fine ? makeSoftGlowMaterial(0xfff0a8, 0.72) : null;
  matCandle.userData.glimmer = true;
  matStar.userData.glimmer = true;

  const matBaubles = [
    new THREE.MeshPhongMaterial({ color: 0xc8222a, specular: 0xffd0d0, shininess: 95 }), // ruby glass
    new THREE.MeshPhongMaterial({ color: 0xe2b236, specular: 0xfff4c2, shininess: 95 }), // antique gold
    new THREE.MeshPhongMaterial({ color: 0x1e7d4c, specular: 0xc2ffdc, shininess: 90 }), // deep emerald
    new THREE.MeshPhongMaterial({ color: 0x2658a8, specular: 0xc2d8ff, shininess: 90 }), // sapphire glass
    new THREE.MeshPhongMaterial({ color: 0xc86428, specular: 0xffdcb8, shininess: 85 }), // burnished copper
    new THREE.MeshPhongMaterial({ color: 0xdbe4ef, specular: 0xffffff, shininess: 100 }), // frosted silver
  ];

  // --- shared geometries -----------------------------------------------
  const saucerGeo = new THREE.CylinderGeometry(0.085, 0.052, 0.032, 7);
  const waxGeo    = new THREE.CylinderGeometry(0.028, 0.032, 0.17, 6);
  const flameGeo  = new THREE.ConeGeometry(0.056, 0.19, 6);
  const haloGeo   = fine ? new THREE.SphereGeometry(0.24, 6, 5) : null;
  const baubleGeo = new THREE.SphereGeometry(0.115, 8, 6);
  const capGeo    = new THREE.CylinderGeometry(0.036, 0.042, 0.04, 6);
  const bellGeo   = new THREE.ConeGeometry(0.095, 0.15, 7);
  const bowLoop   = new THREE.BoxGeometry(0.18, 0.09, 0.05);
  const bowTail   = new THREE.BoxGeometry(0.06, 0.19, 0.04);
  const beadGeo   = new THREE.SphereGeometry(0.065, 6, 5);

  // --- 36 beeswax candles on brass clip-on saucers ---------------------
  const candleTiers = [
    { cy: 1.48, r: 2.52, n: 9 },
    { cy: 2.38, r: 2.18, n: 8 },
    { cy: 3.24, r: 1.82, n: 7 },
    { cy: 4.05, r: 1.46, n: 5 },
    { cy: 4.82, r: 1.08, n: 4 },
    { cy: 5.56, r: 0.72, n: 3 },
  ];
  for (let ti = 0; ti < candleTiers.length; ti++) {
    const { cy, r, n } = candleTiers[ti];
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + ti * 0.58;
      const cx = Math.cos(angle) * r, cz = Math.sin(angle) * r;
      const saucer = new THREE.Mesh(saucerGeo, matBrass);
      saucer.position.set(cx, cy - 0.14, cz);
      g.add(saucer);
      const wax = new THREE.Mesh(waxGeo, matWax);
      wax.position.set(cx, cy - 0.04, cz);
      g.add(wax);
      const flame = new THREE.Mesh(flameGeo, matCandle);
      flame.position.set(cx, cy + 0.10, cz);
      flame.userData.flicker = true;
      g.add(flame);
      if (fine && (i % 2 === 0)) {
        const halo = new THREE.Sprite(matHalo);
        halo.position.set(cx, cy + 0.11, cz);
        halo.scale.setScalar(0.62);
        g.add(halo);
      }
    }
  }

  // --- 34 glossy blown-glass baubles, brass bells & crimson velvet bows -
  const ornamentTiers = [
    { cy: 1.24, r: 2.48, n: 10 },
    { cy: 2.12, r: 2.14, n: 8 },
    { cy: 2.98, r: 1.78, n: 7 },
    { cy: 3.80, r: 1.42, n: 5 },
    { cy: 4.62, r: 1.04, n: 4 },
  ];
  for (let ti = 0; ti < ornamentTiers.length; ti++) {
    const { cy, r, n } = ornamentTiers[ti];
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 + ti * 0.95 + 0.31;
      const ox = Math.cos(angle) * r, oz = Math.sin(angle) * r;
      const kind = (i + ti) % 5;
      if (kind === 0) {
        // Cast-brass Christmas bell
        const bell = new THREE.Mesh(bellGeo, matBrass);
        bell.position.set(ox, cy, oz);
        g.add(bell);
      } else if (kind === 3 && ti < 4) {
        // Crimson velvet ribbon bow
        const bow = new THREE.Group();
        bow.position.set(ox, cy + 0.05, oz);
        bow.rotation.y = Math.atan2(ox, oz);
        const l1 = new THREE.Mesh(bowLoop, matVelvet);
        l1.position.x = -0.07; l1.rotation.z = 0.25;
        const l2 = new THREE.Mesh(bowLoop, matVelvet);
        l2.position.x = 0.07; l2.rotation.z = -0.25;
        const t1 = new THREE.Mesh(bowTail, matVelvet);
        t1.position.set(-0.05, -0.11, 0); t1.rotation.z = 0.22;
        const t2 = new THREE.Mesh(bowTail, matVelvet);
        t2.position.set(0.05, -0.11, 0); t2.rotation.z = -0.22;
        bow.add(l1, l2, t1, t2);
        g.add(bow);
      } else {
        // Glossy glass bauble + brass crown cap
        const bauble = new THREE.Mesh(baubleGeo, matBaubles[(ti * 3 + i) % matBaubles.length]);
        bauble.position.set(ox, cy, oz);
        g.add(bauble);
        const cap = new THREE.Mesh(capGeo, matBrass);
        cap.position.set(ox, cy + 0.115, oz);
        g.add(cap);
      }
    }
  }

  // --- sweeping 48-bead gilded festoon garland with gentle catenary dip --
  const GARLAND_N = 48;
  for (let i = 0; i < GARLAND_N; i++) {
    const t = i / (GARLAND_N - 1);
    const angle = t * Math.PI * 7.0;
    const swagDip = Math.abs(Math.sin(t * Math.PI * 14)) * 0.16;
    const y = 6.25 - t * 4.85 - swagDip;
    const r = 0.42 + t * 2.12;
    const bead = new THREE.Mesh(beadGeo, matBrass);
    bead.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    g.add(bead);
  }

  // --- ornate 8-pointed radiant Bethlehem star on brass finial spire ----
  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 0.42, 6), matBrass);
  finial.position.set(0, 7.22, 0);
  g.add(finial);

  const starGroup = new THREE.Group();
  starGroup.position.set(0, 7.56, 0);
  const longRayGeo = new THREE.OctahedronGeometry(0.14);
  const shortRayGeo = new THREE.OctahedronGeometry(0.10);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.20), matStar);
  core.userData.flicker = true;
  starGroup.add(core);
  // 4 tall cardinal rays (N/S/E/W in XY & ZY cross planes so it reads 360°)
  for (const rotY of [0, Math.PI * 0.5]) {
    const vRay = new THREE.Mesh(longRayGeo, matStar);
    vRay.scale.set(0.65, 3.1, 0.65);
    vRay.rotation.y = rotY;
    vRay.userData.flicker = true;
    starGroup.add(vRay);
    const hRay = new THREE.Mesh(longRayGeo, matStar);
    hRay.scale.set(2.8, 0.65, 0.65);
    hRay.rotation.y = rotY;
    hRay.userData.flicker = true;
    starGroup.add(hRay);
    for (const diag of [Math.PI * 0.25, -Math.PI * 0.25]) {
      const dRay = new THREE.Mesh(shortRayGeo, matStar);
      dRay.scale.set(0.55, 2.2, 0.55);
      dRay.rotation.order = 'YXZ';
      dRay.rotation.y = rotY;
      dRay.rotation.z = diag;
      dRay.userData.flicker = true;
      starGroup.add(dRay);
    }
  }
  g.add(starGroup);

  if (fine) {
    const starHalo = new THREE.Sprite(matStarHalo);
    starHalo.position.set(0, 7.56, 0);
    starHalo.scale.setScalar(1.85);
    g.add(starHalo);
    // Warm golden candlelight radiance illuminating baubles, boughs & nearby snow
    const treeGlow = new THREE.PointLight(0xffb858, 2.2, 13, 1.4);
    treeGlow.position.set(0, 3.6, 0);
    g.add(treeGlow);
  }
}
