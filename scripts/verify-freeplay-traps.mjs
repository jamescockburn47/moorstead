// Free Play traps: building never sets one off, standing does, and each trap does its job.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B, BLOCKS, isCutout, isSolid } from '../src/defs.js';
import { Player } from '../src/player.js';
import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import { SANDBOX_BLOCKS, registerSandboxBlocks, sandboxTilePixels } from '../src/freeplay/sandbox-blocks.js';
import { ActiveBlocksController } from '../src/freeplay/active-blocks.js';
import { buildShape } from '../src/freeplay/build-shapes.js';
import { TRAP_BLOCKS, TRAP_PARTS, PLATE_ID, TRICK_FLOOR_ID, SPRING_ID, STICKY_ID, CAGE_ID, SHEEP_ID, BARS_ID, FIRE_CAGE_ID, FIRE_BARS_ID } from '../src/freeplay/trap-blocks.js';
import { BURN_SECONDS, CAGE_SECONDS } from '../src/freeplay/trap-fire.js';
import { planCage, planTrickFloor, trapsUnderfoot } from '../src/freeplay/traps.js';

registerSandboxBlocks();
const TNT = 213, FUSE = 229, FLOOR = 20;

// Rows: append-only IDs, unique tiles, complete art, usable as brush material.
assert.deepEqual(TRAP_BLOCKS.map(r => r.id), [230, 231, 232, 233, 234, 235, 236, 237, 238]);
assert.equal(new Set(SANDBOX_BLOCKS.map(r => r.tile)).size, SANDBOX_BLOCKS.length, 'atlas tiles are unique');
for (const row of TRAP_BLOCKS) {
  const px = sandboxTilePixels(row.id);
  for (let i = 3; i < px.length; i += 4) assert.equal(px[i], 255, `${row.name}: opaque tile`);
  assert.equal(buildShape({ shape: 'floor', origin: [0, 10, 0], rotation: 0, block: row.id, size: 3 }).length, 9);
}
assert(isCutout(PLATE_ID) && !isSolid(PLATE_ID), 'the plate is thin: feet rest on the block below it');
assert(TRAP_PARTS.every(id => BLOCKS[id]), 'borrowed parts exist');

function rig() {
  const overrides = new OverrideStore(), sent = [], said = [];
  const world = {
    overrides, gen: { geo: { coastT: () => 0 } }, isLoaded: () => true,
    set(x, y, z, id) { overrides.setCell(x, y, z, id); },
    getBlock(x, y, z) { return y < 0 || y > 63 ? B.AIR : overrides.getCell(x, y, z) ?? (y <= FLOOR ? B.STONE : B.AIR); },
  };
  const player = new Player(world);
  Object.assign(player, { creative: true, god: true, flying: false, pos: { x: 5.5, y: FLOOR + 1.001, z: 0.5 } });
  const input = { keys: {} };
  const game = {
    scene: new THREE.Scene(), world, player, input, ready: true, paused: false, applying: null, transactions: [],
    connection: { connected: true, stage: null, pending: null, epoch: 1 }, ui: { message: t => said.push(t) },
    unlockAudio() {}, canEdit: () => true, fly() { player.flying = !player.flying; },
    send(type, fields) {
      sent.push({ type, ...fields });
      for (const [x, y, z, id] of fields.edits || []) world.set(x, y, z, id);
      if (type === 'blast') world.set(...fields.center, B.AIR);
      return true;
    },
  };
  const active = new ActiveBlocksController(game);
  const run = seconds => { for (let t = 0; t < seconds; t += 1 / 60) { active.beforePlayer(1 / 60); player.update(1 / 60, input, null, null); active.update(1 / 60); } };
  const step = (x, z = 0.5, y = FLOOR + 1.001) => { Object.assign(player.pos, { x, y, z }); player.vel = { x: 0, y: 0, z: 0 }; run(0.1); };
  run(1.2); // settle past the arrival grace period
  return { world, player, input, game, active, run, step, sent, said };
}

