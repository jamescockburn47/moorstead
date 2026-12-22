// Verify Free Play custom NPC creator, profiles, routines, personalities, facial expressions,
// mood persistence (grumpy until apology), baby carrying/crawling, daily outfit swaps,
// animal personalities & pen spawners, protocol sync, and clean disposal.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { FREEPLAY } from '../src/freeplay/config.js';
import { FreeplayConnection } from '../src/freeplay/connection.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { NPC_CATALOGUE, validNpc, defaultNpcName, fallbackRemark } from '../src/freeplay/npc-catalogue.js';
import {
  normalizeProfile, validNpcProfile, analyzePersonality,
  personalitiesClash, classifyPlayerMessage,
} from '../src/freeplay/npc-profile.js';
import { FreeplayNpcChat } from '../src/freeplay/npc-chat.js';
import { FreeplayNpcVoice } from '../src/freeplay/npc-voice.js';
import { registerSandboxBlocks, DOOR_CLOSED_ID, DOOR_OPEN_ID } from '../src/freeplay/sandbox-blocks.js';
import { placeDoorEdits, toggleDoorEdits, breakDoorEdits, NpcDoorController } from '../src/freeplay/doors.js';
import { hasRoofAbove, findVoxelPath, senseNpcEnvironment } from '../src/freeplay/npc-pathfind.js';
import { resolveAiGoal } from '../src/freeplay/npc-ai-mind.js';
import { HighlightStore } from '../src/freeplay/highlighter-store.js';
import { pickSmartGoal, advanceRouteGoal, recoverStuckRoute } from '../src/freeplay/npc-brain.js';
import { indoorFloorAt, spawnSpotForNpc } from '../src/freeplay/population-ground.js';

registerSandboxBlocks();

assert.ok(NPC_CATALOGUE.length >= 20, 'catalogue offers town folk, knight, animals, and pen spawners');
assert.ok(NPC_CATALOGUE.some(r => r.id === 'rider' && r.mounted), 'includes mounted horse rider');
assert.ok(NPC_CATALOGUE.some(r => r.id === 'knight' && r.knight), 'includes knight role');
assert.ok(NPC_CATALOGUE.some(r => r.id === 'spawner-sheep' && r.spawner), 'includes animal pen spawner');

const customProfile = normalizeProfile({
  ageGroup: 'child', age: 9, gender: 'girl', parents: 'Martha & Bram',
  friends: ['Alfie'], family: 'Martha, Bram, Baby Pip',
  dream: 'a brave knight', hobby: 'painting moorland ponies',
  personality: 'cheeky and curious',
  routines: { morning: 'bake scones', midday: 'play by the river', afternoon: 'visit Alfie', evening: 'rest at home' },
  clothesSeed: 424242, hairStyle: 1,
}, 'knight');
assert.ok(validNpcProfile(customProfile), 'normalized custom profile validates');
assert.ok(analyzePersonality('cheeky and curious').cheeky > 0.7);
assert.ok(analyzePersonality('shy and quiet').shy > 0.7);
assert.ok(personalitiesClash('grumpy and strict', 'silly and cheeky'), 'clashing personalities detected');
assert.equal(classifyPlayerMessage('You are horrible and mean!').tone, 'unkind');
assert.equal(classifyPlayerMessage('I am really sorry!').tone, 'apology');
assert.equal(classifyPlayerMessage('Want to hear a funny banana joke?').expression, 'laugh');
assert.equal(classifyPlayerMessage('Boo! Surprise!').expression, 'surprised');

