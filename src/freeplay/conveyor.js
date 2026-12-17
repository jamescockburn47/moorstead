// Centralized Free Play conveyor-belt direction solver and shared active-block carry
// for players, NPCs/animals, launched sheep, vehicles, and riding blocks.
import { B, isSolid } from '../defs.js';
import { stepGroundedMob } from '../mobMotion.js';

export const CONVEYOR_ID = 216;
export const LAVA_ID = 210;
export const SLIME_ID = 211;
export const SPEED_ID = 212;
export const TNT_ID = 213;
export const GEYSER_ID = 214;
export const ICE_ID = 215;
export const FIREWORKS_ID = 217;
export const MAGMA_ID = 223;

export const BELT_PLAYER_SPEED = 7.4;
export const BELT_MOB_SPEED = 5.4;
export const BELT_BLOCK_SPEED = 5.0;
export const BELT_VEHICLE_SPEED = 7.0;

const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Check whether there is a connected conveyor block in direction (dx, dz) at y, y+1, or y-1.
export function beltStepY(world, bx, by, bz, dx, dz) {
  const nx = bx + dx, nz = bz + dz;
  if (world.getBlock(nx, by, nz) === CONVEYOR_ID) return by;
  if (world.getBlock(nx, by + 1, nz) === CONVEYOR_ID && !isSolid(world.getBlock(bx, by + 2, bz))) return by + 1;
  if (by > 1 && world.getBlock(nx, by - 1, nz) === CONVEYOR_ID) return by - 1;
  return null;
}

export function beltRunLength(world, bx, by, bz, dx, dz, maxSteps = 24) {
  let cx = bx, cy = by, cz = bz, count = 0;
  for (let i = 0; i < maxSteps; i++) {
    const ny = beltStepY(world, cx, cy, cz, dx, dz);
    if (ny == null) break;
    cx += dx; cy = ny; cz += dz;
    count++;
  }
  return count;
}

// Distinguish a true 90-degree corner from adjacent parallel lanes at the exit end of a wide belt.
function isTrueCornerTurn(world, bx, by, bz, prev, pdx, pdz) {
  let cx = bx, cy = by, cz = bz;
  for (let k = 1; k <= 8; k++) {
    const ny = beltStepY(world, cx, cy, cz, pdx, pdz);
    if (ny == null) return false;
    cx += pdx; cy = ny; cz += pdz;
    const back1 = beltStepY(world, cx, cy, cz, -prev.dx, -prev.dz);
    if (back1 == null) return true;
    const back2 = beltStepY(world, cx - prev.dx, back1, cz - prev.dz, -prev.dx, -prev.dz);
    if (back2 == null && k >= 2) return true;
  }
  return true;
}

function snapCardinal(vec) {
  if (!vec) return null;
  const x = vec.x || 0, z = vec.z || 0;
  if (Math.hypot(x, z) < 0.05) return null;
  return Math.abs(x) >= Math.abs(z)
    ? { dx: x >= 0 ? 1 : -1, dz: 0 }
    : { dx: 0, dz: z >= 0 ? 1 : -1 };
}

// Resolve unit cardinal carry direction { dx, dz } for conveyor block (bx, by, bz).
// Preserves travel momentum along straight runs, corners cleanly around L/U turns,
// and keeps carrying cleanly off the exit end rather than bouncing backward.
export function resolveConveyorDir(world, bx, by, bz, prevDir = null, fallbackDir = null) {
  if (prevDir && (prevDir.dx || prevDir.dz)) {
    if (beltStepY(world, bx, by, bz, prevDir.dx, prevDir.dz) != null) {
      return { dx: prevDir.dx, dz: prevDir.dz };
    }
    const perps = [[-prevDir.dz || 0, prevDir.dx || 0], [prevDir.dz || 0, -prevDir.dx || 0]];
    const turns = [];
    for (const [pdx, pdz] of perps) {
      if (isTrueCornerTurn(world, bx, by, bz, prevDir, pdx, pdz)) {
        turns.push({ dx: pdx, dz: pdz, len: beltRunLength(world, bx, by, bz, pdx, pdz) });
      }
    }
    if (turns.length === 1) return { dx: turns[0].dx, dz: turns[0].dz };
    if (turns.length === 2) {
      if (fallbackDir) {
        const d0 = turns[0].dx * (fallbackDir.x || 0) + turns[0].dz * (fallbackDir.z || 0);
        const d1 = turns[1].dx * (fallbackDir.x || 0) + turns[1].dz * (fallbackDir.z || 0);
        if (Math.abs(d0 - d1) > 0.2) return d0 > d1 ? { dx: turns[0].dx, dz: turns[0].dz } : { dx: turns[1].dx, dz: turns[1].dz };
      }
      return turns[0].len >= turns[1].len ? { dx: turns[0].dx, dz: turns[0].dz } : { dx: turns[1].dx, dz: turns[1].dz };
    }
    // End of the track: keep ejecting smoothly in travel direction.
    return { dx: prevDir.dx, dz: prevDir.dz };
  }

  const runs = CARDINALS.map(([dx, dz]) => ({ dx, dz, len: beltRunLength(world, bx, by, bz, dx, dz) }));
  const active = runs.filter(r => r.len > 0);
  if (active.length === 0) return snapCardinal(fallbackDir) || { dx: 0, dz: 1 };
  if (active.length === 1) return { dx: active[0].dx, dz: active[0].dz };

  // Prefer the dominant track axis (e.g. a 3-wide, 10-long conveyor highway runs along its length).
  const spanX = runs[0].len + runs[1].len;
  const spanZ = runs[2].len + runs[3].len;
  let candidates = active;
  if (spanX > spanZ + 1) candidates = active.filter(r => r.dx !== 0);
  else if (spanZ > spanX + 1) candidates = active.filter(r => r.dz !== 0);

  if (candidates.length === 1) return { dx: candidates[0].dx, dz: candidates[0].dz };
  const maxLen = Math.max(...candidates.map(r => r.len));
  const minLen = Math.min(...candidates.map(r => r.len));
  // Clearly near one end of the belt: carry into the longer remaining run unless entry strongly opposes.
  if (minLen === 0 || (maxLen >= minLen * 2 && !fallbackDir)) {
    const best = candidates.find(r => r.len === maxLen);
    return { dx: best.dx, dz: best.dz };
  }
  if (fallbackDir) {
    const mag = Math.hypot(fallbackDir.x || 0, fallbackDir.z || 0);
    if (mag > 0.05) {
      const fx = (fallbackDir.x || 0) / mag, fz = (fallbackDir.z || 0) / mag;
      let best = null, bestDot = 0.25;
      for (const r of candidates) {
        const dot = r.dx * fx + r.dz * fz;
        if (dot > bestDot) { bestDot = dot; best = r; }
      }
      if (best) return { dx: best.dx, dz: best.dz };
    }
  }
  // Tie-break deterministically: longest run, then +X over -X, +Z over -Z.
  candidates.sort((a, b) => (b.len - a.len) || (b.dx - a.dx) || (b.dz - a.dz));
  return { dx: candidates[0].dx, dz: candidates[0].dz };
}