// 1. The asked-for trap: TNT in a hole, plate on it, block on the plate.
{
  const r = rig();
  r.world.set(0, FLOOR - 2, 0, TNT); r.world.set(0, FLOOR - 1, 0, PLATE_ID); r.world.set(0, FLOOR, 0, B.GRASS);
  r.run(2);
  assert.equal(r.sent.length, 0, 'building the trap does not set it off');
  r.step(1.5); r.run(1);
  assert.equal(r.sent.length, 0, 'standing next to it does not set it off');
  r.step(0.5);
  assert.equal(r.sent.length, 0, 'there is a moment of warning first');
  r.run(1);
  assert.deepEqual(r.sent, [{ type: 'blast', bomb: 'dynamite', center: [0, FLOOR - 2, 0] }], 'standing on the hiding block blows up the TNT once');
}
// 2. Building it under your own boots, or hovering above it, is safe; landing on it in fly mode is not.
{
  const r = rig();
  r.world.set(5, FLOOR - 2, 0, TNT); r.world.set(5, FLOOR - 1, 0, PLATE_ID);
  r.run(2); assert.equal(r.sent.length, 0, 'a trap finished under a standing player waits');
  r.player.flying = true; r.step(5.5, 0.5, FLOOR + 3); r.run(1);
  assert.equal(r.sent.length, 0, 'flying above it is safe');
  r.step(5.5, 0.5, FLOOR + 1.02); r.run(1);
  assert.equal(r.sent.length, 1, 'landing on it in fly mode counts as standing');
}
// 3. The shared world being busy delays the bang instead of losing it; removing the TNT cancels it.
{
  const r = rig();
  r.world.set(0, FLOOR - 1, 0, TNT); r.world.set(0, FLOOR, 0, PLATE_ID);
  r.game.connection.pending = 'busy'; r.step(0.5, 0.5, FLOOR + 0.001); r.run(2);
  assert.equal(r.sent.length, 0); r.game.connection.pending = null; r.run(0.5);
  assert.equal(r.sent.length, 1, 'a bare plate works, and waits its turn');
  const q = rig();
  q.world.set(0, FLOOR - 2, 0, TNT); q.world.set(0, FLOOR - 1, 0, PLATE_ID);
  q.step(0.5); q.world.set(0, FLOOR - 2, 0, B.STONE); q.run(1);
  assert.equal(q.sent.length, 0, 'no TNT left, no blast');
}
// 4. A plate lights a fuse line beside it, which reaches distant TNT.
{
  const r = rig();
  r.world.set(0, FLOOR - 1, 0, PLATE_ID);
  for (let x = 1; x <= 4; x++) r.world.set(x, FLOOR - 1, 0, FUSE);
  r.world.set(5, FLOOR - 1, 0, TNT);
  r.step(0.5); r.run(2);
  assert.deepEqual(r.sent.map(s => s.center), [[5, FLOOR - 1, 0]]);
}
// 5. Trick floor: joined blocks fall as one bounded edit and the player drops into the pit.
{
  const r = rig();
  for (let x = 0; x < 3; x++) { r.world.set(x, FLOOR, 0, TRICK_FLOOR_ID); for (let y = FLOOR - 4; y < FLOOR; y++) r.world.set(x, y, 0, B.AIR); }
  r.step(1.5); r.run(2);
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].edits.length, 3);
  assert(r.player.pos.y < FLOOR - 3, 'player fell in');
  for (let x = 0; x < 20; x++) for (let z = 10; z < 30; z++) r.world.set(x, FLOOR, z, TRICK_FLOOR_ID);
  const big = planTrickFloor(r.world, 5, FLOOR, 15);
  assert(big.length <= 64 && new Set(big.map(e => e.slice(0, 3).join())).size === big.length, 'fits one server edit');
  r.world.set(0, FLOOR - 2, 40, TRICK_FLOOR_ID); r.world.set(0, FLOOR - 1, 40, PLATE_ID);
  assert.equal(planTrickFloor(r.world, 0, FLOOR - 2, 40).length, 3, 'a hidden trick floor takes its plate and cover with it');
}
// 6. Spring throws you up and away; the war server's soldiers are left alone.
{
  const r = rig();
  r.world.set(0, FLOOR, 0, SPRING_ID); r.player.yaw = 0; r.step(0.5);
  let top = 0; for (let i = 0; i < 60; i++) { r.run(1 / 60); top = Math.max(top, r.player.pos.y); }
  assert(top > FLOOR + 6 && r.player.pos.z > 3, `flung (y ${top}, z ${r.player.pos.z})`);
  const w = rig(); w.game.battle = { me: {} }; w.world.set(0, FLOOR, 0, SPRING_ID); w.step(0.5); w.run(0.3);
  assert(w.player.pos.y < FLOOR + 1.1);
}
// 7. Sticky holds, lets go by itself, lets go sooner when wriggling, and does not re-catch a jump free.
{
  const r = rig();
  r.world.set(0, FLOOR, 0, STICKY_ID); r.step(0.5); r.input.keys.KeyW = true; r.run(3);
  assert(Math.abs(r.player.pos.z - 0.5) < 0.05, 'stuck'); r.run(3);
  assert(Math.abs(r.player.pos.z - 0.5) > 1, 'released');
  const w = rig(); w.world.set(0, FLOOR, 0, STICKY_ID); w.step(0.5);
  for (let i = 0; i < 8; i++) { w.input.keys.Space = true; w.run(0.1); w.input.keys.Space = false; w.run(0.1); }
  w.run(1); assert.equal(w.active.traps.pin, null, 'wriggled free early'); assert(!w.player.flying, 'tapping jump never switches on flight');
}
// 8. Cage closes round you, never replaces a build, and does not fire again inside itself.
{
  const r = rig();
  r.world.set(0, FLOOR, 0, CAGE_ID); r.world.set(1, FLOOR + 1, 0, B.PLANKS); r.step(0.5); r.run(2);
  assert.equal(r.sent.length, 1); assert(r.sent[0].edits.every(e => e[3] === BARS_ID)); assert.equal(r.sent[0].edits.length, 20);
  assert.equal(r.world.getBlock(1, FLOOR + 1, 0), B.PLANKS);
  r.input.keys.KeyW = r.input.keys.Space = true; r.run(3);
  assert(Math.hypot(r.player.pos.x - 0.5, r.player.pos.z - 0.5) < 0.5 && r.player.pos.y < FLOOR + 3, 'cannot walk or jump out');
  assert.equal(r.sent.length, 1);
  assert(planCage(r.world, 0, 62, 0).every(e => e[1] <= 63), 'stays inside the world');
}
// 8b. A fire cage is a cage that burns: alight inside, flames shown, no harm, out soon after leaving or at once in water.
{
  const r = rig(), fire = r.active.traps.fire; r.run(1); assert(!fire.mesh.visible);
  r.world.set(0, FLOOR, 0, FIRE_CAGE_ID); r.run(1); assert.equal(r.sent.length, 0, 'safe to build');
  r.step(0.5); r.run(2);
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].edits.length, 21); assert(r.sent[0].edits.every(e => e[3] === FIRE_BARS_ID));
  assert(fire.playerAlight && fire.mesh.visible && fire.mesh.count > 60 && fire.mesh.count <= 180, `flames (${fire.mesh.count})`);
  r.input.keys.KeyW = r.input.keys.Space = true; r.run(1.5); r.input.keys = {};
  assert(Math.hypot(r.player.pos.x - 0.5, r.player.pos.z - 0.5) < 0.5, 'cannot get out yet'); assert.equal(r.sent.length, 1, 'one cage');
  r.world.set(1, FLOOR + 1, 0, B.PLANKS); r.game.connection.pending = 'busy'; r.active.clearRiders(); r.run(CAGE_SECONDS);
  assert.equal(r.sent.length, 1); r.game.connection.pending = null; r.run(1);
  assert.equal(r.sent.length, 2, 'burns away, even after a dropped connection'); assert(r.sent[1].edits.length === 20 && r.sent[1].edits.every(e => e[3] === B.AIR));
  assert.equal(r.world.getBlock(1, FLOOR + 1, 0), B.PLANKS, 'only its own bars go'); assert.equal(r.world.getBlock(0, FLOOR, 0), FIRE_CAGE_ID, 'the trap is still there for next time');
  assert(fire.playerAlight, 'still smouldering'); r.run(BURN_SECONDS); assert(!fire.playerAlight, 'burnt out'); assert.equal(r.player.health, 20, 'nobody is hurt');
  r.run(12); assert.equal(r.sent.length, 2, 'does not go off again under somebody standing still'); assert.equal(fire.cages.length, 0);
  r.world.set(6, FLOOR + 1, 0, FIRE_BARS_ID); r.step(7.5); r.run(.3); assert(fire.playerAlight, 'touching loose bars'); r.run(9); assert.equal(r.world.getBlock(6, FLOOR + 1, 0), FIRE_BARS_ID, 'built bars stay'); r.world.set(9, FLOOR + 1, 0, B.WATER); r.step(9.5); r.run(.3); assert(!fire.playerAlight, 'water puts it out');
  r.step(100.5); r.run(1); assert(!fire.mesh.visible, 'nothing drawn far away'); r.active.dispose(); assert(!fire.mesh.parent);
  const p = rig(); p.world.set(0, FLOOR - 1, 0, FIRE_CAGE_ID); p.world.set(0, FLOOR, 0, PLATE_ID); p.step(0.5, 0.5, FLOOR + 0.001); p.run(1);
  assert.equal(p.sent.length, 1, 'a pressure plate sets it off too');
}
// 9. Sheep come one command at a time, from a legal height.
{
  const r = rig(); r.world.set(0, FLOOR, 0, SHEEP_ID); r.step(0.5); r.run(2);
  assert.equal(r.sent.length, 3);
  for (const s of r.sent) assert(s.weapon === 'sheep' && Math.hypot(...s.origin.map((v, i) => v - s.center[i])) <= 48);
}
// 10. Arriving in the world on top of a trap is not stepping on it, but stepping back on is.
{
  const r = rig(); r.world.set(0, FLOOR, 0, SHEEP_ID); r.active.clearRiders(); r.step(0.5); r.run(2);
  assert.equal(r.sent.length, 0); r.step(3.5); r.step(0.5); r.run(2); assert.equal(r.sent.length, 3);
  assert.equal(trapsUnderfoot(r.world, { x: 3.5, y: FLOOR + 1.001, z: 0.5 }).traps.length, 0);
}
console.log('PASS freeplay traps: safe building, buried TNT, fuse link, trick floor, spring, sticky, cage, fire cage, sheep and arrival grace');
