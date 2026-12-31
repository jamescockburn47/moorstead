// Joined land must be the very same triangles as the separate chunks, before, during and after edits.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LandRegions } from '../src/landRegions.js';
import * as THREE from 'three';

const scene = new THREE.Scene(), land = new LandRegions(scene), stone = new THREE.MeshLambertMaterial(), leaf = new THREE.MeshLambertMaterial();
let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const build = (chunk, faces) => {
  chunk.meshes = [stone, leaf].map((material, kind) => {
    const g = new THREE.BufferGeometry(), pos = [], sway = [], idx = [];
    for (let f = 0; f < faces; f++) {
      const n = pos.length / 3;
      for (let k = 0; k < 4; k++) { pos.push(Math.floor(rnd() * 17), Math.floor(rnd() * 90), Math.floor(rnd() * 17)); sway.push(f % 3); }
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (kind && chunk.cx % 2) g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1)); // some chunks have extras
    g.setIndex(idx); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material); mesh.position.set(chunk.cx * 16, 0, chunk.cz * 16); scene.add(mesh);
    return mesh;
  });
  land.added(chunk);
};
const drop = chunk => { land.removed(chunk); for (const m of chunk.meshes) { scene.remove(m); m.geometry.dispose(); } };
// Every real triangle on screen, in world places, with its sway.
const seen = meshes => meshes.flatMap(m => {
  const g = m.geometry, p = g.attributes.position, s = g.attributes.aSway, out = [];
  for (let i = 0; i < g.index.count; i += 3) {
    const t = [0, 1, 2].map(k => g.index.getX(i + k));
    if (t[0] === t[1] && t[1] === t[2]) continue; // blanked
    out.push((m.material === leaf) + ':' + t.map(v => [p.getX(v) + m.position.x, p.getY(v), p.getZ(v) + m.position.z, s ? s.getX(v) : 0].join()).join('|'));
  }
  return out;
}).sort();
const chunks = [];
for (let cx = -3; cx < 4; cx++) for (let cz = -3; cz < 4; cz++) { const c = { cx, cz }; build(c, 20); chunks.push(c); }
const truth = () => seen(chunks.flatMap(c => c.meshes)), same = why => assert.deepEqual(seen(scene.children), truth(), why);
const settle = () => { for (let i = 0; i < 60; i++) land.step(.1); };

same('drawn apart'); assert.equal(scene.children.length, 98);
settle(); same('drawn together'); assert.equal(scene.children.length, 8, '4 regions of 2 materials');
for (const m of scene.children) {
  const s = m.geometry.boundingSphere, v = new THREE.Vector3();
  for (let i = 0; i < m.geometry.attributes.position.count; i++) assert.ok(v.fromBufferAttribute(m.geometry.attributes.position, i).distanceTo(s.center) <= s.radius + 1e-3, 'no land is culled by mistake');
}
for (let round = 0; round < 40; round++) {
  const c = chunks[Math.floor(rnd() * chunks.length)];
  drop(c); build(c, 5 + Math.floor(rnd() * 30)); same('at once after an edit'); land.step(.1); same('while digging');
}
settle(); same('joined again'); assert.equal(scene.children.length, 8);
while (chunks.length) { drop(chunks.pop()); if (chunks.length % 7 === 0) same('walking away'); }
assert.equal(scene.children.length, 0); assert.equal(land.stats().regions, 0, 'nothing left behind');
assert.match(readFileSync(new URL('../src/landRegions.js', import.meta.url), 'utf8'), /mesh\.material === water\) continue/, 'water keeps its own order');
console.log('verify-land-regions: PASS');
