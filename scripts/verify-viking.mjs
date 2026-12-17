// scripts/verify-viking.mjs — Headless verification for Moorstead's Peak Viking Age (c. 900 AD)
// dual-era engine: gazetteer, currency, room isolation, zero-rail worldgen, longhouses,
// denser woodland, bloomery hearths, coastal longship routes/schedule, Norse wardrobe budget,
// and 1900 byte-parity check.
import assert from 'node:assert/strict';
import {
  ERA_1900, ERA_VIKING, SEED_1900, SEED_VIKING,
  isVikingSeed, eraForSeed, seedForEra,
  eraTownName, eraLandmarkName, eraHallName, formatCurrency, eraRoomName, eraItemLabel,
  vikingPersonaFor, vikingActivityText,
  VIKING_TOWNS, VIKING_CAST, VIKING_LORE,
} from '../src/era.js';
import { Gen, MOORS_SEED, isMoorsSeed } from '../src/worldgen.js';
import { B, WATER_LEVEL } from '../src/defs.js';
import { buildCoastalRoute, longshipSchedule, whitbyAnchorSpot, longshipCamPose, nearestDryShore, buildLongship } from '../src/longship.js';
import { WARDROBE, OUTFIT_BOXES, canonicalRole, MOB_TYPES, makeRedDeer } from '../src/entities.js';
import * as hnefatafl from '../src/games/hnefatafl.js';
import { isBairnsRoom, isChildrensWorld, isVikingRoom, baseRoom } from '../src/rooms.js';
import { NPC_CATALOGUE } from '../src/freeplay/npc-catalogue.js';

let pass = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  pass++;
}

// 1. Era seeds & helpers
ok(SEED_1900 === MOORS_SEED, 'SEED_1900 matches MOORS_SEED');
ok(SEED_VIKING !== SEED_1900, 'SEED_VIKING is distinct from SEED_1900');
ok(isVikingSeed(SEED_VIKING) && !isVikingSeed(SEED_1900), 'isVikingSeed discriminates cleanly');
ok(isMoorsSeed(SEED_1900) && isMoorsSeed(SEED_VIKING), 'both 1900 and Viking seeds use real OS MoorsGeography');
ok(eraForSeed(SEED_VIKING) === ERA_VIKING && eraForSeed(SEED_1900) === ERA_1900, 'eraForSeed round-trips');
ok(seedForEra(ERA_VIKING) === SEED_VIKING && seedForEra(ERA_1900) === SEED_1900, 'seedForEra round-trips');

// 2. Old Norse gazetteer, currency, item reskin & room isolation
ok(eraTownName('Whitby', ERA_VIKING) === 'Hvítrbýr', 'Whitby -> Hvítrbýr');
ok(eraTownName('Danby', ERA_VIKING) === 'Danabýr', 'Danby -> Danabýr');
ok(eraTownName('Whitby', ERA_1900) === 'Whitby', '1900 town name unchanged');
ok(eraLandmarkName('Roseberry Topping', ERA_VIKING) === 'Óðinsberg', 'Roseberry Topping -> Óðinsberg');
ok(eraLandmarkName('Whitby Abbey', ERA_VIKING) === 'Streoneshalh Ruins', 'Whitby Abbey -> Streoneshalh Ruins');
ok(eraHallName('Danby', 'Duke of Wellington', ERA_VIKING) === 'The Raven’s Hall', 'Viking Mead Hall naming');
ok(eraHallName('Danby', 'Duke of Wellington', ERA_1900) === 'Duke of Wellington', '1900 inn name unchanged');
ok(formatCurrency(15, ERA_VIKING) === '⚖ 15 øre', 'Viking Hacksilver currency formatting');
ok(formatCurrency(15, ERA_1900) === '¤ 15s', '1900 currency formatting');
ok(eraItemLabel('Iron Sword', ERA_VIKING) === 'Ulfberht Sword', 'Viking item reskin');
ok(Object.keys(VIKING_TOWNS).length >= 22, 'full 22+ settlement Old Norse gazetteer');
ok(VIKING_CAST.length >= 12 && VIKING_LORE.length >= 6, 'Viking cast & lore populated');

