// Verify all centralized cross-world dynamics & realistic 3D-spatialized animal audio (v3.8.0):
//  1. animalAudio: strict animal-position localization, left/right stereo panning, inverse-square
//     roll-off, zero sound beyond 14m, underwater muffling, and NO disembodied global wildlife loop.
//  2. treePhysics: 6-connected log felling + unsupported canopy collapse without affecting neighbor trees.
//  3. blockRules: unified player AABB overlap, cutout support, and floating plant cleanup on dig.
//  4. homeBaseLogic: dry-ground spot finder + safe 2-high headroom respawn.
//  5. npcSpeech: surroundings voxel analysis + era-specific dialogue context (1900 vs Viking).
//  6. environmentFrame: contiguous meshedRing computation.
//  7. trainSim: deterministic timetable parity.
//  8. interactions: canonical Vehicle -> NPC -> Special -> Terrain priority + typing guard.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { B, CHUNK, HEIGHT } from '../src/defs.js';
import { spatialParams, ANIMAL_HEAR_RANGE } from '../src/animalAudio.js';
import { AudioEngine } from '../src/audio.js';
import { collectFelledLogs, collectUnsupportedLeaves } from '../src/treePhysics.js';
import { overlapsPlayer, canPlaceBlockAt, appendUnsupportedCutouts } from '../src/blockRules.js';
import { findBaseFlagSpot, resolveSafeBaseSpawn } from '../src/homeBaseLogic.js';
import { describeSurroundings, buildDialogueContext } from '../src/npcSpeech.js';
import { computeMeshedRing, computeAtmosphereRange, isWithinMeshedView } from '../src/environmentFrame.js';
import { HorizonSkirt } from '../src/horizon.js';
import * as THREE from 'three';
import { trainScheduleAt } from '../src/trainSim.js';
import { resolveInteraction, isTypingTarget } from '../src/interactions.js';

let passed = 0;
const ok = m => { passed++; console.log('  ok    ' + m); };

// 1. Strictly animal-centered 3D spatial audio
{
  const listener = { x: 0, y: 30, z: 0 };
  // Yaw = 0 faces -Z, so +X is directly to the listener's RIGHT, -X to their LEFT.
  const right = spatialParams({ x: 8, y: 30, z: 0 }, listener, 0);
  const left = spatialParams({ x: -8, y: 30, z: 0 }, listener, 0);
  const close = spatialParams({ x: 2, y: 30, z: 0 }, listener, 0);
  const far = spatialParams({ x: 11, y: 30, z: 0 }, listener, 0);
  const outOfRange = spatialParams({ x: ANIMAL_HEAR_RANGE + 1, y: 30, z: 0 }, listener, 0);
  const underwater = spatialParams({ x: 4, y: 30, z: 0 }, listener, 0, { underwater: true });

  assert.ok(right.audible && right.pan > 0.75, `animal to right pans right (pan=${right.pan})`);
  assert.ok(left.audible && left.pan < -0.75, `animal to left pans left (pan=${left.pan})`);
  assert.ok(close.gain > far.gain * 3, `close animal (${close.gain.toFixed(3)}) is much louder than distant (${far.gain.toFixed(3)})`);
  assert.ok(close.airCutoff > far.airCutoff + 2000, 'distance air-absorption muffles distant animal calls');
  assert.equal(outOfRange.audible, false, 'animals beyond hear range produce zero sound');
  assert.ok(underwater.gain < close.gain * 0.15 && underwater.airCutoff <= 400, 'submerged listener hears muffled quiet calls');

  // Verify AudioEngine.update() NEVER fires disembodied wildlife noises when no animals call mobAmbient
  const engine = new AudioEngine();
  let calls = 0;
  engine.ctx = { currentTime: 100 };
  engine.windGain = { gain: { setTargetAtTime() {} } };
  engine.windFilter = { frequency: { setTargetAtTime() {} } };
  engine.rainGain = { gain: { setTargetAtTime() {} } };
  engine.beckGain = { gain: { setTargetAtTime() {} } };
  engine.beckFilter = { frequency: { setTargetAtTime() {} } };
  engine.surfGain = { gain: { setTargetAtTime() {} } };
  engine.pubGain = { gain: { setTargetAtTime() {} } };
  engine.pubFilter = { frequency: { setTargetAtTime() {} } };
  engine.crackleGain = { gain: { setTargetAtTime() {} } };
  engine._playAnimal = () => { calls++; return true; };
  for (let i = 0; i < 60; i++) engine.update(0.5, { nearSheep: true, isNight: false, nearInn: 0.9 });
  assert.equal(calls, 0, `AudioEngine.update() must emit 0 disembodied animal calls (got ${calls})`);
  assert.ok(far.audible);
  assert.equal(spatialParams(null,listener).audible,false);
  assert.equal(spatialParams({x:0,y:45,z:0},listener).audible,false);
  assert.equal(engine.mobAmbient('cow', 1),false);
  engine.setListener(listener);
  engine.setRailPassenger(true);
  assert.equal(engine.mobAmbient('cow',1,{x:1,y:30,z:0}),false);
  engine.setRailPassenger(false);
  assert.equal(engine.mobAmbient('cow',1,{x:1,y:30,z:0}),true);
  engine.ctx.currentTime+=5;
  assert.equal(engine.mobAmbient('cow',1,{x:1,y:30,z:0}),false);
  ok('3D spatial animalAudio: accurate stereo pan, inverse-square distance roll-off, underwater muffle, ZERO ghost ambient calls');
}

