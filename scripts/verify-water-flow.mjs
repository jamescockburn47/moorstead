// Verify centralized naturalistic water filling (src/waterFlow.js) across ALL worlds:
//  1. Place block underwater (surface & deep) and break it -> fills back in with B.WATER.
//  2. Remove a large 5x5x2 underwater solid pier -> heals 100% via source promotion.
//  3. Dig a 5-block trench out from a riverbank -> fills smoothly wave-by-wave.
//  4. Dig a deep pit next to a river -> lateral inlet + gravity cascade fills the pit.
//  5. Break a ceiling block under a riverbed -> waterfall drops down & spreads across floor.
//  6. Sealed underwater room stays 100% dry until breached, then floods naturally.
//  7. Inland dry mine below WATER_LEVEL stays 100% dry.
//  8. Open hillside breach stops naturally at maxLateral=6 (no runaway valley flood).
//  9. Sloped river terrace does NOT spill a floating mid-air water sheet over lower water.
// 10. Free Play atomic planWaterFillAfterEdits + FreeplayWorld + multiplayer replay guard.
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { B, CHUNK, HEIGHT, WATER_LEVEL } from '../src/defs.js';
import { World } from '../src/world.js';
import { FreeplayWorld } from '../src/freeplay/world.js';
import { WaterFlowController, planWaterFillAfterEdits, planWaterFillFromWorld } from '../src/waterFlow.js';

let passed = 0;
const ok = msg => { passed++; console.log('  ok    ' + msg); };

// Lightweight synthetic voxel world backed by a Map + real WaterFlowController.
function makeTestWorld(initFn) {
  const cells = new Map();
  const key = (x, y, z) => `${x},${y},${z}`;
  const w = {
    isLoaded: () => true,
    isProtected: () => false,
    getBlock(x, y, z) {
      if (y < 0 || y >= HEIGHT) return B.AIR;
      if (y === 0) return B.BEDROCK;
      const k = key(x, y, z);
      if (cells.has(k)) return cells.get(k);
      return initFn(x, y, z);
    },
    setBlock(x, y, z, id, opts = null) {
      const old = this.getBlock(x, y, z);
      if (old === id) return;
      cells.set(key(x, y, z), id);
      if (opts?.waterFlow !== false) this.waterFlow.notifyChange(x, y, z, old, id, opts?.sync !== false);
    },
    stepWater(dt) { return this.waterFlow.step(dt); },
  };
  w.waterFlow = new WaterFlowController(w);
  return w;
}

const settle = (w, steps = 40) => { let total = 0; for (let i = 0; i < steps; i++) total += w.stepWater(0.1); return total; };

// 1. Place & remove single block at water surface AND deep underwater
{
  const w = makeTestWorld((x, y, z) => (y <= 20 ? B.STONE : y <= 26 ? B.WATER : B.AIR));
  w.setBlock(5, 26, 5, B.STONE);
  w.setBlock(5, 23, 5, B.PLANKS);
  assert.equal(w.getBlock(5, 26, 5), B.STONE);
  assert.equal(w.getBlock(5, 23, 5), B.PLANKS);
  // Break both blocks
  w.setBlock(5, 26, 5, B.AIR);
  w.setBlock(5, 23, 5, B.AIR);
  settle(w, 6);
  assert.equal(w.getBlock(5, 26, 5), B.WATER, 'surface underwater gap must refill with water');
  assert.equal(w.getBlock(5, 23, 5), B.WATER, 'deep underwater gap must refill with water');
  ok('single block placed & broken at surface or deep underwater fills back in cleanly');
}

// 2. Remove a large 5x5x2 underwater solid pier -> heals 100% via source promotion
{
  const w = makeTestWorld((x, y, z) => (y <= 22 ? B.GRAVEL : y <= 26 ? B.WATER : B.AIR));
  for (let x = 4; x <= 8; x++) for (let z = 4; z <= 8; z++) for (let y = 25; y <= 26; y++) w.setBlock(x, y, z, B.STONEBRICK);
  for (let x = 4; x <= 8; x++) for (let z = 4; z <= 8; z++) for (let y = 25; y <= 26; y++) w.setBlock(x, y, z, B.AIR);
  settle(w, 30);
  let dry = 0;
  for (let x = 4; x <= 8; x++) for (let z = 4; z <= 8; z++) for (let y = 25; y <= 26; y++) {
    if (w.getBlock(x, y, z) !== B.WATER) dry++;
  }
  assert.equal(dry, 0, `all 50 cells of removed 5x5x2 pier must refill (dry=${dry})`);
  ok('removing a large 5x5x2 underwater structure heals 100% seamlessly');
}

