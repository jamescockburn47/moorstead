// Scramble Gun (block gravity gun): rips up floor/surface blocks within a 10-block
// radius to leave a real crater, launches & swirls them skyward, then drops them
// back down in an uneven, jumbled order (stacked mounds + recessed dips).
import * as THREE from 'three';
import { B, isSolid } from '../defs.js';
import { mulberry32, strSeed } from '../noise.js';
import { isDoorBlock } from './doors.js';

export const SCRAMBLE_RADIUS = 10;
export const MAX_SCRAMBLE_BLOCKS = 192;
const EDIT_BATCH = 64;

const BLOCK_TINTS = new Map([
  [B.GRASS, 0x62a845], [B.DIRT, 0x7d5836], [B.STONE, 0x8b9096], [B.SAND, 0xe0cc8a],
  [B.WOOD, 0x6b4728], [B.LOG, 0x6b4728], [B.PLANKS, 0xb88b52], [B.LEAVES, 0x4b8a3a],
  [B.COBBLE, 0x777c82], [B.STONEBRICK, 0x9499a0], [B.BRICK, 0xb0533c], [B.SNOW, 0xf2f7fc],
  [B.GRAVEL, 0x8c877f], [B.SLATE, 0x4d5461], [B.CLAY, 0x9e7d6c], [B.GLASS, 0xb6e8fa],
  [213, 0xc92c22], [222, 0xe8b52c], [224, 0x2f1e42], [229, 0xff9a28], [239, 0xc4e6f2], [240, 0xf0e2bd], [241, 0x9a6536], [242, 0xb98247],
]);

function tintForBlock(id) {
  if (BLOCK_TINTS.has(id)) return BLOCK_TINTS.get(id);
  const h = (id * 2654435761) >>> 0;
  return (((h & 0x7f) + 0x70) << 16) | ((((h >> 8) & 0x7f) + 0x68) << 8) | (((h >> 16) & 0x7f) + 0x68);
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
}

function chunkEdits(edits, size = EDIT_BATCH) {
  const dedup = new Map();
  for (const e of edits) dedup.set(`${e[0]},${e[1]},${e[2]}`, e);
  const unique = [...dedup.values()];
  const out = [];
  for (let i = 0; i < unique.length; i += size) out.push(unique.slice(i, i + size));
  return out;
}