// 2. Centralized treePhysics: trunk felling + orphan canopy collapse
{
  const cells = new Map();
  const put = (x, y, z, id) => cells.set(`${x},${y},${z}`, id);
  // Tree 1 at (10, 1..4, 10) with canopy around y=4..6
  for (let y = 1; y <= 4; y++) put(10, y, 10, B.LOG);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) put(10 + dx, 5, 10 + dz, B.LEAVES);
  put(10, 6, 10, B.LEAVES);
  // Neighbor Tree 2 at (22, 1..4, 10)
  for (let y = 1; y <= 4; y++) put(22, y, 10, B.LOG);
  put(22, 5, 10, B.LEAVES);

  const w = { isLoaded: () => true, getBlock: (x, y, z) => (y <= 0 ? B.GRASS : (cells.get(`${x},${y},${z}`) ?? B.AIR)) };
  const felled = collectFelledLogs(w, 10, 1, 10);
  assert.equal(felled.logs.length, 4, 'collects all 4 connected logs of Tree 1 only');
  const removedKeys = new Set(felled.logs.map(([x, y, z]) => `${x},${y},${z}`));
  const orphan = collectUnsupportedLeaves(w, felled.stump.x, felled.stump.y, felled.stump.z, { removedKeys });
  assert.equal(orphan.length, 10, 'collects all 10 unsupported canopy leaves (zero floating canopy)');
  assert.ok(!orphan.some(l => l.x === 22), 'never strips surviving neighbor tree canopy');
  ok('treePhysics: 6-connected felling + complete orphan canopy collapse without affecting neighbor trees');
}

// 3. Centralized blockRules: overlap + cutout drops
{
  assert.equal(overlapsPlayer(5, 10, 5, { x: 5.5, y: 10, z: 5.5 }), true, 'detects block placed on player');
  assert.equal(overlapsPlayer(8, 10, 5, { x: 5.5, y: 10, z: 5.5 }), false, 'clear when away from player');
  const w = {
    isLoaded: () => true, isProtected: () => false,
    getBlock: (x, y, z) => (y === 10 && x === 4 && z === 4 ? B.GRASS : y === 11 && x === 4 && z === 4 ? B.HEATHER : B.AIR),
  };
  assert.equal(canPlaceBlockAt(w, 4, 12, 4, B.HEATHER, { x: 0, y: 10, z: 0 }).reason, 'support', 'cutout plant requires solid support');
  const edits = appendUnsupportedCutouts(w, [[4, 10, 4, B.AIR]]);
  assert.deepEqual(edits, [[4, 10, 4, B.AIR], [4, 11, 4, B.AIR]], 'digging under heather drops the floating cutout plant');
  ok('blockRules: shared overlap check, plant support validation, and floating cutout drop');
}

