// Snow prints and the crunch that goes with them: node scripts/verify-footprints.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Footprints, StepTracker, snowUnderfoot } from '../src/footprints.js';
import { snowCoverAt } from '../src/snow.js';
import { AudioEngine } from '../src/audio.js';
import { World } from '../src/world.js';
import { SEED_1900 } from '../src/era.js';
import { B, CHUNK, HEIGHT, isSolid } from '../src/defs.js';

// Flat snowfield, top face at y=50, with whatever a test puts on it.
const world = (extra = () => null, geo = {}) => ({
  gen: { geo }, getBlock: (x, y, z) => extra(x, y, z) ?? (y < 50 ? B.GRASS : B.AIR),
});
function walk({ w = world(), path, n = 100, accum = 1, own = true, steps = [], fp }) {
  fp ??= new Footprints(new THREE.Scene(), w, (_, p) => steps.push(p));
  for (let i = 0; i <= n; i++) {
    const who = path(i);
    fp.update(1 / 60, i / 60, (Array.isArray(who) ? who : [who]).map((p, k) => ({ key: k, y: 50, own, size: 1, ...p })), accum);
  }
  return { fp, steps };
}
const north = i => ({ x: 0.5, z: i * 0.1 });

// ---- alternating, spaced and pointing the way tha's going ----
{
  const { fp, steps } = walk({ path: north });
  assert.ok(steps.length >= 7 && steps.length <= 9, 'ten blocks is about eight steps, got ' + steps.length);
  steps.forEach((p, i) => {
    assert.ok(Math.abs(p.h) < 1e-6);
    if (i) { assert.equal(p.side, -steps[i - 1].side); assert.ok((p.x - 0.5) * (steps[i - 1].x - 0.5) < 0); }
  });
  assert.equal(fp.mesh.count, steps.length);
  assert.equal(fp.scene.children.length, 1, 'one mesh, one draw call');
  const mesh = fp.mesh; walk({ fp, path: i => ({ x: 0.5 + i * 0.1, z: 10 }) });
  assert.equal(fp.mesh, mesh, 'the mesh is reused, not rebuilt');
  // the toe end of the boot leads: +Z is where the longer half (the sole) lies
  mesh.geometry.computeBoundingBox();
  assert.ok(mesh.geometry.boundingBox.max.z > -mesh.geometry.boundingBox.min.z);
  // flat quads must face up at the camera
  const eye = new THREE.Raycaster(new THREE.Vector3(0, 1, 0.1), new THREE.Vector3(0, -1, 0));
  assert.ok(eye.intersectObject(new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial())).length, 'front face is up');
  const c = new THREE.Color(); mesh.getColorAt(0, c);
  assert.ok(c.r < 0.4 && c.b > c.r, 'a fresh print darkens the snow');
  fp.rebuild(400); mesh.getColorAt(0, c);
  assert.ok(c.r > 0.85, 'an old one has nearly filled');
  fp.rebuild(1000); assert.equal(mesh.visible, false);
  fp.clear(); assert.equal(fp.scene.children.length, 0);
}

// ---- nobody else's feet, and no spam ----
{
  const { steps } = walk({ path: i => [{ x: 0.5, z: i * 0.1 }, { x: 20.5, z: i * 0.1 }, { x: 40.5, z: 3 }] });
  assert.equal(steps.filter(p => p.x > 39).length, 0, 'a standing walker leaves nothing');
  assert.equal(steps.filter(p => p.x < 5).length, steps.filter(p => p.x > 15).length, 'each keeps their own stride');
  assert.ok(steps.every(p => Math.abs(p.h) < 1e-6), 'headings never point at another walker');
}
for (const [why, path] of Object.entries({
  airborne: i => ({ ...north(i), grounded: false }),
  teleport: i => ({ x: 0.5 + (i % 2) * 50, z: 0.5 }),
  'above ground': i => ({ ...north(i), y: 51.4 }),
})) assert.equal(walk({ path }).steps.length, 0, why);
{ // landing starts a fresh stride, rather than one long step across the jump
  const t = new StepTracker();
  t.step('a', 0, 0); assert.equal(t.step('a', 0, 1.1, false), null); assert.equal(t.step('a', 0, 1.3), null);
  t.begin(); t.end(); assert.equal(t.walkers.size, 0, 'the departed are forgotten');
}

