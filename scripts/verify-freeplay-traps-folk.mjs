// Villagers and animals set Free Play traps off by really walking onto them, and are caught.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { Player } from '../src/player.js';
import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import { registerSandboxBlocks } from '../src/freeplay/sandbox-blocks.js';
import { ActiveBlocksController } from '../src/freeplay/active-blocks.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { bombById } from '../src/freeplay/catalogue.js';
import { PLATE_ID, TRICK_FLOOR_ID, SPRING_ID, STICKY_ID, CAGE_ID, SHEEP_ID, BARS_ID, FIRE_CAGE_ID, FIRE_BARS_ID } from '../src/freeplay/trap-blocks.js';
import { planCage } from '../src/freeplay/traps.js';

registerSandboxBlocks();
const TNT = 213, FLOOR = 20, TOP = FLOOR + 1, DT = 1 / 30;

// A flat moor with one real resident, driven by the real population and trap code.
function rig(role, { profile = null, playerX = 12, peers = [] } = {}) {
  const overrides = new OverrideStore(), sent = [], said = [], shouts = [];
  const world = {
    overrides, gen: { geo: { villages: [], coastT: () => 0 } }, isLoaded: () => true,
    set(x, y, z, id) { overrides.setCell(x, y, z, id); },
    getBlock(x, y, z) { return y < 0 || y > 63 ? B.AIR : overrides.getCell(x, y, z) ?? (y <= FLOOR ? B.STONE : B.AIR); },
  };
  const scene = new THREE.Scene(), player = new Player(world);
  Object.assign(player, { creative: true, god: true, flying: true, pos: { x: playerX, y: TOP + 6, z: 0.5 } });
  const population = new FreeplayPopulation(scene, world, 42);
  const game = {
    scene, world, player, population, input: { keys: {} }, ready: true, paused: false, applying: null, transactions: [],
    connection: { connected: true, stage: null, pending: null, epoch: 1 }, ui: { message: t => said.push(t) },
    npcChat: { speak: (m, text) => shouts.push(text) }, peers: { locations: () => peers },
    unlockAudio() {}, canEdit: () => true, fly() {},
    send(type, fields) {
      sent.push({ type, ...fields });
      for (const [x, y, z, id] of fields.edits || []) world.set(x, y, z, id);
      if (type === 'blast') {
        const [x, y, z] = fields.center, bomb = bombById(fields.bomb);
        world.set(x, y, z, B.AIR);
        population.blast({ x, y, z, radius: bomb.radius, depth: bomb.depth, id: String(sent.length) });
      }
      return true;
    },
  };
  population.apply({ npcs: new Map([['a'.repeat(32), { id: 'a'.repeat(32), role, name: 'Daisy', home: [-3, TOP, 0], profile }]]) });
  const active = new ActiveBlocksController(game), m = population.customList()[0];
  let onTick = null;
  const run = seconds => { for (let t = 0; t < seconds; t += DT) { active.update(DT); population.update(DT, player.pos); onTick?.(); } };
  run(1.2);
  assert(m.rig && m.pos, `${role} lives here`);
  const put = (x, z = 0.5) => { m.pos.set(x, TOP, z); m.vel.x = m.vel.y = m.vel.z = 0; m.goal = null; m.state = 'pause'; m.timer = 99; run(DT * 2); };
  // Walk east along z=0.5 with the ordinary steering.
  const walk = (seconds, to = 6) => { m.state = 'stroll'; m.timer = 60; m.path = null; m.goal = { x: to, y: TOP, z: 0.5 }; m.yaw = Math.PI / 2; run(seconds); };
  return { world, player, game, population, active, m, run, put, walk, sent, said, shouts, watch: f => { onTick = f; } };
}
const FOLK = ['farmer', 'child', 'sheep', 'cow', 'pony', 'dog', 'rider'];