// 3. Dig a 5-block trench out from a riverbank -> fills wave-by-wave
{
  // River at x <= 0 (y=26 water, y<=25 gravel); solid bank at x >= 1 (y<=26 dirt)
  const w = makeTestWorld((x, y, z) => {
    if (x <= 0) return y <= 25 ? B.GRAVEL : y === 26 ? B.WATER : B.AIR;
    return y <= 26 ? B.DIRT : B.AIR;
  });
  for (let x = 1; x <= 5; x++) w.setBlock(x, 26, 0, B.AIR);
  settle(w, 20);
  for (let x = 1; x <= 5; x++) assert.equal(w.getBlock(x, 26, 0), B.WATER, `trench cell x=${x} fills with water`);
  assert.equal(w.getBlock(6, 26, 0), B.DIRT, 'solid trench end remains intact');
  ok('digging a 5-block trench out from a riverbank fills naturally wave-by-wave');
}

// 4. Dig a deep pit next to a river -> water flows in laterally & cascades downward
{
  const w = makeTestWorld((x, y, z) => {
    if (x <= 0) return y <= 25 ? B.GRAVEL : y === 26 ? B.WATER : B.AIR;
    return y <= 26 ? B.DIRT : B.AIR;
  });
  // Dig inlet at (1,26,0) and a 3-deep shaft at x=2, y=26..24, plus floor pocket at (3,24,0)
  w.setBlock(1, 26, 0, B.AIR);
  for (let y = 24; y <= 26; y++) w.setBlock(2, y, 0, B.AIR);
  w.setBlock(3, 24, 0, B.AIR);
  settle(w, 25);
  assert.equal(w.getBlock(1, 26, 0), B.WATER);
  assert.equal(w.getBlock(2, 26, 0), B.WATER);
  assert.equal(w.getBlock(2, 25, 0), B.WATER, 'gravity waterfall drops into pit');
  assert.equal(w.getBlock(2, 24, 0), B.WATER, 'gravity waterfall reaches pit bottom');
  assert.equal(w.getBlock(3, 24, 0), B.WATER, 'water spreads laterally across pit floor');
  ok('water flows laterally into a dug pit and cascades downward under gravity');
}

// 5. Break ceiling under a riverbed -> waterfall drops straight down and spreads across cavern floor
{
  const w = makeTestWorld((x, y, z) => {
    if (y >= 25 && y <= 26) return B.WATER;
    if (y === 24) return B.STONE; // riverbed ceiling
    if (y >= 20 && y <= 23 && Math.abs(x) <= 3 && Math.abs(z) <= 3) return B.AIR; // dry cavern below
    if (y <= 19) return B.STONE;
    return y < 24 ? B.STONE : B.AIR;
  });
  assert.equal(w.getBlock(0, 21, 0), B.AIR, 'cavern starts dry');
  w.setBlock(0, 24, 0, B.AIR); // puncture riverbed!
  settle(w, 30);
  assert.equal(w.getBlock(0, 24, 0), B.WATER);
  assert.equal(w.getBlock(0, 20, 0), B.WATER, 'waterfall reaches cavern floor');
  assert.equal(w.getBlock(2, 20, 0), B.WATER, 'waterfall spreads across cavern floor');
  ok('puncturing a riverbed ceiling drops a waterfall and floods the floor below');
}