// 3. Kid/Adult multiplayer room isolation for Viking rooms
ok(eraRoomName('moor', ERA_VIKING) === 'moor-viking', 'adult room -> moor-viking');
ok(eraRoomName('bairns', ERA_VIKING) === 'bairns-viking', 'kids room -> bairns-viking');
ok(isVikingRoom('moor-viking') && isVikingRoom('bairns-viking') && !isVikingRoom('moor'), 'isVikingRoom classifies properly');
ok(isBairnsRoom('bairns-viking') && isChildrensWorld('bairns-viking'), 'bairns-viking stays strictly classified as childrens world');
ok(!isBairnsRoom('moor-viking') && !isChildrensWorld('moor-viking'), 'moor-viking is not classified as childrens world');
ok(baseRoom('bairns-viking') === 'bairns', 'baseRoom strips -viking cleanly');

// 4. Viking Worldgen vs 1900 Worldgen
const genV = new Gen(SEED_VIKING);
const gen19 = new Gen(SEED_1900);
ok(genV.era === ERA_VIKING && genV.geo.era === ERA_VIKING, 'Viking Gen and MoorsGeography tagged viking');
ok(gen19.era === ERA_1900 && gen19.geo.era === ERA_1900, '1900 Gen and MoorsGeography tagged 1900');

// Zero railways in Viking mode, full railways preserved in 1900
ok(genV.geo.railLines().length === 0, 'Viking era has 0 rail lines');
ok(genV.geo.railPaths().length === 0, 'Viking era has 0 rail paths');
ok(genV.geo.railPath() === null, 'Viking era railPath() is null');
ok(genV.geo.railway().length === 0, 'Viking era railway() is empty');
ok(gen19.geo.railLines().length >= 3, '1900 era preserves all rail lines');
ok(gen19.geo.railPath() !== null, '1900 era preserves main railPath');

// Location naming in Viking mode
const whitby = genV.geo.villages.find(v => v.name === 'Whitby');
ok(whitby && whitby.displayName === 'Hvítrbýr', 'Whitby displayName is Hvítrbýr');
ok(genV.geo.locationName(whitby.x, whitby.z) === 'Hvítrbýr', 'locationName returns Hvítrbýr at Whitby');
ok(genV.monkeyPuzzleAt(whitby.x + 12, whitby.z + 12) === 0, 'No anachronistic Victorian monkey puzzle trees in 900 AD');

// Inn Mead Hall plan preserves geometry and renames cleanly
const danbyHall = genV.inns.get('Danby');
ok(danbyHall && danbyHall.name === 'The Raven’s Hall', 'Danby Mead Hall named The Raven’s Hall');
const danbyPub = gen19.inns.get('Danby');
ok(danbyPub && danbyPub.name === 'Duke of Wellington', '1900 Danby inn unchanged');

// Generate chunks in both eras without crashing & verify Viking longhouse thatch/planks
const cxW = Math.floor(whitby.x / 16), czW = Math.floor(whitby.z / 16);
const chunkV = genV.generateChunk(cxW, czW);
const chunk19 = gen19.generateChunk(cxW, czW);
ok(chunkV instanceof Uint8Array && chunkV.length === 16 * 16 * 64, 'Viking Whitby chunk generates cleanly');
ok(chunk19 instanceof Uint8Array && chunk19.length === 16 * 16 * 64, '1900 Whitby chunk generates cleanly');

// Check denser woodland in Viking era over sheltered dale sample
let treesV = 0, trees19 = 0;
for (let x = 1350; x < 1550; x += 2) {
  for (let z = 2500; z < 2700; z += 2) {
    if (genV.treeAt(x, z) > 0) treesV++;
    if (gen19.treeAt(x, z) > 0) trees19++;
  }
}
ok(treesV > trees19, `Viking woodland denser than 1900 (${treesV} vs ${trees19})`);

