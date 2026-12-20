// Scramble Gun (block gravity gun): launches exposed blocks within a 10-block radius
// into the air, tumbles & scrambles them sideways, and drops them back down in a new order.
import * as THREE from 'three';
import { B, isSolid } from '../defs.js';
import { mulberry32, strSeed } from '../noise.js';
import { isDoorBlock } from './doors.js';

export const SCRAMBLE_RADIUS = 10;
export const MAX_SCRAMBLE_BLOCKS = 64;

const BLOCK_TINTS = new Map([
  [B.GRASS, 0x62a845], [B.DIRT, 0x7d5836], [B.STONE, 0x8b9096], [B.SAND, 0xe0cc8a],
  [B.WOOD, 0x6b4728], [B.LOG, 0x6b4728], [B.PLANKS, 0xb88b52], [B.LEAVES, 0x4b8a3a],
  [B.COBBLE, 0x777c82], [B.STONEBRICK, 0x9499a0], [B.BRICK, 0xb0533c], [B.SNOW, 0xf2f7fc],
  [B.GRAVEL, 0x8c877f], [B.SLATE, 0x4d5461], [B.CLAY, 0x9e7d6c], [B.GLASS, 0xb6e8fa],
  [213, 0xc92c22], [222, 0xe8b52c], [224, 0x2f1e42], [229, 0xff9a28],
]);

function tintForBlock(id) {
  if (BLOCK_TINTS.has(id)) return BLOCK_TINTS.get(id);
  const h = (id * 2654435761) >>> 0;
  return ((h & 0x7f) + 0x70) << 16 | (((h >> 8) & 0x7f) + 0x68) << 8 | (((h >> 16) & 0x7f) + 0x68);
}

function isExposed(world, x, y, z) {
  for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]]) {
    const yy = y + dy;
    if (yy < 0 || yy > 63) continue;
    if (!isSolid(world.getBlock(x + dx, yy, z + dz))) return true;
  }
  return false;
}

export function collectScrambleBlocks(world, center, seed, maxBlocks = MAX_SCRAMBLE_BLOCKS) {
  if (!world || !Array.isArray(center) || center.length !== 3) {
    return { blocks: [], removeEdits: [], landEdits: [] };
  }
  const [cx, cy, cz] = center;
  const rng = mulberry32(strSeed(String(seed)));
  const topCandidates = [];
  const otherCandidates = [];
  const r2 = SCRAMBLE_RADIUS * SCRAMBLE_RADIUS;

  for (let dx = -SCRAMBLE_RADIUS; dx <= SCRAMBLE_RADIUS; dx++) {
    for (let dz = -SCRAMBLE_RADIUS; dz <= SCRAMBLE_RADIUS; dz++) {
      if (dx * dx + dz * dz > r2) continue;
      const x = cx + dx, z = cz + dz;
      if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) continue;
      const yMin = Math.max(2, cy - 3), yMax = Math.min(61, cy + 5);
      for (let y = yMax; y >= yMin; y--) {
        const id = world.getBlock(x, y, z);
        if (!id || !isSolid(id) || isDoorBlock(id) || id === B.BEDROCK) continue;
        if (!isExposed(world, x, y, z)) continue;
        const entry = { x, y, z, id };
        if (!isSolid(world.getBlock(x, y + 1, z))) topCandidates.push(entry);
        else otherCandidates.push(entry);
      }
    }
  }

  const shuffle = arr => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
  };
  shuffle(topCandidates);
  shuffle(otherCandidates);

  const picked = topCandidates.concat(otherCandidates).slice(0, maxBlocks);
  if (!picked.length) return { blocks: [], removeEdits: [], landEdits: [] };

  // Scramble both the IDs and target landing slots so nothing lands in its original order.
  const targetSlots = picked.map(b => ({ x: b.x, y: b.y, z: b.z }));
  shuffle(targetSlots);
  if (targetSlots.length > 1) {
    // Rotate by 1..n-1 so even a 2-block pick definitely swaps!
    const shift = 1 + Math.floor(rng() * (targetSlots.length - 1));
    const rotated = targetSlots.map((_, i) => targetSlots[(i + shift) % targetSlots.length]);
    for (let i = 0; i < targetSlots.length; i++) targetSlots[i] = rotated[i];
  }

  const removeEdits = picked.map(b => [b.x, b.y, b.z, B.AIR]);
  const landEdits = picked.map((b, i) => [targetSlots[i].x, targetSlots[i].y, targetSlots[i].z, b.id]);
  const blocks = picked.map((b, i) => ({
    id: b.id,
    from: { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 },
    to: { x: targetSlots[i].x + 0.5, y: targetSlots[i].y + 0.5, z: targetSlots[i].z + 0.5 },
    peak: 6.5 + rng() * 6.5,
    delay: rng() * 0.35,
    duration: 1.35 + rng() * 0.65,
    spinX: (rng() - 0.5) * 9,
    spinY: (rng() - 0.5) * 9,
    spinZ: (rng() - 0.5) * 9,
    tint: tintForBlock(b.id),
  }));

  return { blocks, removeEdits, landEdits };
}