// 6. Sealed underwater chamber stays 100% dry until a wall block is breached
{
  const w = makeTestWorld((x, y, z) => {
    if (y <= 19) return B.STONE;
    if (y <= 26) {
      const inBox = x >= 2 && x <= 6 && z >= 2 && z <= 6 && y >= 20 && y <= 24;
      if (!inBox) return B.WATER;
      const wall = x === 2 || x === 6 || z === 2 || z === 6 || y === 20 || y === 24;
      return wall ? B.STONEBRICK : B.AIR;
    }
    return B.AIR;
  });
  // Break an interior decoration block — room stays completely sealed & dry!
  w.setBlock(4, 21, 4, B.PLANKS);
  w.setBlock(4, 21, 4, B.AIR);
  settle(w, 10);
  assert.equal(w.getBlock(4, 21, 4), B.AIR, 'sealed underwater chamber stays dry');
  // Now smash one wall window at (2, 22, 4)
  w.setBlock(2, 22, 4, B.AIR);
  settle(w, 30);
  assert.equal(w.getBlock(2, 22, 4), B.WATER, 'breach fills with water');
  assert.equal(w.getBlock(4, 21, 4), B.WATER, 'breached underwater chamber floods naturally');
  ok('sealed underwater chamber stays dry until breached, then floods cleanly');
}

// 7. Inland dry mine below WATER_LEVEL stays 100% dry
{
  const w = makeTestWorld((x, y, z) => (y <= 32 ? B.STONE : B.AIR));
  for (let y = 15; y <= 32; y++) w.setBlock(10, y, 10, B.AIR);
  settle(w, 15);
  assert.equal(w.getBlock(10, 20, 10), B.AIR, 'inland mine below sea level remains dry');
  ok('inland dry mine shaft below WATER_LEVEL remains completely dry');
}

// 8. Wide breach from a straight bank onto an open flat plain stops cleanly at maxLateral=6
{
  const w = makeTestWorld((x, y, z) => {
    if (x < 0) return y <= 25 ? B.GRAVEL : y === 26 ? B.WATER : B.AIR;
    if (x === 0) return y <= 26 ? B.DIRT : B.AIR; // straight levee bank
    return y <= 25 ? B.GRASS : B.AIR;             // open flat plain at y=26!
  });
  // Breach a 3-block-wide section of levee onto the open dry plain
  w.setBlock(0, 26, -1, B.AIR);
  w.setBlock(0, 26, 0, B.AIR);
  w.setBlock(0, 26, 1, B.AIR);
  settle(w, 40);
  assert.equal(w.getBlock(1, 26, 0), B.WATER, 'water spills out through breach');
  assert.equal(w.getBlock(5, 26, 0), B.WATER, 'water flows out to 6 blocks from levee');
  assert.equal(w.getBlock(8, 26, 0), B.AIR, 'open plain breach stops cleanly — never floods valley infinitely');
  ok('breaching a levee onto an open dry plain flows naturally up to 6 blocks and stops');
}

// 9. Sloped river terrace guard — never spills a floating mid-air sheet over lower river water
{
  // Upstream river at x <= 0, y = 32 (on gravel y <= 31); downstream river at x >= 1, y = 31 (AIR at y = 32!)
  const w = makeTestWorld((x, y, z) => {
    if (x <= 0) return y <= 31 ? B.GRAVEL : y === 32 ? B.WATER : B.AIR;
    return y <= 30 ? B.GRAVEL : y === 31 ? B.WATER : B.AIR;
  });
  // Player places a block at (1, 32, 0) hovering right above downstream water & next to upstream step, then breaks it
  w.setBlock(1, 32, 0, B.STONE);
  w.setBlock(1, 32, 0, B.AIR);
  settle(w, 15);
  assert.equal(w.getBlock(1, 32, 0), B.AIR, 'sloped river step does not spill a floating sheet over lower water');
  ok('sloped river step guard prevents floating water sheets over downstream terraces');
}