// Gentle lane centering for 1-wide conveyor tracks so riders stay centered around corners.
export function beltCenterNudge(world, bx, by, bz, x, z, dir, strength = 2.6) {
  const px = -dir.dz, pz = dir.dx;
  const hasSide = world.getBlock(bx + px, by, bz + pz) === CONVEYOR_ID
    || world.getBlock(bx - px, by, bz - pz) === CONVEYOR_ID;
  if (hasSide) return { x: 0, z: 0 };
  if (dir.dx !== 0) return { x: 0, z: Math.max(-2.4, Math.min(2.4, (bz + 0.5 - z) * strength)) };
  return { x: Math.max(-2.4, Math.min(2.4, (bx + 0.5 - x) * strength)), z: 0 };
}

// Shared active-block physics for Free Play NPCs & animals (conveyor carry + bounce/launch/speed).
// Returns true when an active block took over this tick's grounded motion.
export function stepMobOnActiveBlocks(world, m, dt) {
  if (!world || !m?.pos) return false;
  const bx = Math.floor(m.pos.x), by = Math.floor(m.pos.y - 0.14), bz = Math.floor(m.pos.z);
  const under = world.getBlock(bx, by, bz);

  if (under === SLIME_ID && m.onGround) {
    m.vel.y = 14.5; m.onGround = false; m.goal = null;
  } else if (under === LAVA_ID && m.onGround) {
    m.vel.y = 13.0; m.onGround = false; m.goal = null;
  } else {
    for (let dy = 0; dy <= 8; dy++) {
      const gy = Math.floor(m.pos.y) - dy;
      if (gy < 1) break;
      const b = world.getBlock(bx, gy, bz);
      if (b === GEYSER_ID) { m.vel.y = Math.max(m.vel.y, 10.5); m.onGround = false; break; }
      if (b !== B.AIR && dy > 0) break;
    }
  }

  if (under === CONVEYOR_ID) {
    const dir = resolveConveyorDir(world, bx, by, bz, m._beltDir, { x: Math.sin(m.yaw), z: Math.cos(m.yaw) });
    m._beltDir = dir; m._beltGrace = 0.2;
    const nudge = beltCenterNudge(world, bx, by, bz, m.pos.x, m.pos.z, dir, 3.0);
    const vx = dir.dx * BELT_MOB_SPEED + nudge.x, vz = dir.dz * BELT_MOB_SPEED + nudge.z;
    const res = stepGroundedMob(world, m, vx, vz, dt, { isAnimal: m.animal, climbBuilt: true, updateYaw: false });
    m.moved += res.moved; m.goal = null; m.partner = null;
    if (m.state === 'social') m.state = 'stroll';
    const targetYaw = Math.atan2(dir.dx, dir.dz);
    let diff = targetYaw - m.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    m.yaw += diff * Math.min(1, dt * 8);
    return true;
  }

  if (under === SPEED_ID) {
    const vx = Math.sin(m.yaw) * 8.5, vz = Math.cos(m.yaw) * 8.5;
    const res = stepGroundedMob(world, m, vx, vz, dt, { isAnimal: m.animal, climbBuilt: true, updateYaw: false });
    m.moved += res.moved; m.goal = null;
    return true;
  }

  if (m._beltGrace > 0) {
    m._beltGrace = Math.max(0, m._beltGrace - dt);
    if (m._beltGrace <= 0) m._beltDir = null;
  }
  return false;
}

// Check if any floor cell of a grounded vehicle rests on a conveyor belt and return carry vector.
export function sampleVehicleBelt(world, body, pose, vehiclePointFn, prevDir = null) {
  if (!world || !body?.floor || !pose) return null;
  for (const cell of body.floor) {
    const p = vehiclePointFn(pose, cell);
    const bx = Math.floor(p.x), by = Math.floor(p.y - 0.62), bz = Math.floor(p.z);
    if (world.getBlock(bx, by, bz) === CONVEYOR_ID) {
      const fwd = { x: Math.sin(pose.yaw), z: -Math.cos(pose.yaw) };
      const dir = resolveConveyorDir(world, bx, by, bz, prevDir, fwd);
      return { dir, vx: dir.dx * BELT_VEHICLE_SPEED, vz: dir.dz * BELT_VEHICLE_SPEED };
    }
  }
  return null;
}