export function collectScrambleBlocks(world, center, seed, maxBlocks = MAX_SCRAMBLE_BLOCKS) {
  if (!world || !Array.isArray(center) || center.length !== 3) {
    return { blocks: [], removeEdits: [], landEdits: [] };
  }
  const [cx, cy, cz] = center;
  const rng = mulberry32(strSeed(String(seed)));
  const cols = [];
  const picked = [];
  const removedKeys = new Set();
  const r2 = SCRAMBLE_RADIUS * SCRAMBLE_RADIUS;

  // 1. Scan columns inside the 10-block radius, closest columns first so a real bowl crater forms.
  for (let dx = -SCRAMBLE_RADIUS; dx <= SCRAMBLE_RADIUS; dx++) {
    for (let dz = -SCRAMBLE_RADIUS; dz <= SCRAMBLE_RADIUS; dz++) {
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      const x = cx + dx, z = cz + dz;
      if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) continue;
      let topY = null;
      for (let y = Math.min(61, cy + 5); y >= Math.max(2, cy - 5); y--) {
        const id = world.getBlock(x, y, z);
        if (id && isSolid(id) && !isDoorBlock(id) && id !== B.BEDROCK) {
          topY = y;
          break;
        }
      }
      if (topY != null) cols.push({ x, z, topY, d: Math.sqrt(d2) });
    }
  }
  if (!cols.length) return { blocks: [], removeEdits: [], landEdits: [] };

  cols.sort((a, b) => a.d - b.d);

  // Dig 2 layers deep near the center (real crater!) and 1 layer further out.
  for (const col of cols) {
    if (picked.length >= maxBlocks) break;
    const depth = col.d <= 4.5 ? 2 : 1;
    for (let k = 0; k < depth && picked.length < maxBlocks; k++) {
      const y = col.topY - k;
      if (y < 2) break;
      const id = world.getBlock(col.x, y, col.z);
      if (!id || !isSolid(id) || isDoorBlock(id) || id === B.BEDROCK) continue;
      picked.push({ x: col.x, y, z: col.z, id });
      removedKeys.add(`${col.x},${y},${col.z}`);
    }
  }
  if (!picked.length) return { blocks: [], removeEdits: [], landEdits: [] };

  // 2. Build uneven target floor heights after excavation (so blocks land on the crater floor).
  const floorByCol = new Map();
  for (const col of cols) {
    let fy = col.topY;
    while (fy >= 2 && removedKeys.has(`${col.x},${fy},${col.z}`)) fy--;
    floorByCol.set(`${col.x},${col.z}`, fy);
  }

  // 3. Put the scrambled blocks back INTO the crater itself (including the center!)
  //    in an uneven, jumbled mix of heights and shuffled block types.
  const landHeights = new Map(floorByCol);
  const blockIds = picked.map(b => b.id);
  shuffle(blockIds, rng);
  const shuffledCols = [...cols];
  shuffle(shuffledCols, rng);

  const targets = [];
  for (let i = 0; i < picked.length; i++) {
    // Pick from every column inside the crater so scrambled blocks rain back into it unevenly.
    const pickCol = shuffledCols[Math.floor(rng() * shuffledCols.length)];
    const ck = `${pickCol.x},${pickCol.z}`;
    const nextY = (landHeights.get(ck) ?? pickCol.topY - 1) + 1;
    const clampedY = Math.min(62, nextY);
    landHeights.set(ck, clampedY);
    targets.push({ x: pickCol.x, y: clampedY, z: pickCol.z, id: blockIds[i] });
  }

  // Deduplicate exact target coordinates so every placed edit is unique.
  const usedTargets = new Set();
  const finalBlocks = [];
  for (let i = 0; i < picked.length; i++) {
    let tx = targets[i].x, ty = targets[i].y, tz = targets[i].z;
    const b = picked[i];
    while (ty < 62 && usedTargets.has(`${tx},${ty},${tz}`)) ty++;
    if (tx === b.x && ty === b.y && tz === b.z && shuffledCols.length > 1) {
      const alt = shuffledCols[(i + 1) % shuffledCols.length];
      tx = alt.x; tz = alt.z;
      ty = Math.min(62, (landHeights.get(`${tx},${tz}`) ?? alt.topY - 1) + 1);
      while (ty < 62 && usedTargets.has(`${tx},${ty},${tz}`)) ty++;
      landHeights.set(`${tx},${tz}`, ty);
    }
    usedTargets.add(`${tx},${ty},${tz}`);
    finalBlocks.push({
      id: targets[i].id,
      from: { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 },
      to: { x: tx + 0.5, y: ty + 0.5, z: tz + 0.5 },
      toCell: [tx, ty, tz, targets[i].id],
      peak: 6.5 + rng() * 7.5,
      delay: rng() * 0.35,
      duration: 1.35 + rng() * 0.75,
      spinX: (rng() - 0.5) * 9,
      spinY: (rng() - 0.5) * 9,
      spinZ: (rng() - 0.5) * 9,
      tint: tintForBlock(targets[i].id),
    });
  }

  const removeEdits = picked.map(b => [b.x, b.y, b.z, B.AIR]);
  const landEdits = finalBlocks.map(b => b.toCell);
  return { blocks: finalBlocks, removeEdits, landEdits };
}

export class ScrambleEffects {
  constructor(game) {
    this.game = game;
    this.disposed = false;
    this.batches = [];
    this.editQueue = [];
    this.nextSendIn = 0;
    this.group = new THREE.Group();
    this.group.name = 'freeplay-scramble-blocks';
    game.scene.add(this.group);
    this.boxGeo = new THREE.BoxGeometry(0.96, 0.96, 0.96);
    this.boxMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this._dummy = new THREE.Object3D();
    this._col = new THREE.Color();
  }

  _enqueue(edits) {
    for (const batch of chunkEdits(edits, EDIT_BATCH)) this.editQueue.push(batch);
    // Respect worldsvc's 100ms per-command rate limit (especially right after the weapon command).
    this.nextSendIn = Math.max(this.nextSendIn, 0.22);
  }

  _readyToSend() {
    const g = this.game;
    if (!g) return false;
    if (g.connection) {
      if (!g.ready || g.applying || g.transactions?.length || !g.connection.connected
        || g.connection.stage || g.connection.pending) return false;
    }
    return !!g.canEdit?.();
  }

  _flushOne() {
    if (!this.editQueue.length || this.nextSendIn > 0 || !this._readyToSend()) return;
    const next = this.editQueue[0];
    if (this.game.send?.('edit', { edits: next })) {
      this.editQueue.shift();
      this.nextSendIn = 0.22;
    }
  }

