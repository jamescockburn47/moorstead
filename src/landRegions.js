// Land is meshed in 16-block chunks, so that one edit rebuilds one chunk. Drawing hundreds of
// chunks one by one is slow, though, so chunks that have settled are drawn together, 4 × 4 at
// a time. Editing a chunk blanks its part of the shared piece and draws it alone until the
// digging stops. The picture is the same either way. Water stays in its own pieces, because
// see-through things have to be drawn in order of distance.
import * as THREE from 'three';
import { getMaterials } from './mesher.js';

const SPAN = 4;            // chunks along each side of a region
const CALM = 1.5;          // seconds without a change before a region is joined up (again)
const EVERY = 0.05;        // seconds between two joins, so the work never bunches up
const regionKey = c => Math.floor(c.cx / SPAN) + ',' + Math.floor(c.cz / SPAN);

function join(items, x0, z0) {
  let verts = 0, indices = 0;
  const layout = new Map();
  for (const { mesh } of items) {
    const g = mesh.geometry;
    for (const [name, a] of Object.entries(g.attributes)) layout.set(name, a.itemSize);
    verts += g.attributes.position.count; indices += g.index.count;
  }
  const out = new THREE.BufferGeometry(), arrays = {};
  for (const [name, size] of layout) out.setAttribute(name, new THREE.BufferAttribute(arrays[name] = new Float32Array(verts * size), size));
  const index = verts > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  const box = new THREE.Box3(), ball = new THREE.Box3(), places = [];
  let v = 0, n = 0;
  for (const { chunk, mesh } of items) {
    const g = mesh.geometry, count = g.attributes.position.count, dx = mesh.position.x - x0, dz = mesh.position.z - z0;
    // An attribute a chunk does without reads as zero, just as it does when drawn alone.
    // The chunk then shares the joined copy, so the land is not held in memory twice. Only
    // positions differ (they are measured from the region's corner), so those stay its own.
    for (const [name, a] of Object.entries(g.attributes)) {
      arrays[name].set(a.array, v * a.itemSize);
      if (name !== 'position') a.array = arrays[name].subarray(v * a.itemSize, (v + count) * a.itemSize);
    }
    const p = arrays.position;
    for (let i = v * 3, end = (v + count) * 3; i < end; i += 3) { p[i] += dx; p[i + 2] += dz; }
    const from = g.index.array;
    for (let i = 0; i < from.length; i++) index[n + i] = from[i] + v;
    places.push({ chunk, start: n, count: from.length });
    const s = g.boundingSphere;
    ball.min.set(s.center.x + dx - s.radius, s.center.y - s.radius, s.center.z + dz - s.radius);
    ball.max.set(s.center.x + dx + s.radius, s.center.y + s.radius, s.center.z + dz + s.radius);
    box.union(ball);
    v += count; n += from.length;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return { geometry: out, places };
}

export class LandRegions {
  constructor(scene) { this.scene = scene; this.regions = new Map(); this.waiting = new Set(); this.wait = 0; }

  // A chunk has fresh meshes. They are drawn alone until the region joins up.
  added(chunk) {
    const key = regionKey(chunk);
    let region = this.regions.get(key);
    if (!region) this.regions.set(key, region = { key, chunks: new Set(), joined: [], calm: 0 });
    region.chunks.add(chunk); region.calm = CALM;
    this.waiting.add(region);
  }

  // A chunk's meshes are about to go: blank its part of the joined piece.
  removed(chunk) {
    const region = this.regions.get(regionKey(chunk));
    if (!region?.chunks.delete(chunk)) return;
    let left = false;
    for (const piece of region.joined) {
      const place = piece.places.get(chunk);
      if (place) {
        const index = piece.mesh.geometry.index;
        index.array.fill(0, place.start, place.start + place.count);
        index.addUpdateRange(place.start, place.count); index.needsUpdate = true;
        piece.places.delete(chunk);
      }
      if (piece.places.size) left = true;
    }
    if (!left) this.unjoin(region);
    if (!region.chunks.size) { this.regions.delete(region.key); this.waiting.delete(region); }
    else { region.calm = CALM; this.waiting.add(region); }
  }

  unjoin(region) {
    for (const { mesh } of region.joined) { this.scene.remove(mesh); mesh.geometry.dispose(); }
    region.joined = [];
  }

  // Call once a frame; it keeps its own time.
  tick() {
    const now = performance.now(), dt = Math.min(.1, (now - (this.last ?? now)) / 1000);
    this.last = now; this.step(dt);
  }

  // Joins at most one settled region at a time.
  step(dt) {
    this.wait -= dt;
    let ready = null;
    for (const region of this.waiting) {
      region.calm -= dt;
      if (region.calm <= 0 && (!ready || region.calm < ready.calm)) ready = region;
    }
    if (!ready || this.wait > 0) return;
    this.wait = EVERY; this.waiting.delete(ready); this.joinUp(ready);
  }

  joinUp(region) {
    const kinds = new Map(), [rx, rz] = region.key.split(',').map(Number), x0 = rx * SPAN * 16, z0 = rz * SPAN * 16;
    const water = getMaterials()?.liquid;
    for (const chunk of region.chunks) for (const mesh of chunk.meshes || []) {
      if (mesh.material === water) continue;
      if (!kinds.has(mesh.material)) kinds.set(mesh.material, []);
      kinds.get(mesh.material).push({ chunk, mesh });
    }
    this.unjoin(region);
    for (const [material, items] of kinds) {
      const { geometry, places } = join(items, x0, z0), mesh = new THREE.Mesh(geometry, material), like = items[0].mesh;
      mesh.position.set(x0, 0, z0); mesh.updateMatrixWorld(true);
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      mesh.renderOrder = like.renderOrder;
      mesh.userData.landSpan = SPAN * 16; // its position is one corner: see applyShadowFlags
      // Keep the shadows the pieces had, so none flicker while the flags catch up.
      const caster = items.find(item => item.mesh.castShadow)?.mesh;
      mesh.castShadow = !!caster; mesh.customDepthMaterial = caster?.customDepthMaterial;
      mesh.receiveShadow = items.some(item => item.mesh.receiveShadow);
      this.scene.add(mesh);
      region.joined.push({ mesh, places: new Map(places.map(place => [place.chunk, place])) });
      // The pieces keep their shapes for the next join, but leave the scene and the graphics card.
      for (const item of items) { this.scene.remove(item.mesh); item.mesh.geometry.dispose(); }
    }
  }

  stats() {
    let joined = 0; for (const r of this.regions.values()) joined += r.joined.length;
    return { regions: this.regions.size, joined, waiting: this.waiting.size };
  }

  clear() { for (const region of this.regions.values()) this.unjoin(region); this.regions.clear(); this.waiting.clear(); }
}
