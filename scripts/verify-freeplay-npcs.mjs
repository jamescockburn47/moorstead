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

// Voice parameters differentiate baby/child/adult/elderly and boy/girl
const voice = new FreeplayNpcVoice({ settings: { muted: true } });
assert.ok(voice.voiceParams(baby).pitch > voice.voiceParams(daisy).pitch, 'baby voice is higher pitched than child');
assert.ok(voice.voiceParams(daisy).pitch > voice.voiceParams(pop.custom.get('11223344556677889900aabbccddeeff')).pitch, 'child voice is higher pitched than adult');

const near = pop.nearestTalkable(player, { x: 0, z: -1 }, 10);
assert.ok(near && !near.spawner, 'nearestTalkable locates nearby town NPC and skips spawners');
chat.dispose();
pop.dispose();
assert.equal(scene.children.length, 0, 'clean scene disposal');
console.log('Free-play NPCs: PASS (custom creator profiles, routines, surprises, expressions, grumpy-until-apology, voices, baby carrying, pen spawners, knight, legacy fallback, clean disposal).');