  launch(transfer, isShooter = false) {
    const g = this.game;
    if (this.disposed || !g?.world || !Array.isArray(transfer?.center)) return false;
    const seed = `scramble:${transfer.epoch ?? g.connection?.epoch ?? 0}:${transfer.revision ?? 0}`;
    const plan = collectScrambleBlocks(g.world, transfer.center, seed);
    if (!plan.blocks.length) return false;
    while (this.batches.length >= 2) this._dropBatch(this.batches.shift());
    const mesh = new THREE.InstancedMesh(this.boxGeo, this.boxMat, plan.blocks.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false;
    for (let i = 0; i < plan.blocks.length; i++) {
      const b = plan.blocks[i];
      this._dummy.position.set(b.from.x, b.from.y, b.from.z);
      this._dummy.rotation.set(0, 0, 0); this._dummy.scale.set(1, 1, 1); this._dummy.updateMatrix();
      mesh.setMatrixAt(i, this._dummy.matrix); this._col.setHex(b.tint); mesh.setColorAt(i, this._col);
    }
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
    const commitEdits = isShooter;
    if (commitEdits && plan.removeEdits.length) this._enqueue(plan.removeEdits);
    this.batches.push({ mesh, blocks: plan.blocks, landEdits: commitEdits ? plan.landEdits : null, epoch: transfer.epoch ?? g.connection?.epoch ?? 0, age: 0, landed: false });
    g.ui?.message?.(`Scramble! ${plan.blocks.length} floor blocks blasted into the sky!`);
    return true;
  }
  _dropBatch(batch) { batch.mesh.removeFromParent(); batch.mesh.dispose(); }

  update(dt) {
    if (this.disposed) return;
    this.nextSendIn = Math.max(0, this.nextSendIn - dt);
    this._flushOne();
    if (!this.batches.length) return;
    const g = this.game;
    const curEpoch = g.connection?.epoch ?? 0;
    for (let bi = this.batches.length - 1; bi >= 0; bi--) {
      const batch = this.batches[bi];
      if (batch.epoch !== curEpoch) {
        this._dropBatch(batch);
        this.batches.splice(bi, 1);
        continue;
      }
      batch.age += dt;
      let anyFlying = false;
      for (let i = 0; i < batch.blocks.length; i++) {
        const b = batch.blocks[i];
        const rawT = (batch.age - b.delay) / b.duration;
        if (rawT <= 0) {
          this._dummy.position.set(b.from.x, b.from.y, b.from.z);
          this._dummy.rotation.set(0, 0, 0);
          anyFlying = true;
        } else if (rawT >= 1) {
          this._dummy.position.set(b.to.x, b.to.y, b.to.z);
          this._dummy.rotation.set(0, 0, 0);
        } else {
          anyFlying = true;
          const ease = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
          const swirl = Math.sin(rawT * Math.PI) * 1.4;
          const x = b.from.x + (b.to.x - b.from.x) * ease + Math.cos(rawT * Math.PI * 2 + i) * swirl;
          const z = b.from.z + (b.to.z - b.from.z) * ease + Math.sin(rawT * Math.PI * 2 + i) * swirl;
          const yBase = b.from.y + (b.to.y - b.from.y) * ease;
          const y = yBase + Math.sin(rawT * Math.PI) * b.peak;
          this._dummy.position.set(x, y, z);
          this._dummy.rotation.set(rawT * b.spinX, rawT * b.spinY, rawT * b.spinZ);
        }
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        batch.mesh.setMatrixAt(i, this._dummy.matrix);
      }
      batch.mesh.instanceMatrix.needsUpdate = true;

      if (!anyFlying) {
        if (!batch.landed && batch.landEdits?.length) {
          batch.landed = true;
          this._enqueue(batch.landEdits);
        }
        this._dropBatch(batch);
        this.batches.splice(bi, 1);
      }
    }
  }

  clear() {
    while (this.batches.length) this._dropBatch(this.batches.pop());
    this.editQueue.length = 0;
  }

  stats() {
    return {
      batches: this.batches.length,
      flying: this.batches.reduce((n, b) => n + b.blocks.length, 0),
      queuedEdits: this.editQueue.length,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.group.removeFromParent();
    this.boxGeo.dispose();
    this.boxMat.dispose();
  }
}