export class ScrambleEffects {
  constructor(game) {
    this.game = game;
    this.disposed = false;
    this.batches = [];
    this.group = new THREE.Group();
    this.group.name = 'freeplay-scramble-blocks';
    game.scene.add(this.group);
    this.boxGeo = new THREE.BoxGeometry(0.96, 0.96, 0.96);
    this.boxMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this._dummy = new THREE.Object3D();
    this._col = new THREE.Color();
  }

  launch(transfer, isShooter = false) {
    const g = this.game;
    if (this.disposed || !g?.world || !Array.isArray(transfer?.center)) return false;
    const seed = `scramble:${transfer.epoch ?? g.connection?.epoch ?? 0}:${transfer.revision ?? 0}`;
    const plan = collectScrambleBlocks(g.world, transfer.center, seed);
    if (!plan.blocks.length) return false;

    // Keep active visual batches bounded.
    while (this.batches.length >= 2) this._dropBatch(this.batches.shift());

    const mesh = new THREE.InstancedMesh(this.boxGeo, this.boxMat, plan.blocks.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < plan.blocks.length; i++) {
      const b = plan.blocks[i];
      this._dummy.position.set(b.from.x, b.from.y, b.from.z);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      mesh.setMatrixAt(i, this._dummy.matrix);
      this._col.setHex(b.tint);
      mesh.setColorAt(i, this._col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);

    const commitEdits = isShooter && !!g.canEdit?.();
    if (commitEdits && plan.removeEdits.length) {
      g.send?.('edit', { edits: plan.removeEdits });
    }

    this.batches.push({
      mesh,
      blocks: plan.blocks,
      landEdits: commitEdits ? plan.landEdits : null,
      epoch: transfer.epoch ?? g.connection?.epoch ?? 0,
      age: 0,
      landed: false,
    });
    g.ui?.message?.(`Scramble! ${plan.blocks.length} blocks launched skyward!`);
    return true;
  }

  _dropBatch(batch) {
    batch.mesh.removeFromParent();
    batch.mesh.dispose();
  }

  update(dt) {
    if (this.disposed || !this.batches.length) return;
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
        if (!batch.landed && batch.landEdits?.length && g.canEdit?.()) {
          batch.landed = true;
          g.send?.('edit', { edits: batch.landEdits });
        }
        this._dropBatch(batch);
        this.batches.splice(bi, 1);
      }
    }
  }

  clear() {
    while (this.batches.length) this._dropBatch(this.batches.pop());
  }

  stats() {
    return {
      batches: this.batches.length,
      flying: this.batches.reduce((n, b) => n + b.blocks.length, 0),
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
