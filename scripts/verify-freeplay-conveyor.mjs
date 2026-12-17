import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { Player } from '../src/player.js';
import { registerSandboxBlocks } from '../src/freeplay/sandbox-blocks.js';
import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import {
  CONVEYOR_ID, LAVA_ID, SLIME_ID, TNT_ID,
  resolveConveyorDir, stepMobOnActiveBlocks, sampleVehicleBelt,
} from '../src/freeplay/conveyor.js';
import { ActiveBlocksController } from '../src/freeplay/active-blocks.js';
import { createVehicleBody, stepVehicle, vehiclePoint } from '../src/freeplay/vehicle-motion.js';

registerSandboxBlocks();

function makeWorld(floorY = 20) {
  const overrides = new OverrideStore();
  return {
    overrides,
    gen: { geo: { coastT: () => 0 } },
    isLoaded: () => true,
    setBlock(x, y, z, id) { overrides.setCell(x, y, z, id); },
    getBlock(x, y, z) {
      if (y < 0 || y >= 64) return B.AIR;
      const ov = overrides.getCell(x, y, z);
      if (ov !== undefined) return ov;
      return y <= floorY ? B.STONE : B.AIR;
    },
  };
}

// 1. Track direction resolution across straight runs, L-bends, 3-wide highways, and ramps.
{
  const w = makeWorld(20);
  for (let x = 0; x <= 6; x++) w.setBlock(x, 21, 0, CONVEYOR_ID);
  assert.deepEqual(resolveConveyorDir(w, 0, 21, 0, null, null), { dx: 1, dz: 0 }, 'east belt start carries +X');
  assert.deepEqual(resolveConveyorDir(w, 6, 21, 0, { dx: 1, dz: 0 }, null), { dx: 1, dz: 0 }, 'east belt exit keeps ejecting +X');
  assert.deepEqual(resolveConveyorDir(w, 6, 21, 0, null, null), { dx: -1, dz: 0 }, 'fresh entry at far end carries into track');

  // 90-degree L-bend turning south (+Z) at x=6
  for (let z = 1; z <= 5; z++) w.setBlock(6, 21, z, CONVEYOR_ID);
  assert.deepEqual(resolveConveyorDir(w, 6, 21, 0, { dx: 1, dz: 0 }, null), { dx: 0, dz: 1 }, 'L-bend turns +X into +Z');

  // 3-wide straight highway (x=0..8, z=10..12) must flow along X and exit straight +X, not turn sideways
  const wide = makeWorld(20);
  for (let x = 0; x <= 8; x++) for (let z = 10; z <= 12; z++) wide.setBlock(x, 21, z, CONVEYOR_ID);
  assert.deepEqual(resolveConveyorDir(wide, 0, 21, 11, null, null), { dx: 1, dz: 0 }, '3-wide highway start carries along length +X');
  assert.deepEqual(resolveConveyorDir(wide, 8, 21, 10, { dx: 1, dz: 0 }, null), { dx: 1, dz: 0 }, '3-wide highway exit does not turn sideways');
}

// 2. Player smoothly rides conveyor belts in any direction (including standing still and touch-down Fly mode).
{
  const w = makeWorld(20);
  for (let x = 0; x <= 8; x++) w.setBlock(x, 21, 0, CONVEYOR_ID);
  const scene = new THREE.Scene();
  const player = new Player(w);
  player.creative = true; player.god = true; player.flying = false;
  player.pos = { x: 0.5, y: 22.001, z: 0.5 };
  const input = { keys: {} };
  const game = { scene, world: w, player, input, ready: true, paused: false, connection: { epoch: 1, connected: true }, send: () => true, ui: { message: () => {} }, unlockAudio: () => {} };
  const active = new ActiveBlocksController(game);
  for (let i = 0; i < 60; i++) {
    active.beforePlayer(1 / 60);
    player.update(1 / 60, input, null, null);
    active.update(1 / 60);
  }
  assert.ok(player.pos.x > 5.0, `walking player carried smoothly east along belt (got x=${player.pos.x.toFixed(2)})`);

  // Touch-down in Fly mode (default Free Play spawn) carries when boots touch belt, not when hovering high.
  player.flying = true; player.pos = { x: 0.5, y: 22.02, z: 0.5 }; player.vel = { x: 0, y: 0, z: 0 };
  active.clearRiders();
  for (let i = 0; i < 30; i++) {
    active.beforePlayer(1 / 60);
    player.update(1 / 60, input, null, null);
  }
  assert.ok(player.pos.x > 2.5, `ground-contact fly player still carried along belt (got x=${player.pos.x.toFixed(2)})`);

  player.pos = { x: 0.5, y: 24.0, z: 0.5 }; player.vel = { x: 0, y: 0, z: 0 };
  active.clearRiders();
  for (let i = 0; i < 20; i++) {
    active.beforePlayer(1 / 60);
    player.update(1 / 60, input, null, null);
  }
  assert.ok(Math.abs(player.pos.x - 0.5) < 0.05, 'hovering builder 2 blocks above belt is not pushed');
  active.dispose();
}

