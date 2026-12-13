// Verify Base Flag mechanics across main worlds (1900 & Viking) and Free Play.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B, I, BLOCKS, RECIPES } from '../src/defs.js';
import { World } from '../src/world.js';
import { BaseFlagBeacon } from '../src/baseFlagBeacon.js';
import { FreeplayHomeBase } from '../src/freeplay/home-base.js';

// 1. Base Flag block properties & easy early-game recipe
assert.equal(BLOCKS[B.HOME_FLAG].light, true, 'Base Flag emits warm light');
const flagRecipe = RECIPES.find(r => r.out === B.HOME_FLAG);
assert.ok(flagRecipe, 'Base Flag recipe exists');
assert.deepEqual(flagRecipe.needs, [[B.PLANKS, 2], [I.STICK, 1]], 'Base Flag craftable from planks + stick (no wool gate)');

// 2. BaseFlagBeacon lifecycle across all eras (1900, viking, freeplay)
for (const era of ['1900', 'viking', 'freeplay']) {
  const scene = new THREE.Scene();
  const beacon = new BaseFlagBeacon(scene, era);
  assert.equal(beacon.root.visible, false, 'beacon hidden until home is set');
  beacon.setHome({ x: 100, y: 35, z: -40 });
  assert.equal(beacon.root.visible, true, 'beacon visible once home is set');
  assert.equal(beacon.root.position.x, 100.5);
  assert.equal(beacon.root.position.y, 35);
  assert.equal(beacon.root.position.z, -39.5);
  beacon.update(0.05, { x: 140, y: 35, z: -40 });
  assert.ok(beacon.beamMat.opacity > 0.1, 'sky beam glows clearly from medium distance');
  beacon.update(0.05, { x: 101, y: 35, z: -40 });
  assert.equal(beacon.beamMesh.visible, false, 'sky beam steps aside right next to flag');
  beacon.setHome(null);
  assert.equal(beacon.root.visible, false, 'beacon hides when home cleared');
  beacon.dispose();
  assert.equal(scene.children.length, 0, `${era} beacon disposes cleanly from scene`);
}

// 3. Planted Base Flag never crumbles in World.expireEdits()
{
  const scene = new THREE.Scene();
  const world = new World(scene, 419947177);
  world.ensureChunk(0, 0);
  world.setBlock(4, 40, 4, B.HOME_FLAG);
  world.recordEdit(4, 40, 4, B.AIR, B.HOME_FLAG, 1, 'Tester');
  const expired = world.expireEdits(999, 1, false);
  assert.equal(expired, 0, 'Base Flag never expires even after 999 days unclaimed');
  assert.equal(world.getBlock(4, 40, 4), B.HOME_FLAG, 'Base Flag block stays intact');
}

// 4. FreeplayHomeBase lifecycle & epoch reset isolation
{
  const scene = new THREE.Scene();
  const sent = [];
  const game = {
    scene,
    connection: { auth: { acct: 'test1' }, epoch: 3 },
    player: { pos: { x: 10, y: 32, z: 10 } },
    world: {
      isLoaded: () => true,
      surfaceY: () => 31,
      getBlock: (_x, y) => (y <= 30 ? B.STONE : B.AIR),
      ensureChunk() {},
    },
    actions: { target: () => ({ x: 10, y: 30, z: 10, face: [0, 1, 0] }) },
    vehicles: { driving: null },
    canEdit: () => true,
    send: (type, fields) => { sent.push({ type, ...fields }); return true; },
    ui: { message() {}, setBaseBtn: { textContent: '' } },
  };
  const hb = new FreeplayHomeBase(game);
  assert.equal(hb.plantHere(), true, 'plantHere succeeds on valid dry ground');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].edits, [[10, 31, 10, B.HOME_FLAG]]);
  assert.deepEqual(hb.pos, { x: 10, y: 31, z: 10, epoch: 3 });
  assert.equal(game.ui.setBaseBtn.textContent, '🚩 Move Base');
  const sp = hb.spawnPoint();
  assert.ok(sp && Math.abs(sp.x - 10.5) < 0.01 && Math.abs(sp.z - 10.5) < 0.01, 'spawnPoint returns flagged base');
  hb.syncEpoch(4, true);
  assert.equal(hb.pos, null, 'full world reset clears old epoch base flag');
  hb.dispose();
  assert.equal(scene.children.length, 0, 'FreeplayHomeBase disposes cleanly');
}

console.log('PASS verify-base-flag: light/recipe, 3D beacon across all eras, decay immunity, Free Play home base lifecycle.');