// 1. The asked-for TNT trap, sprung by everybody, and it throws them.
for (const role of FOLK) {
  const r = rig(role); r.put(-2.5);
  r.world.set(0, FLOOR - 2, 0, TNT); r.world.set(0, FLOOR - 1, 0, PLATE_ID); r.world.set(0, FLOOR, 0, B.GRASS);
  r.run(1); assert.equal(r.sent.length, 0, `${role}: beside the trap is safe`);
  let flew = false; r.watch(() => { flew ||= !!r.m.launch; });
  r.walk(4);
  assert.deepEqual(r.sent, [{ type: 'blast', bomb: 'dynamite', center: [0, FLOOR - 2, 0] }], `${role} sets off TNT once`);
  assert(flew, `${role} is thrown by the blast`);
  assert(r.said.some(t => /set off a TNT trap/.test(t)));
}
// 2. Spring: flung high, back the way they came, and back to normal afterwards.
for (const role of FOLK) {
  const r = rig(role); r.put(-2.5); r.world.set(0, FLOOR, 0, SPRING_ID);
  let top = 0, landed = null;
  r.watch(() => { top = Math.max(top, r.m.pos.y); if (r.m.launch) landed = r.m.launch.target; });
  r.walk(6);
  assert(top > TOP + 6, `${role} flung to ${top}`); assert(landed.x < -4, `${role} thrown back`);
  assert(!r.m.launch && r.m.pos.y === TOP, `${role} lands safely`); assert.equal(r.sent.length, 0);
}
// 3. Sticky: held about five seconds, then walks off without being caught again.
for (const role of ['farmer', 'sheep']) {
  const r = rig(role); r.put(-1.5); r.world.set(0, FLOOR, 0, STICKY_ID);
  r.walk(2.5); const x = r.m.pos.x; assert(x > 0 && x < 1, `${role} stuck at ${x}`);
  r.run(2); assert(Math.abs(r.m.pos.x - x) < 0.05, `${role} still stuck`);
  r.run(3); r.walk(4); assert(r.m.pos.x > 2, `${role} walks free (${r.m.pos.x})`);
  assert.equal(r.said.filter(t => /sticky/.test(t)).length, 1);
}
// 4. Cage: nobody of any size gets out, is lifted onto the roof, or rings it twice.
for (const [role, profile] of [...FOLK.map(f => [f, null]), ['villager', { ageGroup: 'baby', age: 1, gender: 'girl' }]]) {
  const r = rig(role, { profile }); r.put(-1.5); r.world.set(0, FLOOR, 0, CAGE_ID);
  r.walk(profile ? 8 : 4);
  assert.equal(r.sent.length, 1, `${role}: one cage`); assert(r.sent[0].edits.every(e => e[3] === BARS_ID));
  for (const [x, z] of [[8, 0.5], [-8, 0.5], [0.5, 8], [0.5, -8]]) { r.m.state = 'stroll'; r.m.timer = 9; r.m.goal = { x, y: TOP, z }; r.run(3); }
  assert(Math.floor(r.m.pos.x) === 0 && Math.floor(r.m.pos.z) === 0 && Math.abs(r.m.pos.y - TOP) < 0.1, `${role} stays caged (${r.m.pos.toArray()})`);
  assert.equal(r.sent.length, 1);
  // Breaking one side frees them.
  if (role === 'farmer') { r.world.set(1, TOP, 0, B.AIR); r.world.set(1, TOP + 1, 0, B.AIR); r.walk(4); assert(r.m.pos.x > 1.5, 'let out'); }
}
// 4b. A fire cage holds them alight, then burns away and lets them go.
for (const role of FOLK) {
  const r = rig(role), { alight } = r.active.traps.fire; r.put(-1.5); r.world.set(0, FLOOR, 0, FIRE_CAGE_ID);
  let burnt = false; r.watch(() => { burnt ||= alight.has(r.m); });
  r.walk(9); r.watch(null);
  assert.equal(r.sent.length, 2, `${role}: one fire cage, up and gone`); assert(r.sent[0].edits.every(e => e[3] === FIRE_BARS_ID));
  assert(burnt, `${role} on fire`); assert(r.sent[1].edits.every(e => e[3] === B.AIR));
  assert(r.said.some(t => /set off a fire cage/.test(t))); r.walk(6, 9); assert(r.m.pos.x > 1.5, `${role} let go (${r.m.pos.x})`); assert(!alight.has(r.m), `${role} no longer alight`);
}
// 5. Trick floor drops them in the pit; sheep fall in a flock of three, and the trap then rests.
{
  const r = rig('farmer'); r.put(-1.5);
  for (let x = 0; x < 3; x++) { r.world.set(x, FLOOR, 0, TRICK_FLOOR_ID); for (let y = FLOOR - 4; y < FLOOR; y++) r.world.set(x, y, 0, B.AIR); }
  r.walk(3); assert.equal(r.sent.length, 1); assert(r.m.pos.y < FLOOR - 3, `fell in (${r.m.pos.y})`);
  const s = rig('cow'); s.put(-1.5); s.world.set(0, FLOOR, 0, SHEEP_ID); s.walk(3); s.run(2);
  assert.equal(s.sent.length, 3); assert(s.sent.every(c => c.weapon === 'sheep'));
  s.put(3.5); s.put(0.5); s.run(3); assert.equal(s.sent.length, 3, 'one trap cannot flood the server');
  s.run(20); s.put(3.5); s.put(0.5); s.run(3); assert.equal(s.sent.length, 6, 'and works again later');
}
// 6. Building under somebody is safe. Nothing goes off far from the player, mid-war, or paused.
{
  const under = rig('sheep'); under.put(0.5); under.world.set(0, FLOOR, 0, SHEEP_ID); under.run(3); assert.equal(under.sent.length, 0);
  const far = rig('sheep', { playerX: 80 }); far.put(-1.5); far.world.set(0, FLOOR, 0, SHEEP_ID); far.walk(4); assert.equal(far.sent.length, 0);
  const war = rig('sheep'); war.game.battle = { me: {} }; war.put(-1.5); war.world.set(0, FLOOR, 0, SHEEP_ID); war.walk(4); assert.equal(war.sent.length, 0);
}
// 7. Two players watching: only the nearer one's browser tells the server, but both see a fling.
{
  const near = rig('sheep', { peers: [{ x: 30, y: TOP, z: 0 }] }); near.put(-1.5); near.world.set(0, FLOOR, 0, SHEEP_ID); near.walk(4); assert.equal(near.sent.length, 3);
  const other = rig('sheep', { peers: [{ x: 3, y: TOP, z: 0 }] }); other.put(-1.5); other.world.set(0, FLOOR, 0, SHEEP_ID); other.walk(4); assert.equal(other.sent.length, 0);
  const fling = rig('sheep', { peers: [{ x: 3, y: TOP, z: 0 }] }); fling.put(-1.5); fling.world.set(0, FLOOR, 0, SPRING_ID); fling.walk(2); assert(fling.said.some(t => /spring/.test(t)));
}
// 8. A cage never puts bars through a player standing beside the villager.
{
  const r = rig('farmer'); r.put(-1.5); r.world.set(0, FLOOR, 0, CAGE_ID);
  Object.assign(r.player.pos, { x: 1.5, y: TOP, z: 0.5 }); r.walk(3);
  assert.equal(r.sent.length, 1); assert(!r.sent[0].edits.some(([x, y, z]) => x === 1 && z === 0 && y < TOP + 2));
  assert.equal(planCage(r.world, 0, 40, 0).length, 21, 'the player cage is unchanged');
}
console.log('PASS freeplay folk traps: villagers, children, animals and riders set off and are caught by every trap');
