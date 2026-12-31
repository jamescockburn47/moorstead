// Animals are solid: they never share a spot, they bounce when they walk into each other, and a
// bounce never puts one through a fence, off a cliff or into a river (src/animalBump.js).
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { bumpAnimals } from '../src/animalBump.js';
import { Entities } from '../src/entities.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { SheepProjectiles } from '../src/freeplay/weapon-sheep.js';

let passed = 0;
const ok = msg => { passed++; console.log('  ok    ' + msg); };
const DT = 1 / 60, TOP = 21;

function makeWorld(cells = {}) {
  const map = new Map(Object.entries(cells));
  return {
    map, gen: { geo: { villages: [], coastT: () => 0 } }, isLoaded: () => true,
    getBlock: (x, y, z) => map.get(`${x},${y},${z}`) ?? (y >= 0 && y < TOP ? B.GRASS : B.AIR),
  };
}
const gap = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

// Real Free Play animals, put where the test wants them.
function flock(roles, cells) {
  const world = makeWorld(cells), pop = new FreeplayPopulation(new THREE.Scene(), world, 42);
  const ids = roles.map((_, i) => String(i).repeat(32).slice(0, 32));
  pop.apply({ npcs: new Map(roles.map((role, i) => [ids[i], { id: ids[i], role, name: role, home: [i * 6, TOP, 0] }])) });
  const player = { x: 0, y: TOP + 5, z: 12 };
  pop.update(DT, player);
  const all = ids.map(id => pop.custom.get(id));
  for (const m of all) assert(m.rig && m.pos, 'every animal turned up');
  const put = (m, x, z, yaw = 0) => { m.pos.set(x, TOP, z); Object.assign(m.vel, { x: 0, y: 0, z: 0 }); Object.assign(m, { yaw, goal: null, state: 'pause', timer: 999 }); };
  const walk = (m, x, z) => Object.assign(m, { state: 'stroll', timer: 60, path: null, goal: { x, y: TOP, z } });
  const run = (seconds, each) => { for (let t = 0; t < seconds; t += DT) { pop.update(DT, player); each?.(t); } };
  return { world, pop, all, put, walk, run, player };
}

// 1. Head on: every pair of kinds bounces back and never passes through.
for (const [one, two] of [['sheep', 'sheep'], ['sheep', 'cow'], ['cow', 'cow'], ['pony', 'dog'], ['dog', 'sheep'], ['pony', 'cow']]) {
  const f = flock([one, two]), [a, b] = f.all;
  f.put(a, -3, 0.5, Math.PI / 2); f.put(b, 3, 0.5, -Math.PI / 2); f.walk(a, 8, 0.5); f.walk(b, -8, 0.5);
  let hit = null, after = 0, crossed = false;
  f.run(5, t => {
    if (a.bounce && b.bounce && hit == null) hit = { t, gap: gap(a, b) };
    if (hit && t < hit.t + 0.6) after = Math.max(after, gap(a, b));
    if (a.pos.x > b.pos.x && Math.abs(a.pos.z - b.pos.z) < 0.5) crossed = true;
  });
  assert(hit, `${one} and ${two} bump`);
  assert(after > hit.gap + 0.5, `${one} and ${two} visibly bounce apart (${hit.gap.toFixed(2)} to ${after.toFixed(2)})`);
  assert(!crossed, `${one} and ${two} never pass through each other`);
}
ok('animals walking into each other bounce apart, whatever kind they are');

// 2. The lighter one goes further.
{
  const f = flock(['dog', 'cow']), [dog, cow] = f.all;
  f.put(dog, -3, 0.5, Math.PI / 2); f.put(cow, 0, 0.5, Math.PI / 2); f.walk(dog, 8, 0.5);
  let from = null, dogBack = 0, cowOn = 0;
  f.run(4, () => {
    if (dog.bounce && !from) from = { dog: dog.pos.x, cow: cow.pos.x };
    if (from && dog.bounce) { dogBack = Math.max(dogBack, from.dog - dog.pos.x); cowOn = Math.max(cowOn, cow.pos.x - from.cow); }
  });
  assert(dogBack > cowOn * 2, `dog thrown back ${dogBack.toFixed(2)}, cow moved ${cowOn.toFixed(2)}`);
  ok('a dog bounces off a cow much further than the cow moves');
}

