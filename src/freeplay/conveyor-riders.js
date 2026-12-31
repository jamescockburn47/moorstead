// Smooth gliding 3D block riders for Free Play conveyor belts.
// Blocks placed onto a belt glide along straight runs, corners, and 1-block belt steps,
// fall off ledges, bounce on slime/geysers, detonate TNT on lava, and commit once settled.
import * as THREE from 'three';
import { B, BLOCKS, isSolid, isClear } from '../defs.js';
import { tileUV } from '../textures.js';
import {
  CONVEYOR_ID, LAVA_ID, SLIME_ID, TNT_ID, GEYSER_ID, FIREWORKS_ID, MAGMA_ID,
  BELT_BLOCK_SPEED, resolveConveyorDir, beltStepY,
} from './conveyor.js';

const MAX_RIDERS = 24, BLOCK_GRAVITY = 26;
const FACES = [
  { dir: [-1, 0, 0], corners: [[0, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 1, 1, 1, 1], [0, 0, 1, 1, 0]] },
  { dir: [1, 0, 0], corners: [[1, 1, 1, 0, 1], [1, 0, 1, 0, 0], [1, 1, 0, 1, 1], [1, 0, 0, 1, 0]] },
  { dir: [0, -1, 0], corners: [[1, 0, 1, 1, 0], [0, 0, 1, 0, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { dir: [0, 1, 0], corners: [[0, 1, 1, 1, 1], [1, 1, 1, 0, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]] },
  { dir: [0, 0, -1], corners: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [1, 1, 0, 0, 1], [0, 1, 0, 1, 1]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1]] },
];
const SHADE = [0.84, 0.84, 0.62, 1.0, 0.76, 0.76];
const cellKey = (x, y, z) => `${x},${y},${z}`;

export function isConveyableBlock(id) {
  if (!Number.isInteger(id) || id <= 0) return false;
  if (id === CONVEYOR_ID || id === B.WATER || id === B.BOG || id === B.HOME_FLAG || id === 206 || BLOCKS[id]?.plate || BLOCKS[id]?.model) return false;
  return !!BLOCKS[id]?.tex;
}

function buildBlockGeometry(id) {
  const def = BLOCKS[id], position = [], normal = [], uv = [], color = [], indices = [];
  for (let f = 0; f < FACES.length; f++) {
    const { dir, corners } = FACES[f];
    const tile = f === 3 ? def.tex.t : f === 2 ? def.tex.b : (f === 5 && def.sFront != null ? def.sFront : def.tex.s);
    const [u0, v0, u1, v1] = tileUV(tile), base = position.length / 3;
    for (const c of corners) {
      position.push(c[0] - 0.5, c[1], c[2] - 0.5); normal.push(...dir);
      uv.push(u0 + c[3] * (u1 - u0), v0 + c[4] * (v1 - v0)); color.push(SHADE[f], SHADE[f], SHADE[f]);
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(indices); geo.computeBoundingSphere();
  return geo;
}

export class ConveyorBlockRiders {
  constructor(game, activeBlocks) {
    this.game = game; this.active = activeBlocks; this.riders = [];
    this.group = new THREE.Group(); this.group.name = 'freeplay-conveyor-blocks';
    game.scene.add(this.group);
    this.opaqueMat = new THREE.MeshLambertMaterial({ map: game.atlas || null, vertexColors: true });
    this.cutoutMat = new THREE.MeshLambertMaterial({ map: game.atlas || null, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide });
    this.geoCache = new Map();
    this.epoch = game.connection?.epoch ?? 0;
  }

  _geometryFor(id) {
    let geo = this.geoCache.get(id);
    if (!geo) { geo = buildBlockGeometry(id); this.geoCache.set(id, geo); }
    return geo;
  }

  _isOccupied(x, y, z, ignore = null) {
    if (isSolid(this.game.world.getBlock(x, y, z))) return true;
    for (const r of this.riders) {
      if (r !== ignore && r.settled && r.commitCell && r.commitCell[0] === x && r.commitCell[1] === y && r.commitCell[2] === z) return true;
    }
    return false;
  }

  _canAdvanceFrom(x, y, z, dir, ignore = null) {
    const nx = x + dir.dx, nz = z + dir.dz;
    if (!this._isOccupied(nx, y, nz, ignore)) return { ok: true, y };
    if (this.game.world.getBlock(nx, y, nz) === CONVEYOR_ID && y + 1 <= 63
      && !this._isOccupied(nx, y + 1, nz, ignore) && !this._isOccupied(x, y + 1, z, ignore)) {
      return { ok: true, y: y + 1 };
    }
    return { ok: false, y };
  }

  tryLaunch(x, y, z, id, lookDir = null) {
    const w = this.game.world;
    if (!w || !isConveyableBlock(id) || y < 1 || y > 63 || w.getBlock(x, y - 1, z) !== CONVEYOR_ID) return false;
    const dir = resolveConveyorDir(w, x, y - 1, z, null, lookDir);
    if (!this._canAdvanceFrom(x, y, z, dir).ok) return false;
    return this.spawn(x, y, z, id, dir);
  }

  spawn(x, y, z, id, dir) {
    if (!isConveyableBlock(id)) return false;
    while (this.riders.length >= MAX_RIDERS) this._removeRider(this.riders.find(r => !r.settled) || this.riders[0]);
    const mat = BLOCKS[id]?.kind === 'cutout' || isClear(id) ? this.cutoutMat : this.opaqueMat;
    const mesh = new THREE.Mesh(this._geometryFor(id), mat);
    mesh.position.set(x + 0.5, y + 0.01, z + 0.5); mesh.scale.setScalar(0.94);
    this.group.add(mesh);
    this.riders.push({
      id, x, y, z, vx: dir.dx * BELT_BLOCK_SPEED, vy: 0, vz: dir.dz * BELT_BLOCK_SPEED,
      dir: { dx: dir.dx, dz: dir.dz }, falling: false, settled: false, commitCell: null,
      committing: false, fwTimer: 0.4, age: 0, mesh,
    });
    return true;
  }

  collectWokenBlocks(bx, by, bz) {
    const w = this.game.world;
    if (!w?.overrides) return [];
    const woken = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const cx = bx + dx, cz = bz + dz, id = w.overrides.getCell(cx, by, cz);
      if (!isConveyableBlock(id) || w.getBlock(cx, by - 1, cz) !== CONVEYOR_ID || isSolid(w.getBlock(cx, by + 1, cz))) continue;
      const dir = resolveConveyorDir(w, cx, by - 1, cz, null, { x: -dx, z: -dz });
      if (dir.dx === -dx && dir.dz === -dz) woken.push({ x: cx, y: by, z: cz, id, dir });
    }
    // A sign with words stays put: sliding away would lose what it says.
    return woken.filter(b => !this.game.signs?.words.has(`${b.x},${b.y},${b.z}`));
  }

  _removeRider(rider) {
    const idx = this.riders.indexOf(rider);
    if (idx !== -1) this.riders.splice(idx, 1);
    rider.mesh?.removeFromParent();
  }

  _settleRider(r, cx, cy, cz) {
    let ty = Math.max(1, Math.min(63, cy));
    while (ty <= 63 && this._isOccupied(cx, ty, cz, r)) ty++;
    if (ty > 63 || !this.game.world.isLoaded(cx, cz)) { this._removeRider(r); return; }
    r.x = cx; r.y = ty; r.z = cz; r.vx = r.vy = r.vz = 0;
    r.settled = true; r.commitCell = [cx, ty, cz];
    r.mesh.position.set(cx + 0.5, ty, cz + 0.5); r.mesh.scale.setScalar(1.0);
  }

  _stepAirborne(r, dt, w, cz) {
    if (!r.falling && r.vy <= 0) { r.vx *= 0.45; r.vz *= 0.45; }
    r.falling = true; r.vy = Math.max(-32, r.vy - BLOCK_GRAVITY * dt);
    const nx = r.x + r.vx * dt, nz = r.z + r.vz * dt, probeY = Math.max(1, Math.floor(r.y + 0.1));
    if (!this._isOccupied(Math.floor(nx + 0.5), probeY, cz, r)) r.x = nx; else r.vx = 0;
    if (!this._isOccupied(Math.floor(r.x + 0.5), probeY, Math.floor(nz + 0.5), r)) r.z = nz; else r.vz = 0;
    r.vx *= Math.max(0, 1 - dt * 1.6); r.vz *= Math.max(0, 1 - dt * 1.6);
    const ny = r.y + r.vy * dt, lx = Math.floor(r.x + 0.5), lz = Math.floor(r.z + 0.5);
    if (r.vy <= 0 && this._isOccupied(lx, Math.floor(ny), lz, r)) {
      const landY = Math.floor(ny) + 1, underLand = w.getBlock(lx, landY - 1, lz);
      r.y = landY; r.vy = 0; r.falling = false;
      if (underLand === SLIME_ID) { r.vy = 13.5; r.falling = true; this.active?._beep(180, 580, 0.14, 0.1, 'sine'); }
      else if ((underLand === LAVA_ID || underLand === MAGMA_ID) && r.id === TNT_ID) { this._removeRider(r); this.active?.triggerTNT(lx, Math.min(63, landY), lz); return; }
      else if (underLand === GEYSER_ID) { r.vy = 11.5; r.falling = true; }
      else if (underLand !== CONVEYOR_ID) { this._settleRider(r, lx, landY, lz); return; }
    } else {
      r.y = ny;
      if (r.y < 1) { this._settleRider(r, lx, 1, lz); return; }
    }
    r.mesh.position.set(r.x + 0.5, r.y + 0.01, r.z + 0.5);
  }

  _stepRider(r, dt) {
    const w = this.game.world; r.age += dt;
    const cx = Math.floor(r.x + 0.5), cy = Math.floor(r.y + 0.05), cz = Math.floor(r.z + 0.5);
    if (!w.isLoaded(cx, cz) || cy < 1) { this._removeRider(r); return; }
    if (r.id === FIREWORKS_ID && !r.settled) {
      r.fwTimer -= dt;
      if (r.fwTimer <= 0) { r.fwTimer = 0.85; this.active?.launchFirework(cx, cy, cz); }
    }
    const below = w.getBlock(cx, cy - 1, cz);
    if (r.falling || r.vy > 0 || !this._isOccupied(cx, cy - 1, cz, r)) { this._stepAirborne(r, dt, w, cz); return; }
    if (below === SLIME_ID) { r.vy = 13.5; r.vx = r.dir.dx * 3.8; r.vz = r.dir.dz * 3.8; r.falling = true; this.active?._beep(180, 580, 0.14, 0.1, 'sine'); return; }
    if (below === GEYSER_ID) { r.vy = 11.5; r.falling = true; return; }
    if ((below === LAVA_ID || below === MAGMA_ID) && r.id === TNT_ID) { this._removeRider(r); this.active?.triggerTNT(cx, cy, cz); return; }

    if (below === CONVEYOR_ID) {
      const nextDir = resolveConveyorDir(w, cx, cy - 1, cz, r.dir, null);
      if (nextDir.dx !== r.dir.dx || nextDir.dz !== r.dir.dz) {
        const toTurn = r.dir.dx !== 0 ? (cx - r.x) * r.dir.dx : (cz - r.z) * r.dir.dz;
        if (toTurn > 0.08) {
          const step = Math.min(toTurn, BELT_BLOCK_SPEED * dt);
          r.x += r.dir.dx * step; r.z += r.dir.dz * step;
          r.mesh.position.set(r.x + 0.5, r.y + 0.01, r.z + 0.5); return;
        }
        r.x = cx; r.z = cz; r.dir = nextDir;
      }
      const adv = this._canAdvanceFrom(cx, cy, cz, r.dir, r), pull = Math.min(1, dt * 10);
      if (r.dir.dx !== 0) r.z += (cz - r.z) * pull; else r.x += (cx - r.x) * pull;
      if (!adv.ok) {
        const toCenter = r.dir.dx !== 0 ? (cx - r.x) * r.dir.dx : (cz - r.z) * r.dir.dz;
        if (toCenter <= 0.06) { this._settleRider(r, cx, cy, cz); return; }
      }
      const step = BELT_BLOCK_SPEED * dt;
      r.vx = r.dir.dx * BELT_BLOCK_SPEED; r.vz = r.dir.dz * BELT_BLOCK_SPEED;
      r.x += r.dir.dx * step; r.z += r.dir.dz * step;
      const prog = r.dir.dx !== 0 ? (r.x - cx) * r.dir.dx : (r.z - cz) * r.dir.dz;
      if (adv.ok && adv.y > cy) { if (prog > 0.35) r.y = cy + 1; }
      else {
        const nextBeltY = beltStepY(w, cx, cy - 1, cz, r.dir.dx, r.dir.dz);
        if (nextBeltY != null && nextBeltY < cy - 1 && prog > 0.5) r.y = nextBeltY + 1;
      }
      r.mesh.position.set(r.x + 0.5, r.y + 0.01, r.z + 0.5); return;
    }

    const toCenter = r.dir.dx !== 0 ? (cx - r.x) * r.dir.dx : (cz - r.z) * r.dir.dz;
    if (toCenter > 0.08) {
      r.x += r.dir.dx * BELT_BLOCK_SPEED * dt; r.z += r.dir.dz * BELT_BLOCK_SPEED * dt;
      r.mesh.position.set(r.x + 0.5, r.y + 0.01, r.z + 0.5);
    } else this._settleRider(r, cx, cy, cz);
  }

  _flushCommits(dt) {
    const g = this.game, w = g.world;
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i];
      if (r.committing && r.commitCell) {
        const [x, y, z] = r.commitCell;
        r.commitWait = (r.commitWait || 0) + dt;
        if (w.getBlock(x, y, z) === r.id || (r.commitWait > 2.5 && !g.connection?.pending)) this._removeRider(r);
      }
    }
    if (!g.ready || g.applying || g.transactions?.length || !g.connection?.connected || g.connection?.stage || g.connection?.pending) return;
    const ready = this.riders.filter(r => r.settled && !r.committing && r.commitCell);
    if (!ready.length) return;
    const seen = new Set(), edits = [], batch = [];
    for (const r of ready) {
      if (edits.length >= 64) break;
      const [x, y, z] = r.commitCell, k = cellKey(x, y, z);
      if (seen.has(k) || isSolid(w.getBlock(x, y, z))) { this._removeRider(r); continue; }
      seen.add(k); edits.push([x, y, z, r.id]); batch.push(r);
    }
    if (edits.length && g.send('edit', { edits })) for (const r of batch) r.committing = true;
  }

  update(dt) {
    const curEpoch = this.game.connection?.epoch ?? 0;
    if (curEpoch !== this.epoch) { this.clear(); this.epoch = curEpoch; }
    for (const r of [...this.riders]) if (!r.settled) this._stepRider(r, dt);
    this._flushCommits(dt);
  }

  clear() { for (const r of this.riders) r.mesh?.removeFromParent(); this.riders.length = 0; }

  dispose() {
    this.clear(); this.group.removeFromParent();
    for (const geo of this.geoCache.values()) geo.dispose();
    this.geoCache.clear(); this.opaqueMat.dispose(); this.cutoutMat.dispose();
  }
}