// 4. Centralized homeBaseLogic
{
  const w = {
    isLoaded: () => true, isProtected: () => false,
    getBlock: (x, y, z) => (y <= 10 ? B.GRASS : B.AIR),
  };
  const spot = findBaseFlagSpot(w, { x: 5.4, y: 11, z: 5.4 }, 0);
  assert.deepEqual(spot, [5, 11, 5], 'finds dry ground right at player');
  const spawn = resolveSafeBaseSpawn(w, { x: 5, y: 11, z: 5 });
  assert.ok(spawn && spawn.y > 11 && spawn.y < 12, 'resolves safe open-headroom respawn');
  ok('homeBaseLogic: dry-ground Base Flag spot search & safe respawn resolver');
}

// 5. Centralized npcSpeech
{
  const w = { getBlock: (x, y, z) => (x % 2 === 0 && y === 12 ? B.STONEBRICK : y === 10 ? B.LANTERN : B.AIR) };
  const desc = describeSurroundings(w, { x: 0, y: 10, z: 0 });
  assert.ok(desc.includes('stone') && desc.includes('lantern'), `surroundings describes stone & lanterns (${desc})`);
  const vk = buildDialogueContext({ name: 'Bjorn', role: 'jarl', surroundings: desc, activity: 'watching the sea', era: 'viking' });
  assert.ok(vk.includes('900 AD') && vk.includes('Bjorn'), 'Viking era context carries Norse voice');
  ok('npcSpeech: shared surroundings scanner & era-consistent AI dialogue context');
}