// 3. Put on top of each other, a crowd sorts itself out and then stays still.
{
  const f = flock(Array(6).fill('sheep'));
  f.all.forEach((m, i) => f.put(m, 0.5 + i * 0.05, 0.5, i));
  f.run(4);
  for (const a of f.all) for (const b of f.all) if (a !== b) assert(gap(a, b) > 0.9, `still overlapping: ${gap(a, b).toFixed(2)}`);
  const was = f.all.map(m => [m.pos.x, m.pos.z]);
  f.run(2);
  f.all.forEach((m, i) => assert(Math.hypot(m.pos.x - was[i][0], m.pos.z - was[i][1]) < 0.05, 'nobody jitters'));
  ok('six sheep in one spot spread out and settle');
}

// 4. A small crowded pen: no one gets out, nobody ends up in a fence.
{
  const cells = {};
  for (let i = -3; i <= 3; i++) for (const [x, z] of [[i, -3], [i, 3], [-3, i], [3, i]]) cells[`${x},${TOP},${z}`] = B.FENCE;
  const f = flock(['sheep', 'cow', 'pony', 'dog', 'sheep'], cells);
  f.all.forEach((m, i) => f.put(m, -1 + i * 0.6, 0.5, i));
  let bumps = 0;
  const steps = 60 * 60;
  for (let i = 0; i < steps; i++) {
    if (i % 90 === 0) f.all.forEach((m, n) => f.walk(m, Math.cos(i + n * 2) * 2, Math.sin(i * 1.7 + n) * 2));
    f.pop.update(DT, f.player);
    if (f.all.some(m => m.bounce)) bumps++;
    for (const m of f.all) assert(m.pos.x > -2 && m.pos.x < 3 && m.pos.z > -2 && m.pos.z < 3 && m.pos.y < TOP + 0.9, `${m.role} left the pen at ${m.pos.toArray()}`);
  }
  assert(bumps > 0);
  ok('a crowded pen holds for a minute of bumping');
}

// 5. Cliffs and rivers: the one at the edge is not knocked over it.
for (const [what, id] of [['cliff', B.AIR], ['river', B.WATER]]) {
  const cells = {};
  for (let x = 1; x < 12; x++) for (let z = -8; z < 9; z++) for (let y = TOP - 6; y < TOP; y++) cells[`${x},${y},${z}`] = id;
  const f = flock(['cow', 'sheep'], cells), [cow, sheep] = f.all;
  f.put(cow, -3, 0.5, Math.PI / 2); f.put(sheep, 0.4, 0.5, 0); f.walk(cow, 0.8, 0.5);
  let met = false;
  f.run(5, () => { met ||= cow.bumpRest > 0; assert(sheep.pos.x < 1 && sheep.pos.y > TOP - 0.5, `sheep went into the ${what}`); });
  assert(met, `they met at the ${what}`);
}
ok('nobody is bounced off a cliff or into a river');

// 6. One stuck in a trap stays put, and the other still bounces off.
{
  const f = flock(['cow', 'sheep']), [cow, sheep] = f.all;
  f.put(cow, -3, 0.5, Math.PI / 2); f.put(sheep, 0.5, 0.5, 0); sheep.recovery = 60; f.walk(cow, 8, 0.5);
  let bounced = false; f.run(4, () => { bounced ||= !!cow.bounce; });
  assert(bounced && Math.hypot(sheep.pos.x - 0.5, sheep.pos.z - 0.5) < 1e-6);
  ok('an animal stuck in a trap is not knocked out of it');
}