// 10. Real World + Free Play atomic planWaterFillAfterEdits + multiplayer replay guard
{
  // Real World class integration (using a synthetic chunk with sea water)
  const world = new World(new Scene(), 42);
  const c = world.ensureChunk(0, 0);
  const idx = (x, y, z) => x + z * CHUNK + y * CHUNK * CHUNK;
  for (let x = 0; x < CHUNK; x++) for (let z = 0; z < CHUNK; z++) {
    for (let y = 1; y <= 20; y++) c.data[idx(x, y, z)] = B.STONE;
    for (let y = 21; y <= WATER_LEVEL; y++) c.data[idx(x, y, z)] = B.WATER;
    for (let y = WATER_LEVEL + 1; y < HEIGHT; y++) c.data[idx(x, y, z)] = B.AIR;
  }
  const filledEvents = [];
  world.onWaterFill = (x, y, z, prev, sync) => filledEvents.push({ x, y, z, prev, sync });

  // Place block underwater & break it -> refills automatically via world.stepWater()
  world.setBlock(8, 25, 8, B.STONE);
  world.setBlock(8, 25, 8, B.AIR);
  for (let i = 0; i < 6; i++) world.stepWater(0.1);
  assert.equal(world.getBlock(8, 25, 8), B.WATER, 'real World refills broken underwater block');
  assert.ok(filledEvents.some(e => e.x === 8 && e.y === 25 && e.z === 8 && e.sync === true), 'fires onWaterFill with sync=true');

  // Multiplayer initial replay ({ waterFlow: false }) does NOT trigger waterFlow
  world.setBlock(6, 25, 6, B.AIR, { waterFlow: false });
  assert.equal(world.stepWater(0.2), 0, 'waterFlow:false skips queuing during historical replay');
  assert.equal(world.getBlock(6, 25, 6), B.AIR);

  // Free Play atomic planWaterFillAfterEdits: breaking placed underwater block immediately upgrades to B.WATER
  const fpWorld = new FreeplayWorld(new Scene(), 419947177);
  const fc = fpWorld.ensureChunk(0, 0);
  for (let x = 0; x < CHUNK; x++) for (let z = 0; z < CHUNK; z++) {
    for (let y = 1; y <= 20; y++) fc.data[idx(x, y, z)] = B.STONE;
    for (let y = 21; y <= WATER_LEVEL; y++) fc.data[idx(x, y, z)] = B.WATER;
    for (let y = WATER_LEVEL + 1; y < HEIGHT; y++) fc.data[idx(x, y, z)] = B.AIR;
  }
  fpWorld.setBlock(7, 25, 7, B.PLANKS);
  const edits = planWaterFillAfterEdits(fpWorld, [[7, 25, 7, B.AIR]], { maxEdits: 64 });
  assert.ok(edits.length >= 1 && edits.length <= 64, 'atomic Free Play edit stays within 1..64 cell server cap');
  assert.deepEqual(edits[0], [7, 25, 7, B.WATER], 'Free Play underwater break atomically commits B.WATER');
  fpWorld.applyEdits(edits);
  assert.equal(fpWorld.getBlock(7, 25, 7), B.WATER, 'FreeplayWorld displays filled B.WATER after atomic edit');

  // Blast crater scan helper finds fillable water cells cleanly
  fpWorld.applyEdits([[4, 26, 4, B.AIR], [5, 26, 4, B.AIR]]);
  const wave = planWaterFillFromWorld(fpWorld, [[4, 26, 4], [5, 26, 4]], { maxCells: 64 });
  assert.equal(wave.length, 2, 'planWaterFillFromWorld fills blast holes touching water');
  fpWorld.dispose();
  ok('real World, Multiplayer replay guard, and Free Play atomic/blast water fill all verified');
}

// 11. Dig downwards from river -> across 10 blocks under bank (settled!) -> THEN dig UP into a 5x5x4 pool
{
  // River at x <= 0 (surface y=30, bed y<=28); solid land x >= 1 up to y=31;
  // Dry 5x5x4 pool at x=10..14, z=-2..2, y=27..30 (walls up to y=31 all around, floor at y=26).
  const w = makeTestWorld((x, y, z) => {
    if (x <= 0) return y <= 28 ? B.GRAVEL : y <= 30 ? B.WATER : B.AIR;
    if (x >= 10 && x <= 14 && z >= -2 && z <= 2 && y >= 27 && y <= 31) return B.AIR;
    return y <= 31 ? B.DIRT : B.AIR;
  });
  // Step 1: dig down from river (0, 28..25, 0) and across 10 blocks (1..10, 25, 0)
  for (let y = 28; y >= 25; y--) w.setBlock(0, y, 0, B.AIR);
  for (let x = 1; x <= 10; x++) w.setBlock(x, 25, 0, B.AIR);
  settle(w, 40);
  assert.equal(w.getBlock(10, 25, 0), B.WATER, 'pressurized 10-block underground tunnel fills past maxLateral=6');
  assert.equal(w.waterFlow.headMap.size, 0, 'headMap cleared after tunnel settled');
  assert.equal(w.getBlock(12, 27, 0), B.AIR, 'pool remains dry before digging up into it');

  // Step 2: now dig UP at (10, 26, 0) into the dry pool!
  w.setBlock(10, 26, 0, B.AIR);
  settle(w, 80);
  let dry = 0;
  for (let x = 10; x <= 14; x++) for (let z = -2; z <= 2; z++) for (let y = 27; y <= 30; y++) {
    if (w.getBlock(x, y, z) !== B.WATER) dry++;
  }
  assert.equal(dry, 0, `entire 5x5x4 pool must fill to river level y=30 (dry=${dry})`);
  assert.equal(w.getBlock(12, 31, 0), B.AIR, 'pool stops cleanly at river surface y=30 — never rises above');
  ok('digging down from river, across 10 blocks, then up into a 5x5x4 pool fills pool completely to river level');
}