// ---- only where the snow is drawn ----
for (const [why, opts] of Object.entries({
  'under a roof': { w: world((x, y) => y === 54 ? B.PLANKS : null) },
  water: { w: world((x, y) => y === 49 ? B.WATER : null) },
  'on the rails': { w: world(undefined, { railInfo: () => ({ d: 0.5 }) }) },
  'on the lane': { w: world(undefined, { roadInfo: () => ({ d: 0.3 }) }) },
  'no snow': { accum: 0.05 },
  'below the snow line': { accum: 0.2 },
})) assert.equal(walk({ path: north, ...opts }).steps.length, 0, why);
assert.ok(walk({ path: north, w: world((x, y) => y === 49 ? B.PLANKS : null, { railInfo: () => ({ d: 4 }) }) }).steps.length, 'a snowy platform takes prints');
assert.ok(snowCoverAt(0, 0, 60, 1) > 0.9 && snowCoverAt(0, 0, 15, 1) === 0 && snowCoverAt(0, 0, 60, 0) === 0);

// ---- bounded, and a crowd can't rub out the player's trail ----
{
  const fp = new Footprints(new THREE.Scene(), world());
  for (let i = 0; i < 6000; i++) fp.update(0.016, i * 0.016, [
    { key: 'me', own: true, size: 1, x: 0.5, y: 50, z: i * 0.05 },
    ...Array.from({ length: 12 }, (_, k) => ({ key: k, size: 1, x: 5.5 + k, y: 50, z: i * 0.05 })),
  ], 1);
  assert.ok(fp.mesh.count <= 768);
  assert.ok(fp.own.prints.length > 200, 'own trail kept: ' + fp.own.prints.length);
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) fp.rebuild(96);
  const ms = (performance.now() - t0) / 100;
  assert.ok(ms < 4, 'a full redraw is cheap: ' + ms.toFixed(2) + ' ms');
  console.log('  full redraw ' + ms.toFixed(2) + ' ms for ' + fp.mesh.count + ' prints');
}

// ---- the real moor: every Express stop takes prints between the platform and the parcel ----
{
  const real = new World(null, SEED_1900), geo = real.gen.geo, path = geo.railPath();
  for (const name of ['Pickering', 'Levisham', 'Goathland', 'Grosmont', 'Whitby']) {
    const at = geo.samplePos(path.stationS[geo.railway().findIndex(s => s.name === name)]);
    let snowy = 0, open = 0;
    for (const side of [-1, 1]) for (let off = 3; off <= 9; off++) for (let along = -6; along <= 6; along += 2) {
      const x = at.x - at.tz * off * side + at.tx * along, z = at.z + at.tx * off * side + at.tz * along;
      const bx = Math.floor(x), bz = Math.floor(z);
      real.ensureChunk(Math.floor(bx / CHUNK), Math.floor(bz / CHUNK));
      let y = HEIGHT - 1; while (y > 0 && !isSolid(real.getBlock(bx, y, bz)) && real.getBlock(bx, y, bz) !== B.WATER) y--;
      if (real.getBlock(bx, y, bz) === B.WATER) continue;
      open++; if (snowUnderfoot(real, x, y + 1, z, 1)) snowy++;
    }
    console.log(`  ${name}: ${snowy}/${open} spots take a print`);
    assert.ok(open > 20 && snowy / open > 0.5, name + ' should be walkable snow');
  }
}

// ---- the crunch: varied, and silent when it ought to be ----
{
  const a = new AudioEngine(); let bursts = [];
  a.noiseBurst = (...args) => bursts.push(args);
  a.snowCrunch(); assert.equal(bursts.length, 0, 'no audio context, no error');
  a.ctx = { state: 'suspended', currentTime: 1 }; a.snowCrunch(); assert.equal(bursts.length, 0, 'locked');
  a.ctx.state = 'running'; a.muted = true; a.snowCrunch(); assert.equal(bursts.length, 0, 'muted');
  a.muted = false; a.snowCrunch(1); const first = bursts; bursts = [];
  assert.ok(first.length >= 3 && first.every(b => b[2] < 0.12), 'subtle');
  a.snowCrunch(-1); assert.equal(bursts.length, 0, 'steps landing together make one crunch');
  a.ctx.currentTime = 1.4; a.snowCrunch(-1); assert.notDeepEqual(bursts, first);
}
console.log('PASS footprints: stride, heading, surfaces, bounds, one draw call and the crunch');