// 7. One high above another is not touching it, and neither are villagers.
{
  const world = makeWorld(), at = (y, extra) => ({ role: 'sheep', hw: 0.4, h: 1.1, yaw: 0, vel: { x: 0, y: 0, z: 0 }, pos: { x: 0.5, y, z: 0.5 }, ...extra });
  const low = at(TOP), high = at(TOP + 3); bumpAnimals(world, [low, high], DT);
  assert(low.pos.x === 0.5 && high.pos.x === 0.5);
  const f = flock(['farmer', 'sheep']), [farmer, sheep] = f.all;
  f.put(farmer, 0.5, 0.5); f.put(sheep, 0.6, 0.5); f.run(1);
  assert(Math.abs(sheep.pos.x - 0.6) < 0.01 && !sheep.bounce);
  ok('only animals at the same height count, and villagers are left out');
}

// 8. Sheep fired from the sheep weapon are solid once they land.
{
  const f = flock(['cow']), [cow] = f.all, game = { scene: new THREE.Scene(), world: f.world };
  const shot = new SheepProjectiles(game);
  f.put(cow, 0.5, 0.5, Math.PI / 2); cow.recovery = 60;
  assert(shot.launch([-9, TOP, 0], [-2, TOP, 0]));
  let bounced = false;
  for (let t = 0; t < 8; t += DT) {
    shot.update(DT); f.pop.update(DT, f.player, null, 0, shot.walking());
    const s = shot.slots[0]; bounced ||= !!s.bounce;
    if (s.active && s.landed) assert(gap(s, cow) > 0.8, 'the fired sheep is not inside the cow');
  }
  assert(bounced); ok('a fired sheep bounces off a cow after landing');
}

// 9. The other worlds: the real 1900/Viking animal loop uses the same rule.
{
  const world = makeWorld();
  Object.assign(world, { nearLight: () => false, isMeshed: () => true });
  world.gen.height = () => TOP - 1;
  Object.assign(world.gen.geo, { railInfo: () => null, inVillage: () => false, nearestShelter: () => null });
  const ents = new Entities(new THREE.Scene(), world), player = { pos: { x: 0, y: TOP, z: 14 }, yaw: 0, creative: true, pets: [], countItem: () => 0 };
  ents.trySpawns = ents.ensureHarbourCobles = ents.seedFoldLivestock = () => {};
  const a = ents.spawnMob('sheep', -2.5, TOP, 0.5), b = ents.spawnMob('cow', 2.5, TOP, 0.5);
  let bounced = false;
  for (let t = 0; t < 6; t += DT) {
    if (!bounced) for (const [m, yaw] of [[a, 0], [b, Math.PI]]) Object.assign(m, { state: 'wander', stateTimer: 9, wanderYaw: yaw, resting: false, restT: 99 });
    ents.updateMobs(DT, player, false, null);
    bounced ||= !!(a.bounce && b.bounce);
    assert(gap(a, b) > 0.8, 'never inside each other');
  }
  assert(bounced); ok('sheep and cows bounce in the 1900 and Viking worlds too');

  const ewe = ents.spawnMob('sheep', 20, TOP, 0.5), other = ents.spawnMob('sheep', 20.9, TOP, 0.5);
  ewe.herding = other.herding = true; ewe.pos.x = 20; other.pos.x = 20.9;
  assert.equal(bumpAnimals(world, [ewe, other], DT), 0);
  assert(ewe.pos.x === 20 && other.pos.x === 20.9, 'a driven flock may squeeze up');
  ok('a flock being herded still squeezes through a gate');
}

// 10. Cheap enough for the biggest crowd Free Play shows, packed tight.
{
  const world = makeWorld(), herd = Array.from({ length: 100 }, (_, i) => ({ role: ['sheep', 'cow', 'pony', 'dog'][i % 4], hw: 0.4, h: 1.1, yaw: i, vel: { x: 0, y: 0, z: 0 }, pos: { x: (i % 10) * 1.6, y: TOP, z: Math.floor(i / 10) * 1.6 } }));
  for (let i = 0; i < 100; i++) bumpAnimals(world, herd, DT);
  const from = performance.now(); for (let i = 0; i < 600; i++) bumpAnimals(world, herd, DT);
  const ms = (performance.now() - from) / 600;
  assert(ms < 1.5, `${ms.toFixed(3)} ms a frame`);
  ok(`100 animals packed together take ${ms.toFixed(3)} ms a frame`);
}
console.log(`verify-animal-bump: ${passed} passed`);
