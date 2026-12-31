// Table, chair and food: tables join, chairs tuck under without touching, R sits and eats.
import assert from 'node:assert/strict';
import { B, BLOCKS, CHUNK, HEIGHT, isSolid, isOpaque, isCutout } from '../src/defs.js';
const ctx = new Proxy({}, { get: (_, k) => k === 'createImageData' || k === 'getImageData'
  ? (a, b, w, h) => { const W = w ?? a, H = h ?? b; return { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }; }
  : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
const hadDocument = 'document' in globalThis, oldDocument = globalThis.document;
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
const { initMaterials, getMaterials, buildChunkMeshes } = await import('../src/mesher.js');
const { registerSandboxBlocks, sandboxTilePixels } = await import('../src/freeplay/sandbox-blocks.js');
const { TABLE_ID, CHAIR_ID, TABLE_BLOCKS, tableBoxes, chairBoxes, chairPose, foodById } = await import('../src/freeplay/table-blocks.js');
const { FreeplayDining, seatAt, isSeated } = await import('../src/freeplay/dining.js');
const { VehicleRenderer } = await import('../src/freeplay/vehicle-renderer.js');
const THREE = await import('three');
if (!getMaterials()) initMaterials();
if (hadDocument) globalThis.document = oldDocument; else delete globalThis.document;
registerSandboxBlocks();

const PIE = 243, WAYS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
for (const { id } of TABLE_BLOCKS) assert(sandboxTilePixels(id).every((v, i) => i % 4 !== 3 || v === 255), 'fully painted');
for (const id of [TABLE_ID, CHAIR_ID]) assert(isSolid(id) && !isOpaque(id) && BLOCKS[id].model);
assert.equal(TABLE_BLOCKS.filter(row => row.food).length, 4);
for (const row of TABLE_BLOCKS.filter(r => r.food)) assert(isCutout(row.id) && foodById(row.id) === row);
assert.equal(foodById(TABLE_ID), null);

const beside = spots => (x, z) => spots[`${x},${z}`] || 0;
// Joined tables: one top, legs only at the ends.
assert.equal(tableBoxes(beside({})).length, 5, 'a lone table has four legs');
assert.equal(tableBoxes(beside({ '1,0': TABLE_ID })).length, 3, 'an end has two');
assert.equal(tableBoxes(beside({ '1,0': TABLE_ID, '-1,0': TABLE_ID })).length, 1, 'the middle has none');
assert.equal(tableBoxes(beside({ '1,0': B.PLANKS })).length, 5);

// Chairs face the table and tuck under it, touching neither it nor each other.
const cross = (a, b) => [0, 1, 2].every(k => a[k] < b[k + 3] - 1e-9 && b[k] < a[k + 3] - 1e-9);
const table = tableBoxes(beside({})), around = [];
for (const [x, z] of WAYS) {
  const at = beside({ [`${x},${z}`]: TABLE_ID }), boxes = chairBoxes(at);
  assert.deepEqual(chairPose(at), { x, z, tucked: true });
  // The table's own cell is the origin; the chair stands on its other side.
  const placed = boxes.map(b => [b[0] - x, b[1], b[2] - z, b[3] - x, b[4], b[5] - z]);
  assert(placed.some(b => b[0] < 1 && b[3] > 0 && b[2] < 1 && b[5] > 0), 'part of it is under the table');
  for (const b of placed) for (const t of table) assert(!cross(b, t), 'never touches the table');
  around.push(placed);
}
around.forEach((a, i) => around.slice(i + 1).forEach(b => a.forEach(p => b.forEach(q => assert(!cross(p, q), 'four chairs fit round one table')))));
assert.deepEqual(chairPose(beside({ '2,0': TABLE_ID })), { x: 1, z: 0, tucked: false }, 'faces a table across a gap');
assert.deepEqual(chairPose(beside({ '2,0': TABLE_ID, '1,0': B.PLANKS })), { x: -1, z: 0, tucked: false }, 'but not through a wall');
assert.deepEqual(chairPose(beside({})), { x: 0, z: 1, tucked: false });

// Drawn by the terrain mesher, also across the edge of a chunk, and on vehicles.
const cells = new Map(), key = (x, y, z) => `${x},${y},${z}`, put = (x, y, z, id) => cells.set(key(x, y, z), id);
const world = { gen: { geo: { coastT: () => 0 } }, getBlock: (x, y, z) => cells.get(key(x, y, z)) || 0 };
function meshed() {
  const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
  for (const [k, id] of cells) { const [x, y, z] = k.split(',').map(Number); if (x >= 0 && x < 16 && z >= 0 && z < 16) data[x + z * CHUNK + y * CHUNK * CHUNK] = id; }
  const meshes = buildChunkMeshes(world, { cx: 0, cz: 0, data }), mats = getMaterials();
  assert(!meshes.some(m => m.material === mats.opaque));
  const g = meshes.find(m => m.material === mats.cutout).geometry; g.computeBoundingBox(); return { quads: g.index.count / 6, box: g.boundingBox };
}
put(5, 20, 5, TABLE_ID); assert.equal(meshed().quads, 6 + 4 * 5);
put(6, 20, 5, TABLE_ID); assert.equal(meshed().quads, 2 * (5 + 2 * 5), 'no board between joined tables');
cells.clear(); put(15, 20, 5, CHAIR_ID); put(16, 20, 5, TABLE_ID);
assert(meshed().box.max.x > 16.1, 'tucks under a table in the next chunk');
const vehicles = new VehicleRenderer(new THREE.Scene(), null);
assert(vehicles.upsert({ id: 'v', cells: [[0, 0, 0, 206], [1, 0, 0, CHAIR_ID], [2, 0, 0, TABLE_ID]].filter(c => BLOCKS[c[3]]), pose: { x: 0, y: 1, z: 0, yaw: 0 } }));
vehicles.dispose();

// Sitting, eating and getting up.
cells.clear(); for (let x = -5; x < 6; x++) for (let z = -5; z < 6; z++) put(x, 9, z, B.STONE);
put(0, 10, -2, CHAIR_ID); put(0, 10, -3, TABLE_ID); put(0, 11, -3, PIE);
const sent = [], said = [], peers = [], button = { hidden: true, textContent: '' };
const game = { ready: true, world, audio: {}, input: { keys: {}, jumpTapped: false }, peers: { locations: () => peers }, monsters: { victim: { hearts: 2, show() {} } },
  ui: { dine: button, message: m => said.push(m) }, send: (type, fields) => { sent.push([type, fields]); return true; }, fly() { this.player.flying = false; },
  player: { pos: { x: .5, y: 10, z: .9 }, vel: { x: 0, y: 0, z: 0 }, eye: 1.62, hw: .3, h: 1.8, yaw: 0, pitch: 0, flying: true },
  actions: { selected: { type: 'block' }, hit: null, target() { return this.hit; } } };
const dining = new FreeplayDining(game), p = game.player;
assert.match(dining.offer(false).hint, /sit down/); assert.equal(button.hidden, false);
assert.equal(dining.offer(true), null); assert.equal(button.hidden, true);
peers.push({ ...seatAt(world, 0, 10, -2) });
assert.equal(dining.choice().kind, 'eat', 'a chair somebody is on is not offered'); peers.length = 0;
game.input.keys.KeyW = true; assert(dining.act());
assert(dining.seat && !p.flying && isSeated(seatAt(world, 0, 10, -2), p.pos)); assert.equal(Math.abs(p.yaw), 0, 'facing the table'); assert(p.eye < 1.62);
assert(dining.update(.1), 'still walking up does not stand thee up'); delete game.input.keys.KeyW; assert(dining.update(.1));
assert.match(dining.offer(false).hint, /eat the pie/);
dining.act(); assert.deepEqual(sent, [['edit', { edits: [[0, 11, -3, 0]] }]]);
dining.act(); assert.equal(sent.length, 1, 'one bite at a time'); assert(dining.seat, 'and pressing R twice does not stand thee up');
assert.equal(dining.eaten, 0); cells.delete(key(0, 11, -3)); dining.update(.1);
assert.equal(dining.eaten, 1); assert.equal(game.monsters.victim.hearts, 4); assert.match(said.at(-1), /Yum! Pie/);
dining.act(); assert.equal(dining.seat, null, 'nothing left to eat, so R gets up'); assert.equal(p.eye, 1.62);
assert.deepEqual(p.pos, { x: .5, y: 10, z: .9 }, 'back where thee came from');
dining.sit({ x: 0, y: 10, z: -2 }); game.input.keys.KeyS = true; assert.equal(dining.update(.1), false); assert.equal(dining.seat, null, 'walking gets up'); game.input.keys = {};
dining.sit({ x: 0, y: 10, z: -2 }); p.vel = { x: 9, y: 7, z: 0 }; dining.update(.1); assert.equal(dining.seat, null); assert.equal(p.vel.x, 9, 'a monster still knocks thee off');
p.vel = { x: 0, y: 0, z: 0 }; dining.sit({ x: 0, y: 10, z: -2 }); Object.assign(p.pos, { x: 50, y: 30, z: 50 }); dining.update(.1);
assert.equal(dining.seat, null); assert.equal(p.pos.x, 50, 'going home from a chair works');
Object.assign(p.pos, { x: .5, y: 10, z: .9 }); dining.sit({ x: 0, y: 10, z: -2 }); cells.delete(key(0, 10, -2)); dining.update(.1); assert.equal(dining.seat, null, 'no chair, no seat');
for (const [x, z] of WAYS) { cells.clear(); put(0, 10, 0, CHAIR_ID); put(x, 10, z, TABLE_ID); dining.sit({ x: 0, y: 10, z: 0 });
  assert(-Math.sin(p.yaw) * x + -Math.cos(p.yaw) * z > .99, 'faces the table on every side'); dining.getUp(); }
console.log('PASS freeplay table: tables join, chairs tuck under, sit and eat with R');