const goodNpc = { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', role: 'rider', name: 'Jonty', home: [4, 31, 4] };
const childNpc = { id: '22334455667788990011aabbccddeeff', role: 'knight', name: 'Daisy', home: [8, 31, 4], profile: customProfile };
const babyNpc = {
  id: '33445566778899001122aabbccddeeff', role: 'villager', name: 'Pip', home: [6, 31, 4],
  profile: normalizeProfile({ ageGroup: 'baby', age: 1, gender: 'boy', parents: 'Bram', personality: 'happy' }, 'villager'),
};
const spawnerNpc = {
  id: '44556677889900112233aabbccddeeff', role: 'spawner-sheep', name: 'Sheep Pen', home: [12, 31, 6],
  profile: normalizeProfile({ animalPersonality: 'playful and bouncy', spawner: true }, 'spawner-sheep'),
};

assert.ok(validNpc(goodNpc), 'valid legacy NPC passes protocol check');
assert.ok(validNpc(childNpc), 'valid custom-profile knight passes protocol check');
assert.ok(validNpc(spawnerNpc), 'valid pen spawner passes protocol check');
assert.ok(!validNpc({ ...goodNpc, role: 'dragon' }), 'unknown role refused');
assert.ok(!validNpc({ ...goodNpc, home: [4, 99, 4] }), 'out-of-bounds y refused');
assert.ok(defaultNpcName('blacksmith', 'seed-1').length > 3);
assert.ok(fallbackRemark('knight', () => 0.2).length > 5);

// Connection sync test for npc-snapshot, npc-delta & legacy fallback
class Socket {
  constructor() { this.readyState = 1; this.sent = []; Socket.last = this; }
  send(t) { this.sent.push(JSON.parse(t)); }
  close() {}
}
const auth = { acct: 'npc1', name: 'Henry', room: FREEPLAY.room, token: 'synthetic-npc-token-123' };
const transfers = [];
const net = new FreeplayConnection(auth, { state() {}, error() {}, transaction: t => transfers.push(t) }, Socket);
try {
  net.connect();
  Socket.last.onopen();
  net.receive({
    type: 'init', protocol: 1, contentVersion: FREEPLAY.contentVersion, minContentVersion: FREEPLAY.contentVersion,
    freeplay: true, room: FREEPLAY.room, seed: FREEPLAY.seed, epoch: 1, revision: 0,
    history: [], checkpoint: false, players: [], vehicleCount: 0, npcCount: 1, count: 0,
  });
  net.receive({ type: 'npc-snapshot', npc: goodNpc });
  net.receive({ type: 'ready', epoch: 1, revision: 0 });
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].npcs.size, 1);
  assert.equal(transfers[0].npcs.get(goodNpc.id).role, 'rider');

  const npc2 = { id: '11223344556677889900aabbccddeeff', role: 'blacksmith', name: 'Bram', home: [6, 31, 4] };
  net.receive({ type: 'begin', epoch: 1, revision: 1, requestId: 'req-123456', kind: 'npc-spawn', actor: 'Henry', replace: false, count: 0, vehicleCount: 0, npcCount: 4 });
  net.receive({ type: 'npc-delta', epoch: 1, revision: 1, npcId: npc2.id, npc: npc2 });
  net.receive({ type: 'npc-delta', epoch: 1, revision: 1, npcId: childNpc.id, npc: childNpc });
  net.receive({ type: 'npc-delta', epoch: 1, revision: 1, npcId: babyNpc.id, npc: babyNpc });
  net.receive({ type: 'npc-delta', epoch: 1, revision: 1, npcId: spawnerNpc.id, npc: spawnerNpc });
  net.receive({ type: 'commit', epoch: 1, revision: 1, requestId: 'req-123456', history: [], checkpoint: false });
  assert.equal(transfers[1].npcs.get(npc2.id).name, 'Bram');
  assert.equal(transfers[1].npcs.get(childNpc.id).profile.dream, 'a brave knight');

  // Legacy worldsvc fallback check: if server rejects profile with code='shape', client waits past 100ms rate limit and retries cleanly
  net.command('npc-spawn', { role: 'knight', name: 'Sir Pip', pos: [4, 31, 4], profile: customProfile });
  net.receive({ type: 'error', code: 'shape', message: 'Unexpected fields' });
  await new Promise(r => setTimeout(r, 260));
  const retry = Socket.last.sent.at(-1);
  assert.equal(retry.type, 'npc-spawn');
  assert.equal(retry.role, 'guard');
  assert.equal(retry.profile, undefined);
  assert.equal(net.legacyNpcSpawn, true);
} finally {
  net.dispose();
}

// Population simulation: rider, parent Bram, custom child Daisy, baby Pip (carried by Bram!), and Sheep Pen Spawner
const terrain = {
  gen: { geo: { villages: [] } },
  isLoaded: () => true,
  getBlock: (x, y, z) => (y <= 30 ? B.STONE : B.AIR),
};
const scene = new THREE.Scene();
const pop = new FreeplayPopulation(scene, terrain, 42);
pop.apply(transfers[0]);
pop.apply(transfers[1]);
const player = { x: 6, y: 31, z: 5 };
for (let i = 0; i < 80; i++) pop.update(0.1, player);