// 12. Dig pool + 2-block-tall walkable tunnel DRY first, then break final riverbed plug
{
  const w = makeTestWorld((x, y, z) => {
    if (x <= 0) return y <= 29 ? B.GRAVEL : y === 30 ? B.WATER : B.AIR;
    if (x >= 9 && x <= 12 && z >= -1 && z <= 1 && y >= 27 && y <= 30) return B.AIR; // dry 4x3x4 pool
    return y <= 30 ? B.STONE : B.AIR;
  });
  // Carve dry shaft + 2-block-tall walkable tunnel (y=25..26) + shaft up into pool (9, 26)
  for (let y = 25; y <= 28; y++) w.setBlock(0, y, 0, B.AIR);
  for (let x = 1; x <= 9; x++) { w.setBlock(x, 25, 0, B.AIR); w.setBlock(x, 26, 0, B.AIR); }
  assert.equal(w.getBlock(10, 27, 0), B.AIR, 'dry pool starts empty');
  // Break final plug under shallow 1-block-deep river at (0, 29, 0)!
  w.setBlock(0, 29, 0, B.AIR);
  settle(w, 80);
  for (let x = 1; x <= 9; x++) {
    assert.equal(w.getBlock(x, 25, 0), B.WATER, `2-tall tunnel floor x=${x} fills`);
    assert.equal(w.getBlock(x, 26, 0), B.WATER, `2-tall tunnel top x=${x} fills`);
  }
  let dry = 0;
  for (let x = 9; x <= 12; x++) for (let z = -1; z <= 1; z++) for (let y = 27; y <= 30; y++) {
    if (w.getBlock(x, y, z) !== B.WATER) dry++;
  }
  assert.equal(dry, 0, `pool fed by dry-dug 2-tall tunnel fills 100% when river plug breaks (dry=${dry})`);
  assert.equal(w.getBlock(10, 31, 0), B.AIR, 'never rises above river surface y=30');
  ok('dry-dug 2-block-tall culvert + pool fills seamlessly when final riverbed plug is broken');
}

// 13. Safety: lower-rim pool stops flush at rim, and hillside tunnel into open meadow never creates floating pillars
{
  // High river y=32, hillside bank x=1..5 (y<=32), open flat meadow x>=6 (ground y<=26, air y>=27!)
  const w = makeTestWorld((x, y, z) => {
    if (x <= 0) return y <= 31 ? B.GRAVEL : y === 32 ? B.WATER : B.AIR;
    if (x <= 5) return y <= 32 ? B.STONE : B.AIR;
    return y <= 26 ? B.GRASS : B.AIR;
  });
  for (let y = 31; y >= 27; y--) w.setBlock(0, y, 0, B.AIR);
  for (let x = 1; x <= 5; x++) w.setBlock(x, 27, 0, B.AIR);
  settle(w, 60);
  assert.equal(w.getBlock(5, 27, 0), B.WATER, 'tunnel water reaches hillside mouth');
  assert.equal(w.getBlock(6, 27, 0), B.WATER, 'spring spills out onto meadow');
  assert.equal(w.getBlock(6, 28, 0), B.AIR, 'open meadow spring NEVER builds a floating vertical water pillar');
  assert.equal(w.getBlock(14, 27, 0), B.AIR, 'open meadow spring stops bounded — never floods valley');
  ok('hillside culvert emerging onto an open meadow flows out cleanly with zero floating pillars or runaway floods');
}

