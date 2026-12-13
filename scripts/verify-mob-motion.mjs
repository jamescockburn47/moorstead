// Verify centralized mobMotion engine across Main Worlds, Viking, Multiplayer, and Free Play:
//  1. Animals smoothly climb single blocks in ALL 4 directions (+x, -x, +z, -z) across widths.
//  2. Stock barriers (FENCE, GATE, COBBLE) still contain livestock.
//  3. NPCs & animals skirt wide 3-block building walls cleanly around corners instead of ramming walls.
//  4. Free Play NPCs are talkable even while flying high overhead AND pickable by 3D camera ray.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { steerAroundObstacles, stepGroundedMob, canStepUpBlock } from '../src/mobMotion.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';

let passed = 0;
const ok = msg => { passed++; console.log('  ok    ' + msg); };

function makeWorld(blocks = new Map(), groundBlock = B.GRASS) {
  return {
    isLoaded: () => true,
    getBlock: (x, y, z) => {
      if (y <= 0) return groundBlock;
      return blocks.get(`${x},${y},${z}`) ?? B.AIR;
    },
    setBlock: () => {},
  };
}

function addBox(map, x0, x1, y0, y1, z0, z1, id) {
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++)
        map.set(`${x},${y},${z}`, id);
}

// 1. Animals of varying widths (sheep 0.35, cow 0.5, pony 0.55) climb single steps in ALL 4 directions
for (const [name, hw, h, speed] of [['sheep', 0.35, 0.9, 1.5], ['cow', 0.5, 1.2, 1.2], ['pony', 0.55, 1.4, 2.2]]) {
  for (const [dirName, dx, dz, startX, startZ, bx0, bx1, bz0, bz1] of [
    ['+X', 1, 0, 5.5, 5.5, 8, 20, 2, 9],
    ['-X', -1, 0, 14.5, 5.5, -2, 11, 2, 9],
    ['+Z', 0, 1, 5.5, 5.5, 2, 9, 8, 20],
    ['-Z', 0, -1, 5.5, 14.5, 2, 9, -2, 11],
  ]) {
    const blocks = new Map();
    addBox(blocks, bx0, bx1, 1, 1, bz0, bz1, B.GRASS);
    const w = makeWorld(blocks);
    const mob = { pos: { x: startX, y: 1, z: startZ }, vel: { x: 0, y: 0, z: 0 }, hw, h, onGround: true, passGate: false };
    for (let i = 0; i < 180; i++) {
      const steered = steerAroundObstacles(w, mob, Math.atan2(dx, dz), { isAnimal: true, climbBuilt: false, dt: 1 / 30 });
      assert.equal(steered.blocked, false, `${name} ${dirName} must see 1-block grass step as walkable`);
      stepGroundedMob(w, mob, Math.sin(steered.heading) * speed, Math.cos(steered.heading) * speed, 1 / 30, { isAnimal: true, climbBuilt: false });
    }
    const progressed = dx !== 0 ? (mob.pos.x - startX) * dx : (mob.pos.z - startZ) * dz;
    assert.ok(mob.pos.y >= 1.95 && progressed > 3.5,
      `${name} failed 1-block climb in ${dirName}: pos=(${mob.pos.x.toFixed(2)},${mob.pos.y.toFixed(2)},${mob.pos.z.toFixed(2)})`);
  }
  ok(`${name} (hw=${hw}) smoothly climbs 1-block grass steps in all 4 directions (+X, -X, +Z, -Z)`);
}

// 2. Stock barriers still hold penned animals
for (const [label, blk] of [['FENCE', B.FENCE], ['GATE', B.GATE], ['COBBLE', B.COBBLE]]) {
  assert.equal(canStepUpBlock(blk, { isAnimal: true }), false, `animal cannot climb ${label}`);
  const blocks = new Map();
  addBox(blocks, 8, 8, 1, 1, -5, 15, blk);
  const w = makeWorld(blocks);
  const sheep = { pos: { x: 5.5, y: 1, z: 5.5 }, vel: { x: 0, y: 0, z: 0 }, hw: 0.35, h: 0.9, onGround: true, passGate: false };
  for (let i = 0; i < 120; i++) {
    stepGroundedMob(w, sheep, 1.8, 0, 1 / 30, { isAnimal: true, climbBuilt: false });
  }
  assert.ok(sheep.pos.x < 7.7 && sheep.pos.y < 1.2, `sheep must stay behind ${label} (x=${sheep.pos.x}, y=${sheep.pos.y})`);
}
ok('stock barriers (FENCE, GATE, COBBLE) keep livestock penned');

