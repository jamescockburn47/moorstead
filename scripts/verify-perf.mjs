// Performance & NPC Distance LOD regression check (Track 1):
// Verifies chunk generation/meshing throughput and 100-NPC crowded town draw-call reduction.
import assert from 'node:assert/strict';

const noop = () => {};
const fakeCtx = new Proxy({}, {
  get: (_, p) => p === 'createImageData'
    ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
    : p === 'measureText' ? () => ({ width: 40 }) : noop,
});
if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement: () => ({ width: 512, height: 512, getContext: () => fakeCtx, toDataURL: () => '' }),
  };
}

const THREE = await import('three');
const { World } = await import('../src/world.js');
const { initMaterials, buildChunkMeshes } = await import('../src/mesher.js');
const { FreeplayPopulation } = await import('../src/freeplay/population.js');
const { normalizeProfile } = await import('../src/freeplay/npc-profile.js');
const { B } = await import('../src/defs.js');

initMaterials();

// 1. Chunk gen & mesh benchmark (5x5 generated, 3x3 meshed around Moorstead)
const scene = new THREE.Scene();
const world = new World(scene, 't-moors-1900');
const genTimes = [];
for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
  const t0 = performance.now();
  world.ensureChunk(cx, cz);
  genTimes.push(performance.now() - t0);
}
const meshTimes = [];
for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
  const c = world.chunkAt(cx, cz);
  const t0 = performance.now();
  buildChunkMeshes(world, c);
  meshTimes.push(performance.now() - t0);
}
genTimes.sort((a, b) => a - b);
meshTimes.sort((a, b) => a - b);
const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
const p95 = a => a[Math.min(a.length - 1, Math.floor(a.length * 0.95))];

// 2. Crowded Free Play 100-NPC town LOD & draw-call check
const fpScene = new THREE.Scene();
const terrain = {
  gen: { geo: { villages: [] } },
  isLoaded: () => true,
  isMeshed: () => true,
  getBlock: (x, y, z) => (y <= 30 ? B.STONE : B.AIR),
};
const pop = new FreeplayPopulation(fpScene, terrain, 42);
const npcs = new Map();
for (let i = 0; i < 100; i++) {
  const id = 'npc-' + String(i).padStart(4, '0');
  const ang = (i / 100) * Math.PI * 2;
  const dist = 4 + (i % 10) * 6; // 4..58m from player
  npcs.set(id, {
    id, role: i % 5 === 0 ? 'knight' : 'villager', name: 'Folk ' + i,
    home: [Math.round(Math.cos(ang) * dist), 31, Math.round(Math.sin(ang) * dist)],
    profile: normalizeProfile({
      ageGroup: 'adult', age: 25 + (i % 30), gender: i % 2 ? 'boy' : 'girl',
      personality: i % 3 ? 'friendly and chatty' : 'cheeky',
    }, 'villager'),
  });
}
pop.apply({ snapshot: true, npcs });
const player = { x: 0, y: 31, z: 0 };
pop.update(0.016, player);

const isRendered = o => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};
let visibleMeshes = 0, visibleSprites = 0, proxiesActive = 0;
fpScene.traverse(o => {
  if (o.isMesh && o.layers.mask && isRendered(o)) {
    visibleMeshes++;
    if (o.name === 'npc-lod-proxy') proxiesActive++;
  }
  if (o.isSprite && isRendered(o)) visibleSprites++;
});
const totalDrawCalls = visibleMeshes + visibleSprites;

const stepTimes = [];
for (let f = 0; f < 120; f++) {
  const t0 = performance.now();
  pop.update(0.016, player);
  stepTimes.push(performance.now() - t0);
}
stepTimes.sort((a, b) => a - b);

assert.equal(proxiesActive, 0, 'far-off villagers keep their full shape instead of turning into plain boxes');
assert.ok(visibleMeshes <= 2, `100 townsfolk are drawn in at most two calls (got ${visibleMeshes}, was ~1450)`);
assert.ok(avg(stepTimes) < 2.0, `100-NPC avg step time < 2ms (got ${avg(stepTimes).toFixed(2)}ms)`);

pop.dispose();
assert.equal(fpScene.children.length, 0, 'clean scene disposal after 100-NPC LOD test');

console.log(
  `verify-perf: PASS (chunkGen avg=${avg(genTimes).toFixed(2)}ms, chunkMesh avg=${avg(meshTimes).toFixed(2)}ms, `
  + `100-NPC drawCalls=${totalDrawCalls} [${visibleMeshes} for everybody, the rest name tags], step avg=${avg(stepTimes).toFixed(2)}ms p95=${p95(stepTimes).toFixed(2)}ms)`
);
