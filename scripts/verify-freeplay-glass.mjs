// The Free Play glass block: solid to touch, see-through to look at, no panes inside a joined window.
import assert from 'node:assert/strict';
import { B, BLOCKS, CHUNK, HEIGHT, isSolid, isOpaque, isClear } from '../src/defs.js';

const ctx = new Proxy({}, { get: (_, k) => k === 'createImageData' || k === 'getImageData'
  ? (a, b, w, h) => { const W = w ?? a, H = h ?? b; return { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }; }
  : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
const hadDocument = 'document' in globalThis, oldDocument = globalThis.document;
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx, toDataURL: () => '' }) };
const { initMaterials, getMaterials, buildChunkMeshes } = await import('../src/mesher.js');
const { GLASS_ID, SANDBOX_BLOCKS, registerSandboxBlocks, sandboxTilePixels } = await import('../src/freeplay/sandbox-blocks.js');
const { buildShape } = await import('../src/freeplay/build-shapes.js');
if (!getMaterials()) initMaterials();
if (hadDocument) globalThis.document = oldDocument; else delete globalThis.document;
registerSandboxBlocks();

const row = SANDBOX_BLOCKS.find(r => r.id === GLASS_ID);
assert.equal(row.name, 'Glass block');
assert(isSolid(GLASS_ID) && isClear(GLASS_ID) && !isOpaque(GLASS_ID), 'solid but see-through');
assert(isOpaque(B.PLANKS) && !isClear(B.PLANKS), 'ordinary blocks still hide what is behind them');
assert.equal(BLOCKS[GLASS_ID].drop, GLASS_ID);
const px = sandboxTilePixels(GLASS_ID);
let see = 0; for (let i = 3; i < px.length; i += 4) { assert(px[i] === 0 || px[i] === 255); if (!px[i]) see++; }
assert(see >= 170, `most of the pane is see-through (${see}/256)`);
assert(buildShape({ shape: 'wall', origin: [0, 10, 0], rotation: 0, block: GLASS_ID, size: 3 }).every(e => e[3] === GLASS_ID));

function faces(cells) {
  const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
  for (const [x, y, z, id] of cells) data[x + z * CHUNK + y * CHUNK * CHUNK] = id;
  const chunk = { cx: 0, cz: 0, data };
  const world = { gen: { geo: { coastT: () => 0 } }, getBlock: (x, y, z) => (x >= 0 && z >= 0 && x < 16 && z < 16 && y >= 0 && y < HEIGHT ? data[x + z * CHUNK + y * CHUNK * CHUNK] : B.AIR) };
  const meshes = buildChunkMeshes(world, chunk), mats = getMaterials();
  const count = mat => (meshes.find(m => m.material === mats[mat])?.geometry.index.count || 0) / 6;
  return { opaque: count('opaque'), cutout: count('cutout'), liquid: count('liquid') };
}
assert.deepEqual(faces([[5, 20, 5, GLASS_ID]]), { opaque: 0, cutout: 6, liquid: 0 });
assert.deepEqual(faces([[5, 20, 5, GLASS_ID], [6, 20, 5, GLASS_ID]]), { opaque: 0, cutout: 10, liquid: 0 }, 'no panes between joined glass');
assert.deepEqual(faces([[5, 20, 5, GLASS_ID], [6, 20, 5, B.PLANKS]]), { opaque: 6, cutout: 5, liquid: 0 }, 'the wall behind glass is still drawn');
assert.deepEqual(faces([[5, 20, 5, B.PLANKS], [6, 20, 5, B.PLANKS]]), { opaque: 10, cutout: 0, liquid: 0 });
assert.equal(faces([[5, 20, 5, GLASS_ID], [6, 20, 5, B.WATER]]).liquid, 6, 'water shows through glass');
console.log('PASS freeplay glass: solid, see-through, joined windows, walls and water behind it');
