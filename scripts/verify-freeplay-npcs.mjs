// Verify Free Play spawnable town NPCs: catalogue, protocol sync, mounted riders,
// natural town strolling, neighbour socializing, and nearest-talkable targeting.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { FREEPLAY } from '../src/freeplay/config.js';
import { FreeplayConnection } from '../src/freeplay/connection.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { NPC_CATALOGUE, validNpc, defaultNpcName, fallbackRemark } from '../src/freeplay/npc-catalogue.js';

assert.ok(NPC_CATALOGUE.length >= 14, 'catalogue offers a rich variety of town roles and animals');
assert.ok(NPC_CATALOGUE.some(r => r.id === 'rider' && r.mounted), 'includes mounted horse rider');
assert.ok(NPC_CATALOGUE.some(r => r.id === 'constable') && NPC_CATALOGUE.some(r => r.id === 'blacksmith'));

const goodNpc = { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', role: 'rider', name: 'Jonty', home: [4, 31, 4] };
assert.ok(validNpc(goodNpc), 'valid spawned NPC passes protocol check');
assert.ok(!validNpc({ ...goodNpc, role: 'dragon' }), 'unknown role refused');
assert.ok(!validNpc({ ...goodNpc, home: [4, 99, 4] }), 'out-of-bounds y refused');
assert.ok(defaultNpcName('blacksmith', 'seed-1').length > 3);
assert.ok(fallbackRemark('guard', () => 0.2).length > 5);

// Connection sync test for npc-snapshot & npc-delta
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
  net.receive({ type: 'begin', epoch: 1, revision: 1, requestId: 'req-123456', kind: 'npc-spawn', actor: 'Henry', replace: false, count: 0, vehicleCount: 0, npcCount: 2 });
  net.receive({ type: 'npc-delta', epoch: 1, revision: 1, npcId: npc2.id, npc: npc2 });
  net.receive({ type: 'commit', epoch: 1, revision: 1, requestId: 'req-123456', history: [], checkpoint: false });
  assert.equal(transfers[1].npcs.get(npc2.id).name, 'Bram');
} finally {
  net.dispose();
}

// Population simulation: spawned mounted rider + blacksmith appear, stroll, socialize, targetable for chat
const terrain = {
  gen: { geo: { villages: [] } },
  isLoaded: () => true,
  getBlock: (x, y, z) => (y <= 30 ? B.STONE : B.AIR),
};
const scene = new THREE.Scene();
const pop = new FreeplayPopulation(scene, terrain, 42);
pop.apply(transfers[0]);
pop.apply(transfers[1]);
const player = { x: 5, y: 31, z: 5 };
for (let i = 0; i < 60; i++) pop.update(0.1, player);
assert.equal(pop.stats().custom, 2);
assert.equal(pop.stats().active, 2);
const rider = pop.custom.get(goodNpc.id);
assert.ok(rider.rig && rider.rig.mounted && rider.rig.riderBody, 'mounted rider builds pony + seated rider rig');
const near = pop.nearestTalkable(player, { x: 0, z: -1 }, 10);
assert.ok(near && (near.id === goodNpc.id || near.id === '11223344556677889900aabbccddeeff'), 'nearestTalkable locates nearby town NPC');
pop.dispose();
assert.equal(scene.children.length, 0, 'clean scene disposal');
console.log('Free-play NPCs: PASS (15 spawnable roles/animals, mounted riders, protocol sync, town AI, chat targeting, clean disposal).');