assert.equal(pop.stats().custom, 5);
const rider = pop.custom.get(goodNpc.id);
assert.ok(rider.rig && rider.rig.mounted && rider.rig.riderBody, 'mounted rider builds pony + seated rider rig');
const baby = pop.custom.get(babyNpc.id);
assert.equal(baby.carriedBy, 'Bram', 'baby is carried by parent Bram');
assert.ok(pop.penAnimals.length >= 1, 'pen spawner automatically spawns animals inside the pen');

// Chat emotion & question-answering verification (grumpy stays grumpy until apology!)
const chat = new FreeplayNpcChat({ world: terrain, population: pop, player: { pos: player }, settings: { muted: true }, active: true });
chat.brainFailedUntil = Date.now() + 60000;
const daisy = pop.custom.get(childNpc.id);
const ageReply = await chat.reply(daisy, 'How old are you?', 'Henry');
assert.ok(ageReply.includes('9'), `answers exact age question (got: ${ageReply})`);
const unkindReply = await chat.reply(daisy, 'You are horrible and boring!', 'Henry');
assert.equal(daisy.mood, 'grumpy');
assert.equal(daisy.expression, 'frown');
assert.ok(unkindReply.length > 5);
// Stays grumpy on neutral chat until player says sorry or something nice
await chat.reply(daisy, 'Hello there', 'Henry');
assert.equal(daisy.mood, 'grumpy', 'stays grumpy until apology or kindness');
await chat.reply(daisy, 'I am really sorry!', 'Henry');
assert.equal(daisy.mood, 'happy', 'forgiving apology clears grumpy mood');
assert.equal(daisy.expression, 'smile');
await chat.reply(daisy, 'Want to hear a funny banana joke?', 'Henry');
assert.equal(daisy.expression, 'laugh');
await chat.reply(daisy, 'Boo! Surprise!', 'Henry');
assert.equal(daisy.expression, 'surprised');

// Voice defaults to speech bubbles only (enabled === false), while voice params still differentiate ages
const voice = new FreeplayNpcVoice({ settings: { muted: true } });
assert.equal(voice.enabled, false, 'speech bubbles only by default');
assert.ok(voice.voiceParams(baby).pitch > voice.voiceParams(daisy).pitch, 'baby voice is higher pitched than child');
assert.ok(voice.voiceParams(daisy).pitch > voice.voiceParams(pop.custom.get('11223344556677889900aabbccddeeff')).pitch, 'child voice is higher pitched than adult');

// Interactive 2-block Wooden Doors + 3D Voxel A* pathfinding in & out of a real walled house!
const houseCells = new Map();
const hKey = (x, y, z) => `${x},${y},${z}`;
const houseWorld = {
  isLoaded: () => true,
  getBlock: (x, y, z) => {
    const ov = houseCells.get(hKey(x, y, z));
    if (ov !== undefined) return ov;
    return y <= 30 ? B.STONE : B.AIR;
  },
  applyEdits(edits) { for (const [x, y, z, id] of edits) houseCells.set(hKey(x, y, z), id); },
};
// Build a 5x5 walled house (x=10..14, z=10..14, floor y=30, walls y=31..33, roof y=34) with ONE closed door at (12, 31..32, 10)
for (let x = 10; x <= 14; x++) for (let z = 10; z <= 14; z++) {
  houseCells.set(hKey(x, 34, z), B.PLANKS);
  if (x === 10 || x === 14 || z === 10 || z === 14) {
    for (let y = 31; y <= 33; y++) houseCells.set(hKey(x, y, z), B.STONEBRICK);
  }
}
houseCells.set(hKey(12, 31, 10), B.AIR); houseCells.set(hKey(12, 32, 10), B.AIR);
// Before placing a wooden front door: NO DOOR = NO HOUSE!
const envNoDoor = senseNpcEnvironment(houseWorld, { pos: { x: 12.5, y: 31, z: 7.5 }, home: { x: 12.5, y: 31, z: 12.5 }, profile: customProfile }, [], null);
assert.equal(envNoDoor.door, null, 'no front door detected before placing a wooden door');
assert.equal(envNoDoor.indoorSpot, null, 'no house interior without a front door');
assert.ok(!envNoDoor.options.includes('go_inside_home'), 'AI will NOT treat a doorless structure as a house');