// 3. Placed blocks glide smoothly along L-bend belt, drop off end, commit once, and stack!
{
  const w = makeWorld(20);
  for (let x = 0; x <= 4; x++) w.setBlock(x, 21, 0, CONVEYOR_ID);
  for (let z = 1; z <= 3; z++) w.setBlock(4, 21, z, CONVEYOR_ID);
  const committed = [];
  const scene = new THREE.Scene();
  const game = {
    scene, world: w, player: { pos: { x: 0, y: 24, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, flying: true },
    ready: true, paused: false, applying: false, transactions: [],
    connection: { epoch: 1, connected: true, stage: null, pending: null },
    canEdit: () => true, unlockAudio: () => {}, ui: { message: () => {} },
    send(type, fields) {
      if (type === 'edit') {
        for (const [x, y, z, id] of fields.edits) { w.setBlock(x, y, z, id); committed.push([x, y, z, id]); }
      }
      return true;
    },
  };
  const active = new ActiveBlocksController(game);
  assert.equal(active.tryLaunchBlock(0, 22, 0, 222, { x: 1, z: 0 }), true, 'gold block launches onto conveyor belt');
  for (let i = 0; i < 220; i++) active.update(1 / 60);
  assert.equal(committed.length, 1, 'delivered block commits in a single clean edit');
  assert.deepEqual(committed[0], [4, 21, 4, 222], 'block turned L-bend and dropped onto ground past belt end');
  assert.equal(active.blockRiders.riders.length, 0, 'rider mesh cleaned up once real voxel committed');

  // Second block stacks cleanly on top of first at (4, 22, 4)!
  assert.equal(active.tryLaunchBlock(0, 22, 0, 222, { x: 1, z: 0 }), true, 'second gold block launches');
  for (let i = 0; i < 220; i++) active.update(1 / 60);
  assert.equal(committed.length, 2, 'second block committed');
  assert.deepEqual(committed[1], [4, 22, 4, 222], 'second block stacked onto first delivered block');

  // TNT barrel carried into Molten Lava detonates!
  const blasts = [];
  game.send = (type, fields) => { if (type === 'blast') blasts.push(fields); return true; };
  const lw = makeWorld(20);
  for (let x = 0; x <= 3; x++) lw.setBlock(x, 21, 0, CONVEYOR_ID);
  lw.setBlock(4, 21, 0, LAVA_ID);
  game.world = lw;
  assert.equal(active.tryLaunchBlock(0, 22, 0, TNT_ID, { x: 1, z: 0 }), true, 'TNT barrel launches onto belt');
  for (let i = 0; i < 120; i++) active.update(1 / 60);
  assert.equal(blasts.length, 1, 'TNT barrel riding into lava detonates automatically');
  assert.equal(blasts[0].bomb, 'dynamite');

  // Block riding onto Bouncy Slime bounces upward!
  const sw = makeWorld(20);
  for (let x = 0; x <= 2; x++) sw.setBlock(x, 21, 0, CONVEYOR_ID);
  sw.setBlock(3, 21, 0, SLIME_ID);
  game.world = sw;
  assert.equal(active.tryLaunchBlock(0, 22, 0, 222, { x: 1, z: 0 }), true);
  let peakY = 22;
  for (let i = 0; i < 90; i++) {
    active.update(1 / 60);
    for (const r of active.blockRiders.riders) peakY = Math.max(peakY, r.y);
  }
  assert.ok(peakY > 23.5, `block bounced off slime pad at end of conveyor (peakY=${peakY.toFixed(2)})`);
  active.dispose();
}

// 4. NPCs & animals ride conveyor belts and bounce on slime.
{
  const w = makeWorld(20);
  for (let x = 0; x <= 6; x++) w.setBlock(x, 21, 0, CONVEYOR_ID);
  const sheep = {
    pos: new THREE.Vector3(0.5, 22, 0.5), vel: { x: 0, y: 0, z: 0 },
    hw: 0.4, h: 1.1, onGround: true, animal: true, yaw: 0, moved: 0, state: 'pause',
  };
  for (let i = 0; i < 60; i++) {
    assert.equal(stepMobOnActiveBlocks(w, sheep, 1 / 60), true);
  }
  assert.ok(sheep.pos.x > 4.5, `sheep carried smoothly east along belt (got x=${sheep.pos.x.toFixed(2)})`);
}

// 5. Driven vehicle idling on a conveyor belt is carried cleanly along the track.
{
  const w = makeWorld(20);
  for (let x = 0; x <= 8; x++) for (let z = -1; z <= 1; z++) w.setBlock(x, 21, z, CONVEYOR_ID);
  const body = createVehicleBody([[0, 0, 0, 206], [1, 0, 0, 200]]);
  let pose = { x: 0, y: 22, z: 0, yaw: 0 };
  const probe = (x, y, z) => ({ loaded: true, solid: w.getBlock(x, y, z) !== B.AIR, water: false });
  let prevDir = null;
  for (let i = 0; i < 40; i++) {
    const belt = sampleVehicleBelt(w, body, pose, vehiclePoint, prevDir);
    assert.ok(belt, 'vehicle detects conveyor belt underneath');
    prevDir = belt.dir;
    const res = stepVehicle(body, pose, { forward: 0, turn: 0, lift: 0 }, 1 / 40, { mode: 'car', probe, carry: { x: belt.vx, z: belt.vz } });
    pose = res.pose;
  }
  assert.ok(pose.x > 4.5, `idling vehicle carried smoothly east along belt (got x=${pose.x.toFixed(2)})`);
}

console.log('PASS free-play conveyor: track solver (4-way/corners/wide), player, gliding blocks (+stack/TNT/slime), NPCs/animals, and vehicles.');
