// The game must not do heavy work it could avoid, and shortcuts must give the same answers.
import assert from 'node:assert/strict';
import { Gen } from '../src/worldgen.js';
import { readFileSync, readdirSync } from 'node:fs';

import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import { EditNews } from '../src/freeplay/edit-news.js';
import { B } from '../src/defs.js';

// 1. Painted textures must survive a graphics restart (they once came back black).
const files = dir => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? files(dir + e.name + '/') : e.name.endsWith('.js') ? [dir + e.name] : []);
for (const file of files('../src/')) {
  const code = readFileSync(new URL(file, import.meta.url), 'utf8');
  if (!code.includes('CanvasTexture(')) continue;
  for (const [, args] of code.matchAll(/getContext\('2d'([^)]*)\)/g)) {
    assert.match(args, /willReadFrequently: true/, `${file} paints a texture without softContext()`);
  }
}

// 2. The river lookup agrees with a search of every river, everywhere.
const geo = new Gen(419947177).geo;
const slow = (x, z) => {
  let best = null; const HALF = { major: 3, beck: 2 };
  for (const r of geo._riverProfile()) for (let i = 0; i < r.res.length - 1; i++) {
    const a = r.res[i], b = r.res[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (!best || d < best.d) best = { d, half: HALF[r.size] || 2 };
  }
  return !!best && best.d < best.half;
};
let wet = 0, tried = 0;
for (const r of geo._riverProfile()) for (let i = 0; i < r.res.length; i += 23) for (const [dx, dz] of [[0, 0], [1, 1], [2, 0], [-3, 1], [0, 4], [9, -7]]) {
  const x = Math.round(r.res[i].x) + dx, z = Math.round(r.res[i].z) + dz, near = geo._flowNear(x, z);
  const quick = near ? near.reduce((best, [q, j]) => {
    const a = q.res[j], b = q.res[j + 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2)) : 0;
    const d = Math.hypot(x - (a.x + ex * t), z - (a.z + ez * t));
    return d < best.d ? { d, half: q.size === 'major' ? 3 : 2 } : best;
  }, { d: Infinity, half: 2 }) : null;
  assert.equal(!!quick && quick.d < quick.half, slow(x, z), `river at ${x},${z}`); tried++; if (slow(x, z)) wet++;
}
assert.ok(wet > 100 && tried > wet, 'the check covers river and bank');

// 3. Finding special blocks never searches the whole world again, and stays right.
const store = new OverrideStore(), scan = id => [...store.cells()].filter(c => c[3] === id).map(c => c.slice(0, 3).join()).sort();
const found = id => [...store.find(id)].map(c => c.join()).sort();
let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
for (let i = 0; i < 3000; i++) store.setCell(rnd(90) - 45, 1 + rnd(40), rnd(90) - 45, rnd(6));
assert.deepEqual(found(3), scan(3));
for (let i = 0; i < 6000; i++) {
  const at = [rnd(90) - 45, 1 + rnd(40), rnd(90) - 45];
  if (rnd(4)) store.setCell(...at, rnd(6)); else store.deleteCell(...at);
}
assert.deepEqual(found(3), scan(3)); assert.deepEqual(found(5), scan(5));
const realCells = store.cells; store.cells = () => { throw new Error('searched everything'); };
found(3); store.cells = realCells;
store.clear(); assert.equal(found(3).length, 0);

// 4. Block changes only wake the scenery they could affect.
const news = new EditNews({ gen: { height: () => 30, geo: { roadInfo: x => (x === 100 ? { d: 1 } : null) } }, getBlock: () => B.STONE });
news.note(5, 34, 5, undefined, 200); let said = news.take();
assert.deepEqual(said, { dug: null, lane: null, turf: null }, 'building or a door above ground wakes nothing');
news.note(5, 30, 5, undefined, B.AIR); said = news.take();
assert.ok(said.dug && said.turf && !said.lane); assert.equal(news.digs, 1);
news.note(100, 34, 5, undefined, 200); assert.ok(news.take().lane); assert.equal(news.take(), null);
console.log(`verify-light-work: PASS (${tried} river columns, ${wet} wet)`);