const placedDoor = placeDoorEdits(houseWorld, 12, 31, 10);
assert.equal(placedDoor.length, 2, 'placing a wooden door creates a full 2-block door');
houseWorld.applyEdits(placedDoor);
assert.equal(houseWorld.getBlock(12, 31, 10), DOOR_CLOSED_ID);
assert.equal(houseWorld.getBlock(12, 32, 10), DOOR_CLOSED_ID);
const toggled = toggleDoorEdits(houseWorld, 12, 31, 10);
assert.equal(toggled.opened, true);
assert.equal(toggled.edits.length, 2);
assert.equal(breakDoorEdits(houseWorld, 12, 32, 10).length, 2, 'breaking top half removes full 2-block door');

assert.equal(hasRoofAbove(houseWorld, 12, 31, 12), true, 'inside of house is detected as indoors');
assert.equal(hasRoofAbove(houseWorld, 12, 31, 7), false, 'outside yard is detected as outdoors');
assert.equal(indoorFloorAt(houseWorld, 12, 12), 31, 'clicking a roofed house finds the indoor floor (31), NOT the roof (35)');
const indoorSpawn = spawnSpotForNpc(houseWorld, { x: 12.5, y: 31, z: 12.5 });
assert.equal(indoorSpawn.y, 31, 'spawning inside a roofed house puts the villager inside on the floor, not on the roof');
const pathIn = findVoxelPath(houseWorld, { x: 12.5, y: 31, z: 7.5 }, { x: 12.5, y: 31, z: 12.5 }, { allowDoors: true });
assert.ok(pathIn && pathIn.some(pt => Math.floor(pt.x) === 12 && Math.floor(pt.z) === 10), 'A* routes villager through the closed wooden door into the house');
const animalPath = findVoxelPath(houseWorld, { x: 12.5, y: 31, z: 7.5 }, { x: 12.5, y: 31, z: 12.5 }, { allowDoors: false });
assert.ok(!animalPath || !animalPath.some(pt => Math.floor(pt.x) === 12 && Math.floor(pt.z) === 12), 'animals cannot route through closed wooden doors');

const envOut = senseNpcEnvironment(houseWorld, { pos: { x: 12.5, y: 31, z: 7.5 }, home: { x: 12.5, y: 31, z: 12.5 }, profile: customProfile }, [], null);
assert.ok(envOut.options.includes('go_inside_home'), 'sensed options include go_inside_home when outside a house');
const resolvedIn = resolveAiGoal(houseWorld, { pos: { x: 12.5, y: 31, z: 7.5 }, home: { x: 12.5, y: 31, z: 12.5 }, profile: customProfile }, envOut, 'go_inside_home');
assert.ok(resolvedIn && resolvedIn.target, 'AI decision go_inside_home resolves to indoor target');

// Door controller opens closed door for villager and closes it automatically once villager walks clear
const fakeGame = { world: houseWorld, elapsed: 10, population: { allMembers: () => [] }, player: { pos: { x: 0, y: 31, z: 0 } } };
const doorCtrl = new NpcDoorController(fakeGame);
assert.equal(doorCtrl.openForNpc(12, 31, 10), true);
assert.equal(houseWorld.getBlock(12, 31, 10), DOOR_OPEN_ID);
assert.equal(houseWorld.getBlock(12, 32, 10), DOOR_OPEN_ID);
fakeGame.elapsed = 14;
doorCtrl.update();
assert.equal(houseWorld.getBlock(12, 31, 10), DOOR_CLOSED_ID, 'villager door automatically closes once doorway is clear');
assert.equal(houseWorld.getBlock(12, 32, 10), DOOR_CLOSED_ID);