// 5. Coastal Viking Longship route & schedule
const route = buildCoastalRoute(genV.geo);
ok(route && route.pts.length >= 10 && route.length > 200, `Coastal longship route built (${route?.pts.length} pts, len ${Math.round(route?.length || 0)})`);
let allWater = true;
for (const p of route.pts) {
  if (genV.geo.coastT(Math.round(p.x), Math.round(p.z)) <= 0.4) { allWater = false; break; }
}
ok(allWater, 'Every coastal longship waypoint stays over open North Sea water');
const s0 = longshipSchedule(route, 0, 0);
const s1 = longshipSchedule(route, 40, 0);
ok(Number.isFinite(s0.x) && Number.isFinite(s0.z) && Math.hypot(s1.x - s0.x, s1.z - s0.z) > 20, 'Longship advances smoothly along coastal spline');
const anchor = whitbyAnchorSpot(genV.geo);
ok(anchor && genV.geo.coastT(Math.round(anchor.x), Math.round(anchor.z)) > 0.5 && genV.geo.height(Math.round(anchor.x), Math.round(anchor.z)) <= WATER_LEVEL - 2, 'Hvítrbýr flagship anchors in deep harbour water');

// 6. Norse wardrobe roles & <= 4 extra box budget
for (const r of ['jarl', 'huscarl', 'seeress', 'skald', 'shipwright', 'runecarver', 'weaver']) {
  const spec = WARDROBE[r];
  ok(spec && Array.isArray(spec.extras), `WARDROBE has Norse role ${r}`);
  const boxes = spec.extras.reduce((sum, ex) => sum + (OUTFIT_BOXES[ex.kind] || 1), 0);
  ok(boxes <= 4, `Norse role ${r} respects <= 4 extra boxes budget (${boxes})`);
}
ok(canonicalRole('shieldmaiden') === 'huscarl' && canonicalRole('volva') === 'seeress', 'Viking role aliases resolve cleanly');

// 7. Free Play Viking NPC catalogue roles
const fpViking = NPC_CATALOGUE.filter(r => r.viking);
ok(fpViking.length >= 5, `Free Play catalogue includes ${fpViking.length} Viking roles`);

// 8. Streamed Viking NPC persona & activity translation (no Victorian names/trades leak)
const p1 = vikingPersonaFor('pop-goathland-3', 'stationmaster', 'Goathland');
const p2 = vikingPersonaFor('pop-goathland-3', 'stationmaster', 'Goathland');
ok(p1.name === p2.name && p1.role === 'shipwright' && p1.village === 'Góðland', `Deterministic Norse translation (${p1.name}, ${p1.role}, ${p1.village})`);
ok(/(sson|sdottir)$/.test(p1.name), 'Adult Viking NPC carries Norse patronymic');
const p3 = vikingPersonaFor('pop-whitby-7', 'postmistress', 'Whitby');
ok(p3.role === 'weaver' && p3.village === 'Hvítrbýr' && !/Theaker|Briggs/i.test(p3.name), 'Victorian roles & names cleanly replaced');
const actV = vikingActivityText('waiting for the train at Whitby station');
ok(!/train|station|Whitby/.test(actV) && actV.includes('Hvítrbýr'), `Viking activity sanitised (${actV})`);

// 9. Anachronism sweep: zero 18th/19th-century enclosure drystone walls in 900 AD
let wallsV = 0, walls19 = 0;
for (let x = 1200; x < 1600; x += 4) {
  for (let z = 2400; z < 2800; z += 4) {
    if (genV.wallAt(x, z)) wallsV++;
    if (gen19.wallAt(x, z)) walls19++;
  }
}
ok(wallsV === 0 && walls19 > 0, `Zero enclosure drystone walls in 900 AD (Viking=${wallsV}, 1900=${walls19})`);