// 6. Centralized environmentFrame + trainSim + interactions
{
  const meshed = new Set(['0,0', '1,0', '-1,0', '0,1', '0,-1', '1,1', '-1,-1', '1,-1', '-1,1']);
  const w = { renderDist: 4, chunkAt: (cx, cz) => (meshed.has(`${cx},${cz}`) ? { meshes: [{}] } : null) };
  assert.equal(computeMeshedRing(w, 8, 8), 1, 'computeMeshedRing detects complete ring 1');

  // Shared cross-world natural aerial haze & HorizonSkirt continuity (Main 1900/Viking & Free Play)
  const mainClear = computeAtmosphereRange({ fogFar: 98, weather: 'clear', meshedRadius: 120, renderDist: 7, fine: true, hasHorizon: true });
  const fpClear = computeAtmosphereRange({ fogFar: 98, weather: 'clear', meshedRadius: 104, renderDist: 6, fine: true, hasHorizon: true });
  const mainMisty = computeAtmosphereRange({ fogFar: 82.8, weather: 'misty', meshedRadius: 120, renderDist: 7, fine: true, hasHorizon: true });
  const greatFog = computeAtmosphereRange({ fogFar: 7, moorFog: 1, weather: 'clear', meshedRadius: 120, renderDist: 7, fine: true, hasHorizon: true });
  const plainCap = computeAtmosphereRange({ fogFar: 98, weather: 'clear', meshedRadius: 72, renderDist: 4, fine: false, hasHorizon: false });
  assert.ok(mainClear.near >= 55 && mainClear.far > 200 && mainClear.far < mainClear.horizonOuter,
    `Main Fine clear uses natural aerial haze across HorizonSkirt (near=${mainClear.near.toFixed(1)}, far=${mainClear.far.toFixed(1)}, outer=${mainClear.horizonOuter})`);
  assert.ok(fpClear.near >= 50 && fpClear.far > 200 && fpClear.far < fpClear.horizonOuter,
    `Free Play Fine clear matches Main natural haze (near=${fpClear.near.toFixed(1)}, far=${fpClear.far.toFixed(1)}, outer=${fpClear.horizonOuter})`);
  assert.ok(mainMisty.far > 160 && mainMisty.far < mainClear.far, 'misty weather softens visibility gently without a harsh mid-distance white wall');
  assert.ok(greatFog.far <= 10, 'Great Fog still closes right in tightly');
  assert.ok(plainCap.far <= 66, 'Plain mode stays strictly inside the meshed edge');
  assert.ok(mainClear.fogBand >= 0.20 && mainClear.hazeTintAmt > 0.1, 'Fine horizon sky band & cool aerial slate-blue tint prevent white tree silhouettes');

  // Shared meshed-view clipping prevents rails/roads/trains from extending past meshed terrain
  const liveW = { renderDist: 6, meshedCount: 10, isMeshed: (x, z) => Math.abs(x) < 180 && Math.abs(z) < 180, isLoaded: () => true };
  assert.equal(isWithinMeshedView(liveW, 50, 0, { x: 0, z: 0 }), true, 'meshed column within renderDist passes');
  assert.equal(isWithinMeshedView(liveW, 140, 0, { x: 0, z: 0 }), false, 'stale trail chunk beyond renderDist is clipped');
  assert.equal(isWithinMeshedView({ ...liveW, isMeshed: () => false }, 20, 0, { x: 0, z: 0 }), false, 'unmeshed border chunk is clipped');

  // HorizonSkirt triangles must wind upward (+Y normals) so far-moor hills are front-facing and sunlit, not backface-culled!
  const hsScene = new THREE.Scene();
  const hs = new HorizonSkirt(hsScene, { height: () => 30, coastT: () => 0 });
  hs.update({ x: 0, z: 0 }, { yearPhase: 0.35, greenness: 0.8, snowiness: 0, heather: 0.2 }, 7, '1900', true, 120);
  const hsNorm = hs.geom.attributes.normal;
  let upNorms = 0;
  for (let i = 0; i < hsNorm.count; i++) if (hsNorm.getY(i) > 0.5) upNorms++;
  assert.equal(upNorms, hsNorm.count, `HorizonSkirt normals must face upward +Y (got ${upNorms}/${hsNorm.count})`);
  hs.dispose();

  // Structural contract: BOTH Main World and Free Play delegate atmosphere & overlay clipping to environmentFrame.js
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const fpRtSrc = readFileSync(new URL('../src/freeplay/runtime.js', import.meta.url), 'utf8');
  const fpScSrc = readFileSync(new URL('../src/freeplay/scenery.js', import.meta.url), 'utf8');
  assert.ok(mainSrc.includes('applyWorldAtmosphere(') && mainSrc.includes('isWithinMeshedView('), 'Main World delegates atmosphere & overlay bounds to environmentFrame.js');
  assert.ok(fpRtSrc.includes('updateSharedEnvironment(') && fpScSrc.includes('isWithinMeshedView(') && fpScSrc.includes('world.meshedCount'), 'Free Play shares environmentFrame.js atmosphere & meshed rail/road clipping');

  const path = { stationS: [0, 200, 500], length: 500 };
  assert.deepEqual(trainScheduleAt(path, 1234), trainScheduleAt(path, 1234), 'trainScheduleAt is deterministic');

  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTypingTarget({ tagName: 'CANVAS' }), false);
  const won = resolveInteraction({ tryVehicle: () => false, tryNpc: () => true, tryTerrain: () => true });
  assert.equal(won, 'npc', 'canonical interaction priority chooses NPC over Terrain');
  ok('environmentFrame (unified haze + meshed view clipping), trainSim, and interactions all verified');
}

console.log(`\nCentralized cross-world systems & spatial animalAudio verification: PASS (${passed} suites).`);