// 3. NPC facing a wide 8-block-wide, 3-block-tall cottage wall skirts cleanly AROUND it to goal behind it
{
  const blocks = new Map();
  // Cottage spanning x=8..11, y=1..3, z=2..9 (8 blocks wide across the NPC's direct path!)
  addBox(blocks, 8, 11, 1, 3, 2, 9, B.STONEBRICK);
  const w = makeWorld(blocks);
  const npc = { id: 'villager-wall-test', pos: { x: 4.5, y: 1, z: 5.5 }, vel: { x: 0, y: 0, z: 0 }, hw: 0.3, h: 1.7, onGround: true, passGate: true };
  const goal = { x: 16.5, z: 5.5 };
  let wallHits = 0;
  for (let i = 0; i < 450; i++) {
    const dx = goal.x - npc.pos.x, dz = goal.z - npc.pos.z;
    if (Math.hypot(dx, dz) < 1.0) break;
    const steered = steerAroundObstacles(w, npc, Math.atan2(dx, dz), { isAnimal: false, climbBuilt: false, dt: 1 / 30 });
    assert.ok(!steered.blocked && steered.heading != null, 'NPC must find detour heading around cottage');
    stepGroundedMob(w, npc, Math.sin(steered.heading) * 2.4, Math.cos(steered.heading) * 2.4, 1 / 30, { isAnimal: false, climbBuilt: false });
    if (npc.hitWall) wallHits++;
  }
  const distToGoal = Math.hypot(goal.x - npc.pos.x, goal.z - npc.pos.z);
  assert.ok(distToGoal < 1.3, `NPC must skirt around the 8-wide cottage to reach goal (dist=${distToGoal.toFixed(2)}, pos=${npc.pos.x.toFixed(1)},${npc.pos.z.toFixed(1)})`);
  assert.ok(wallHits < 5, `NPC must curve smoothly without grinding into wall (wallHits=${wallHits})`);
  ok(`NPC cleanly skirts around an 8-block-wide cottage wall to reach goal behind it (dist=${distToGoal.toFixed(2)}, wallHits=${wallHits})`);
}

// 4. Animal also skirts a cottage wall instead of grinding head-first into it
{
  const blocks = new Map();
  addBox(blocks, 8, 10, 1, 3, 3, 8, B.PLANKS);
  const w = makeWorld(blocks);
  const dog = { id: 'dog-wall', pos: { x: 4.5, y: 1, z: 5.5 }, vel: { x: 0, y: 0, z: 0 }, hw: 0.35, h: 0.8, onGround: true, passGate: false };
  const goal = { x: 14.5, z: 5.5 };
  for (let i = 0; i < 420; i++) {
    const dx = goal.x - dog.pos.x, dz = goal.z - dog.pos.z;
    if (Math.hypot(dx, dz) < 1.1) break;
    const steered = steerAroundObstacles(w, dog, Math.atan2(dx, dz), { isAnimal: true, climbBuilt: false, dt: 1 / 30 });
    stepGroundedMob(w, dog, Math.sin(steered.heading) * 2.2, Math.cos(steered.heading) * 2.2, 1 / 30, { isAnimal: true, climbBuilt: false });
  }
  assert.ok(Math.hypot(goal.x - dog.pos.x, goal.z - dog.pos.z) < 1.4, 'animal skirts around cottage to follow owner');
  ok('animal smoothly skirts around a building wall to reach target on the far side');
}

// 5. Free Play: ambient NPCs are talkable even while player flies 14 blocks overhead + 3D ray-pickable
{
  const terrain = {
    gen: { geo: { villages: [{ name: 'Moorstead', x: 0, z: 0 }] } },
    isLoaded: () => true,
    getBlock: (x, y, z) => (y <= 30 ? B.GRASS : B.AIR),
  };
  const scene = new THREE.Scene();
  const pop = new FreeplayPopulation(scene, terrain, 42);
  const flyingPlayer = { x: 0, y: 45, z: 0 };
  pop.update(0.1, flyingPlayer);
  const activeFolk = pop.members.filter(m => m.rig && !m.animal);
  assert.ok(activeFolk.length >= 4, 'ambient village folk spawn in Free Play');
  const nearWhileFlying = pop.nearestTalkable(flyingPlayer, { x: 0, y: -0.7, z: -0.7 }, 16);
  assert.ok(nearWhileFlying && !nearWhileFlying.animal, 'flying player at y=45 can talk to village NPC at y=31');

  // 3D ray-pick directly at a villager's chest
  const target = activeFolk[0];
  const origin = new THREE.Vector3(target.pos.x, target.pos.y + 4, target.pos.z + 6);
  const aim = new THREE.Vector3(target.pos.x, target.pos.y + 1.0, target.pos.z).sub(origin).normalize();
  const picked = pop.pickNpc(origin, aim, 16);
  assert.equal(picked?.id, target.id, '3D camera ray-pick selects the exact aimed villager');
  pop.dispose();
  ok('Free Play NPCs are talkable while flying overhead and selectable via 3D ray-pick');
}

console.log(`\nCentralized mobMotion & Free Play talk verification: PASS (${passed} suites).`);