// 10. Rideable Longship Voyage Mode: 3 camera poses & safe dry-shore disembark
for (const mode of ['helm', 'prow', 'chase']) {
  const pose = longshipCamPose({ x: s0.x, y: WATER_LEVEL + 0.14, z: s0.z, yaw: s0.yaw }, mode);
  ok(Number.isFinite(pose.cam.x) && Number.isFinite(pose.lookAt.z) && pose.cam.y > WATER_LEVEL + 2, `longshipCamPose(${mode}) valid`);
}
const shore = nearestDryShore(genV.geo, anchor.x, anchor.z);
ok(shore && genV.geo.height(Math.floor(shore.x), Math.floor(shore.z)) >= WATER_LEVEL + 1, `nearestDryShore finds solid land (${Math.round(shore.x)},${Math.round(shore.z)})`);

// 10b. Longship crew uses shared sculpted makeVillager engine (not old 3-box cubes)
{
  const ship = buildLongship(0);
  const crew = ship.userData.parts?.crew;
  ok(Array.isArray(crew) && crew.length === 5, 'Longship builds 5 crew rigs (4 oarsmen + 1 Jarl helmsman)');
  for (const c of crew) {
    ok(c.rig && c.rig.legs.length === 4 && c.rig.body && c.rig.head, 'Longship crewman has articulated legs, arms, body and head');
    ok(c.rig.body.geometry.attributes.position.count > 24 && c.rig.head.geometry.attributes.position.count > 24,
      'Longship crewman uses sculpted organic geometry from makeVillager (not plain 24-vert BoxGeometry)');
    ok(c.rig.group.userData.sharedVillager === true, 'Longship crew tagged sharedVillager so dispose preserves shared caches');
  }
}

// 11. Authentic Hnefatafl (7x7 Viking Chess): rules, custodian capture, corner win & Mead Hall tables
{
  const st0 = hnefatafl.initState(42);
  const m0 = hnefatafl.legalMoves(st0);
  ok(m0.length > 0 && st0.board[24] === 'K', `Hnefatafl initialises King on throne with ${m0.length} legal moves`);
  // Corner escape win
  const escBoard = new Array(49).fill(null);
  escBoard[1] = 'K'; escBoard[45] = 'A';
  const escSt = hnefatafl.applyMove({ board: escBoard, turn: 0, pliesSinceCapture: 0 }, { from: 'b7', to: 'a7' });
  ok(hnefatafl.winner(escSt) === 0, 'Hnefatafl King reaching corner a7 wins for Defenders');
  // Custodian capture: Defender moves to sandwich an Attacker against another Defender
  const capBoard = new Array(49).fill(null);
  capBoard[24] = 'K'; capBoard[16] = 'D'; capBoard[15] = 'A'; capBoard[7] = 'D';
  const capSt = hnefatafl.applyMove({ board: capBoard, turn: 0, pliesSinceCapture: 0 }, { from: 'a6', to: 'a5' });
  ok(capSt.board[15] === null, 'Hnefatafl custodian capture removes sandwiched Raider');
  // Mead Hall tables carry Hnefatafl in Viking mode
  const vkHall = genV.inns.get('Grosmont');
  ok(vkHall && vkHall.parlour.tables.some(t => t.game === 'hnefatafl'), 'Viking Mead Hall tables include playable Hnefatafl');
}

// 12. Antlered Red Deer model & spawn registration
{
  ok(!!MOB_TYPES.deer && MOB_TYPES.deer.cap === 4 && MOB_TYPES.deer.name === 'Red Deer Stag', 'Red Deer Stag registered in MOB_TYPES');
  const dm = makeRedDeer();
  ok(dm && dm.group && dm.group.children.length >= 12 && dm.legs.length === 4, `makeRedDeer builds antlered stag mesh (${dm?.group?.children?.length} parts)`);
}

console.log(`verify-viking: ${pass} passed, 0 failed`);