// 14. Safety: sloped river passing under a stone bridge NEVER rises upward
{
  const w = makeTestWorld((x, y, z) => {
    // Bridge deck over river at x=0..2, y=34
    if (x >= 0 && x <= 2 && Math.abs(z) <= 2 && y === 34) return B.STONEBRICK;
    // Upstream x <= 0 at y=32; downstream x >= 1 at y=31 (open valley sides z in -2..2)
    if (x <= 0) return y <= 30 ? B.GRAVEL : y <= 32 ? B.WATER : B.AIR;
    return y <= 29 ? B.GRAVEL : y <= 31 ? B.WATER : B.AIR;
  });
  w.setBlock(1, 32, 0, B.STONE);
  w.setBlock(1, 32, 0, B.AIR);
  settle(w, 25);
  assert.equal(w.getBlock(1, 32, 0), B.AIR, 'sloped river under a stone bridge never rises above downstream surface');
  ok('sloped river under stone bridge stays level and never floods upward');
}

// 15. Free Play culvert fill via planWaterFillAfterEdits + multi-wave planWaterFillFromWorld
{
  const fpWorld = new FreeplayWorld(new Scene(), 419947177);
  const c = fpWorld.ensureChunk(0, 0);
  const idx = (x, y, z) => x + z * CHUNK + y * CHUNK * CHUNK;
  for (let x = 0; x < CHUNK; x++) for (let z = 0; z < CHUNK; z++) {
    for (let y = 1; y <= 30; y++) c.data[idx(x, y, z)] = B.DIRT;
    for (let y = 31; y < HEIGHT; y++) c.data[idx(x, y, z)] = B.AIR;
    // River along x <= 2 at y=29..30
    if (x <= 2) { c.data[idx(x, 29, z)] = B.WATER; c.data[idx(x, 30, z)] = B.WATER; }
    // Dry 4x4x3 pool at x=9..12, z=6..9, y=28..30
    if (x >= 9 && x <= 12 && z >= 6 && z <= 9) {
      c.data[idx(x, 28, z)] = B.AIR; c.data[idx(x, 29, z)] = B.AIR; c.data[idx(x, 30, z)] = B.AIR;
    }
  }
  // Pre-filled shaft + tunnel from river (2, 28..26, 7) -> (3..9, 26, 7)
  const preEdits = [];
  for (let y = 26; y <= 28; y++) preEdits.push([2, y, 7, B.WATER]);
  for (let x = 3; x <= 9; x++) preEdits.push([x, 26, 7, B.WATER]);
  fpWorld.applyEdits(preEdits);
  // Now break (9, 27, 7) upward into the dry Free Play pool!
  const firstWave = planWaterFillAfterEdits(fpWorld, [[9, 27, 7, B.AIR]], { maxEdits: 64 });
  fpWorld.applyEdits(firstWave);
  assert.equal(fpWorld.getBlock(9, 27, 7), B.WATER, 'Free Play shaft up fills immediately');
  let seeds = firstWave.map(([x, y, z]) => [x, y, z]);
  for (let wv = 0; wv < 4 && seeds.length; wv++) {
    const next = planWaterFillFromWorld(fpWorld, seeds, { maxCells: 64 });
    if (!next.length) break;
    fpWorld.applyEdits(next);
    seeds = next.map(([x, y, z]) => [x, y, z]);
  }
  let dry = 0;
  for (let x = 9; x <= 12; x++) for (let z = 6; z <= 9; z++) for (let y = 28; y <= 30; y++) {
    if (fpWorld.getBlock(x, y, z) !== B.WATER) dry++;
  }
  assert.equal(dry, 0, `Free Play 4x4x3 pool fills 100% via atomic + wave culvert fill (dry=${dry})`);
  assert.equal(fpWorld.getBlock(10, 31, 7), B.AIR, 'Free Play pool stops cleanly at river surface y=30');
  fpWorld.dispose();
  ok('Free Play culvert & pool fills completely across atomic + multi-wave sync');
}

