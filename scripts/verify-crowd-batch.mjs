// The crowd renderer must put every part of every person and animal exactly where the plain
// models would, and must cope with people coming, going, changing clothes and changing faces.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CrowdBatch } from '../src/crowdBatch.js';
import { PopulationModels } from '../src/freeplay/population-models.js';
import { applyNpcExpression } from '../src/freeplay/npc-expressions.js';
import { normalizeProfile } from '../src/freeplay/npc-profile.js';

const boxOfPlain = rig => {
  rig.group.updateMatrixWorld(true);
  const box = new THREE.Box3(), v = new THREE.Vector3(); let verts = 0;
  rig.group.traverse(o => {
    if (!o.isMesh || !o.material.isMeshLambertMaterial || o.name === 'npc-lod-proxy') return;
    const p = o.geometry.attributes.position; verts += p.count;
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
  });
  return { box, verts };
};
const boxOfCrowd = rig => {
  const box = new THREE.Box3(), v = new THREE.Vector3(), m = new THREE.Matrix4(); let verts = 0;
  for (const part of rig.crowd.parts) {
    if (part.batch.name !== 'crowd-solid') continue;
    part.batch.mesh.getMatrixAt(part.slot, m);
    const p = part.shape.geometry.attributes.position; verts += p.count;
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m));
  }
  return { box, verts };
};
const pose = rig => {
  rig.group.position.set(12, 31, -7); rig.group.rotation.y = 1.1; rig.group.visible = true;
  rig.legs.forEach((leg, i) => { leg.rotation.x = i % 2 ? .4 : -.4; });
  if (rig.inner) rig.inner.position.y = .14;
};

const scene = new THREE.Group(), crowd = new CrowdBatch(scene), models = new PopulationModels(crowd), plain = new PopulationModels();
const folk = i => normalizeProfile({ ageGroup: ['adult', 'child', 'baby', 'elderly'][i % 4], age: 30, clothesSeed: i }, 'villager');
let checked = 0;
for (const [kind, profile] of [['sheep'], ['cow'], ['pony'], ['dog'], ['rider', folk(0)], ['spawner-cow'], ['villager', folk(1)], ['knight', folk(4)], ['baker', folk(2)], ['farmer']]) {
  const a = models.acquire(kind, 'v1', 'Wilf', '', profile), b = plain.acquire(kind, 'v1', 'Wilf', '', profile);
  scene.add(a.group); pose(a); pose(b); crowd.sync();
  const got = boxOfCrowd(a), want = boxOfPlain(b);
  assert.equal(got.verts, want.verts, `${kind}: every part is drawn`);
  assert.ok(got.box.min.distanceTo(want.box.min) < 1e-3 && got.box.max.distanceTo(want.box.max) < 1e-3, `${kind}: parts are in the right places`);
  let own = 0; a.group.traverse(o => { if (o.isMesh && o.layers.mask) own++; });
  assert.equal(own, 0, `${kind}: nothing is drawn twice`);
  models.release(a); plain.release(b); checked++;
}
assert.equal(crowd.stats().parts, 0, 'released people leave nothing behind');

// A new face swaps only the head.
const smiler = models.acquire('villager', 'v2', 'Ann', '', folk(3)); scene.add(smiler.group); crowd.sync();
const parts = smiler.crowd.parts.length, head = smiler.crowd.parts.find(p => p.joint === smiler.head);
applyNpcExpression(smiler, 'laugh'); crowd.sync();
assert.equal(smiler.crowd.parts.length, parts); assert.notEqual(smiler.crowd.parts.find(p => p.joint === smiler.head), head, 'the face changed');

// Heavy coming and going: slots are reused, buffers grow, and nobody is lost.
const here = [];
for (let i = 0; i < 900; i++) {
  const rig = models.acquire(i % 3 ? 'villager' : 'sheep', `x${i}`, '', '', i % 3 ? folk(i) : null, i % 3 ? i : 0);
  scene.add(rig.group); here.push(rig); if (here.length > 100) models.release(here.shift());
}
crowd.sync();
const live = here.reduce((n, rig) => n + rig.crowd.parts.length, parts);
assert.equal(crowd.stats().parts, live);
const slots = new Set([...crowd.solid.live].map(p => p.slot)); assert.equal(slots.size, crowd.solid.live.size, 'no two parts share a slot');
assert.equal(crowd.solid.mesh._drawInfo.filter(d => d.visible).length, crowd.solid.live.size, 'only live parts are shown');
assert.ok(scene.children.filter(o => o.isBatchedMesh).length <= 2, 'the whole crowd is at most two draws');
here[0].group.visible = false; crowd.sync();
assert.ok(here[0].crowd.parts.every(p => !p.shown), 'hidden people are not drawn');
models.dispose(); assert.equal(scene.children.filter(o => o.isBatchedMesh).length, 0);
console.log(`verify-crowd-batch: PASS (${checked} kinds match, 900 arrivals)`);