// 4-block doorway hole (2 wide x 2 tall) automatically places a full 4-block Double Door that opens & closes together!
houseCells.set(hKey(11, 31, 14), B.AIR); houseCells.set(hKey(11, 32, 14), B.AIR);
houseCells.set(hKey(12, 31, 14), B.AIR); houseCells.set(hKey(12, 32, 14), B.AIR);
const doubleEdits = placeDoorEdits(houseWorld, 11, 31, 14);
assert.equal(doubleEdits.length, 4, '4-block doorway hole places a full 4-block double door');
houseWorld.applyEdits(doubleEdits);
const dblToggle = toggleDoorEdits(houseWorld, 11, 31, 14);
assert.equal(dblToggle.isDouble, true);
assert.equal(dblToggle.edits.length, 4, 'clicking either leaf toggles all 4 blocks of the double door together');
assert.equal(doorCtrl.openForNpc(12, 31, 14), true, 'villager opens both leaves of a double door');
assert.equal(houseWorld.getBlock(11, 31, 14), DOOR_OPEN_ID);
assert.equal(houseWorld.getBlock(12, 31, 14), DOOR_OPEN_ID);
fakeGame.elapsed = 18;
doorCtrl.update();
assert.equal(houseWorld.getBlock(11, 31, 14), DOOR_CLOSED_ID, 'both leaves of double door close together');
assert.equal(houseWorld.getBlock(12, 31, 14), DOOR_CLOSED_ID);
doorCtrl.dispose();

const near = pop.nearestTalkable(player, { x: 0, z: -1 }, 10);
assert.ok(near && !near.spawner, 'nearestTalkable locates nearby town NPC and skips spawners');

// Highlighted route-following verification (ordered waypoints, routine priority, AI follow_routine, stepping)
const routeStore = new HighlightStore('fp-highlights:test-route');
const routeCells = [];
for (let x = 0; x <= 14; x++) routeCells.push(`${x},30,0`);
const routeHl = routeStore.upsert({ label: 'Village Route', description: 'walk along the lane', colour: 'gold', cells: routeCells });
const wpsFwd = routeStore.findRouteWaypoints(terrain, routeHl, { x: 0.5, y: 31, z: 0.5 });
assert.ok(wpsFwd.length >= 4, `route produces multiple ordered waypoints (got ${wpsFwd.length})`);
assert.ok(wpsFwd[0].x < wpsFwd.at(-1).x, 'starts at the near end of the route');
const wpsRev = routeStore.findRouteWaypoints(terrain, routeHl, { x: 14.5, y: 31, z: 0.5 });
assert.ok(wpsRev[0].x > wpsRev.at(-1).x, 'reverses route when villager is at the far end');

const routeNpc = {
  id: 'route-test-npc', role: 'villager', name: 'Route Walker',
  home: { x: 0.5, y: 31, z: 0.5 }, pos: { x: 0.5, y: 31, z: 0.5 },
  profile: normalizeProfile({
    personality: 'cheeky and silly',
    routines: { morning: 'follow Village Route', midday: 'follow Village Route', afternoon: 'follow Village Route', evening: 'follow Village Route' },
  }, 'villager'),
};
const routePop = { world: terrain, clock: 10, highlighter: routeStore, allMembers: () => [routeNpc] };
const firstGoal = pickSmartGoal(routePop, routeNpc);
assert.ok(firstGoal && firstGoal.isRoute, 'pickSmartGoal follows highlighted route in routine before surprise rolls');
assert.ok(Array.isArray(routeNpc.routeQueue) && routeNpc.routeQueue.length >= 3, 'queues remaining waypoints along the route');
assert.equal(routeNpc.currentActivity, 'following Village Route (morning routine)');
const prevQueueLen = routeNpc.routeQueue.length;
assert.equal(advanceRouteGoal(terrain, routeNpc), true, 'advanceRouteGoal moves to the next waypoint');
assert.equal(routeNpc.routeQueue.length, prevQueueLen - 1);
assert.equal(recoverStuckRoute(terrain, routeNpc), true, 'recoverStuckRoute advances to next route waypoint instead of giving up');
while (advanceRouteGoal(terrain, routeNpc)) { /* drain remaining waypoints */ }
assert.equal(recoverStuckRoute(terrain, routeNpc), false, 'recoverStuckRoute pauses cleanly once route is exhausted');

const aiRoute = resolveAiGoal(terrain, routeNpc, { places: [] }, 'follow_routine', routeStore, 'follow Village Route');
assert.ok(aiRoute && aiRoute.target?.isRoute, 'AI follow_routine respects highlighted route instead of wandering randomly');

chat.dispose();
pop.dispose();
assert.equal(scene.children.length, 0, 'clean scene disposal');
console.log('Free-play NPCs: PASS (custom creator, interactive 2-block doors, 3D A* house pathfinding, AI decisions, speech bubbles, expressions, babies, pen spawners, clean disposal).');