// 16. Real generated Moorstead river terrain: dig down from actual River Esk, across under bank, up into dug pool
{
  const realWorld = new World(new Scene(), 419947177);
  const esk = realWorld.gen.geo._riverProfile().find(p => p.name === 'River Esk');
  assert.ok(esk && esk.res.length > 20, 'River Esk profile present');
  let river = null;
  outer: for (let idx = 20; idx < esk.res.length - 10; idx += 15) {
    const cx0 = Math.round(esk.res[idx].x), cz0 = Math.round(esk.res[idx].z);
    const bcx = Math.floor(cx0 / CHUNK), bcz = Math.floor(cz0 / CHUNK);
    for (let cx = bcx - 1; cx <= bcx + 1; cx++) for (let cz = bcz - 1; cz <= bcz + 1; cz++) realWorld.ensureChunk(cx, cz);
    for (const [dirX, dirZ] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      // Walk outward from river centre to the last river water cell right against the solid bank
      let edge = null;
      for (let step = 0; step <= 8; step++) {
        const x = cx0 + dirX * step, z = cz0 + dirZ * step;
        let topW = -1;
        for (let y = HEIGHT - 2; y >= 10; y--) {
          const b = realWorld.getBlock(x, y, z);
          if (b === B.WATER) { topW = y; break; }
          if (b !== B.AIR) break;
        }
        if (topW >= 20) edge = { x, y: topW, z };
        else if (edge) break;
      }
      if (!edge) continue;
      const perpX = -dirZ, perpZ = dirX;
      let bankOk = true;
      for (let d = 1; d <= 9 && bankOk; d++) {
        for (let s = -2; s <= 2 && bankOk; s++) {
          const tx = edge.x + dirX * d + perpX * s, tz = edge.z + dirZ * d + perpZ * s;
          if (!realWorld.isLoaded(tx, tz) || realWorld.isProtected(tx, tz)) { bankOk = false; break; }
          const atTop = realWorld.getBlock(tx, edge.y, tz);
          if (atTop === B.AIR || atTop === B.WATER) bankOk = false;
        }
      }
      if (bankOk) { river = { ...edge, dirX, dirZ, perpX, perpZ }; break outer; }
    }
  }
  assert.ok(river, 'found a real generated River Esk cell beside an unprotected solid bank');
  const { x: rx, y: ry, z: rz, dirX, dirZ, perpX, perpZ } = river;
  // Carve a dry 3x3 pool (distance 6..8 from river, lateral -1..1, y = ry-1..ry+6 open to sky)
  for (let d = 6; d <= 8; d++) {
    for (let s = -1; s <= 1; s++) {
      const px = rx + dirX * d + perpX * s, pz = rz + dirZ * d + perpZ * s;
      for (let py = ry - 1; py <= Math.min(HEIGHT - 2, ry + 6); py++) {
        realWorld.setBlock(px, py, pz, B.AIR, { waterFlow: false });
      }
    }
  }
  // Dig down 4 blocks from the real River Esk, across 6 blocks under the solid bank, and UP into the pool!
  for (let y = ry - 1; y >= ry - 4; y--) realWorld.setBlock(rx, y, rz, B.AIR);
  for (let d = 1; d <= 6; d++) realWorld.setBlock(rx + dirX * d, ry - 4, rz + dirZ * d, B.AIR);
  for (let y = ry - 3; y <= ry - 2; y++) realWorld.setBlock(rx + dirX * 6, y, rz + dirZ * 6, B.AIR);
  for (let i = 0; i < 120; i++) realWorld.stepWater(0.1);
  let dry = 0;
  for (let d = 6; d <= 8; d++) {
    for (let s = -1; s <= 1; s++) {
      const px = rx + dirX * d + perpX * s, pz = rz + dirZ * d + perpZ * s;
      for (let py = ry - 1; py <= ry; py++) {
        if (realWorld.getBlock(px, py, pz) !== B.WATER) dry++;
      }
    }
  }
  assert.equal(dry, 0, `pool dug beside real River Esk (${rx},${ry},${rz}) must fill to river surface y=${ry} (dry=${dry})`);
  assert.equal(realWorld.getBlock(rx + dirX * 7, ry + 1, rz + dirZ * 7), B.AIR, 'real river pool never rises above local river surface');
  ok(`real generated River Esk (${rx},${ry},${rz}): down 4 -> across 6 -> up into 3x3 pool fills cleanly to river level`);
}

console.log(`\nCentralized waterFlow verification: PASS (${passed} suites).`);
