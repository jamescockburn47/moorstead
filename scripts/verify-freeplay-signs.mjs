// Sign block: its board art, how words are tidied and laid out, what a browser accepts from the
// server, and that R finds a sign without breaking R for turning builds.
import assert from 'node:assert/strict';
import { BLOCKS, isSolid, isOpaque, TILE } from '../src/defs.js';
import { FreeplayConnection } from '../src/freeplay/connection.js';
import { FREEPLAY } from '../src/freeplay/config.js';
import { buildShape } from '../src/freeplay/build-shapes.js';
import { SANDBOX_BLOCKS, registerSandboxBlocks, sandboxTilePixels } from '../src/freeplay/sandbox-blocks.js';
import { SIGN_ID, MAX_WORDS, tidyWords, validSignRows, vehicleWords, layoutWords } from '../src/freeplay/sign-block.js';
import { FreeplaySigns } from '../src/freeplay/signs.js';

registerSandboxBlocks();
assert(isSolid(SIGN_ID) && isOpaque(SIGN_ID));
assert.deepEqual(BLOCKS[SIGN_ID].tex, { t: TILE.PLANKS, s: 160, b: TILE.PLANKS });
assert.equal(new Set(SANDBOX_BLOCKS.map(r => r.tile)).size, SANDBOX_BLOCKS.length, 'no two blocks share a tile');
assert(sandboxTilePixels(SIGN_ID).every((v, i) => i % 4 !== 3 || v === 255));
assert(buildShape({ shape: 'wall', origin: [0, 10, 0], rotation: 0, block: SIGN_ID, size: 3 }).every(e => e[3] === SIGN_ID));

assert.equal(tidyWords('  a\u0000b\u202ec \r\n\n\n d\te '), 'abc \n d e');
assert.equal(tidyWords('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>', 'kept as plain text');
assert.equal([...tidyWords('😀'.repeat(200))].length, MAX_WORDS);
assert(validSignRows([[1, 2, 3, 'hi'], [1, 2, 4, null]]) && validSignRows([]));
for (const bad of [null, [[1, 2, 3]], [[1, 2, 3, '']], [[1, 2, 3, 5]], [[1.5, 2, 3, 'x']], [[1, 64, 3, 'x']], [[1, 2, 3, 'x'.repeat(MAX_WORDS * 2 + 1)]]]) assert(!validSignRows(bad));
assert.deepEqual(vehicleWords({ cells: [[0, 0, 0, 206], [1, 0, 0, SIGN_ID]], signs: [[1, 'TAXI'], [0, 'no'], [9, 'no'], [1, 4], null] }), [[[1, 0, 0, SIGN_ID], 'TAXI']]);

const measure = s => [...s].length * .6, box = 184;
for (const text of ['Hi', 'Welcome to our castle', 'Supercalifragilisticexpialidocious', 'x'.repeat(MAX_WORDS), 'a\n'.repeat(59) + 'a', 'one two three '.repeat(8), 'W W\nW']) {
  const { size, lines } = layoutWords(text, measure, box);
  assert(lines.length * size * 1.15 <= box + .01 && lines.every(l => measure(l) * size <= box + .01), 'fits: ' + text.slice(0, 20));
  assert.equal(lines.join('').replace(/\s/g, ''), text.replace(/\s/g, ''), 'no letters lost: ' + text.slice(0, 20));
}
assert(layoutWords('Hi', measure, box).size > layoutWords('Hi there my old friend', measure, box).size, 'short words are bigger');
assert.deepEqual(layoutWords('Keep out', measure, box).lines, ['Keep', 'out'], 'words stay whole');

// Words arrive with the cells and are published together with them.
const transfers = [], net = new FreeplayConnection({ room: FREEPLAY.room, acct: 'henry', name: 'Henry', token: 'abcdefghijklmnop' },
  { state() {}, error() {}, transaction: t => transfers.push(t) });
net.receive({ type: 'init', protocol: 1, contentVersion: FREEPLAY.contentVersion, minContentVersion: FREEPLAY.contentVersion, freeplay: true, room: FREEPLAY.room,
  seed: FREEPLAY.seed, epoch: 1, revision: 0, count: 1, vehicleCount: 0, npcCount: 0, history: [], players: [], checkpoint: false });
net.receive({ type: 'snapshot', edits: [[3, 4, 5, SIGN_ID]] });
net.receive({ type: 'snapshot', edits: [], signs: [[3, 4, 5, 'Hello']] });
net.receive({ type: 'ready', epoch: 1, revision: 0 });
assert.deepEqual(transfers[0].signs, [[3, 4, 5, 'Hello']]);
net.receive({ type: 'begin', epoch: 1, revision: 1, requestId: 'a', kind: 'sign', actor: 'James', replace: false, count: 0 });
net.receive({ type: 'delta', epoch: 1, revision: 1, edits: [], signs: [[3, 4, 5, null]] });
net.receive({ type: 'commit', epoch: 1, revision: 1, requestId: 'a', history: [], checkpoint: false });
assert.deepEqual(transfers[1].signs, [[3, 4, 5, null]]);
assert.throws(() => { net.receive({ type: 'begin', epoch: 1, revision: 2, requestId: 'b', kind: 'sign', actor: 'J', replace: false, count: 0 });
  net.receive({ type: 'delta', epoch: 1, revision: 2, edits: [], signs: [[3, 4, 5, { html: 1 }]] }); }, /sign words/);

// Finding the sign to write on.
const cells = new Map(), put = (x, y, z, id) => cells.set(`${x},${y},${z}`, id);
const game = { ready: true, scene: { add() {} }, world: { getBlock: (x, y, z) => cells.get(`${x},${y},${z}`) || 0 },
  player: { pos: { x: .5, y: 10, z: .5 }, eye: 1.6, yaw: 0 }, actions: { selected: { type: 'block' }, hit: null, target() { return this.hit; } } };
const signs = new FreeplaySigns(game);
assert.equal(signs.near(), null);
put(0, 10, -2, SIGN_ID);
assert.deepEqual(signs.near(), { x: 0, y: 10, z: -2 }, 'standing in front is enough');
game.player.yaw = Math.PI; assert.equal(signs.near(), null, 'not one behind'); game.player.yaw = 0;
put(0, 10, -1, 8); put(0, 11, -1, 8); assert.equal(signs.near(), null, 'not through a wall');
cells.delete('0,10,-1'); cells.delete('0,11,-1');
game.actions.selected = { type: 'build' }; assert.equal(signs.near(), null, 'R still turns a build beside a sign');
game.actions.hit = { x: 0, y: 10, z: -2 }; assert(signs.near(), 'unless aimed right at it');
put(0, 10, -30, SIGN_ID); game.actions.hit = { x: 0, y: 10, z: -30 }; assert.equal(signs.near(), null, 'too far away');
signs.apply({ snapshot: true, signs: [[1, 2, 3, 'a'], [1, 2, 4, 'b']] }); signs.apply({ signs: [[1, 2, 3, null]] });
assert.deepEqual([...signs.words.values()].map(w => w.text), ['b']);
signs.apply({ replace: true, signs: [] }); assert.equal(signs.words.size, 0);
console.log('PASS freeplay signs: words tidied, fitted, shared and found with R');
