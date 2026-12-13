// Centralized Base Flag dry-ground spot finder & safe chunk-loaded respawn resolver.
// Shared across Victorian 1900, Viking 900 AD, Multiplayer, and Free Play.
import { B, CHUNK, HEIGHT, isSolid, isCutout } from './defs.js';

// Find the best valid dry-ground block coordinate [x, y, z] for planting a Base Flag
// near the player (preferring the aimed block within range, then dry ground beneath/beside player).
export function findBaseFlagSpot(world, playerPos, playerYaw = 0, hit = null, { maxHitDist = 10 } = {}) {
  if (!world || !playerPos) return null;
  const candidates = [];
  if (hit && hit.y >= 1 && hit.y < HEIGHT - 1 && (hit.dist == null || hit.dist <= maxHitDist)) {
    const hitId = world.getBlock(hit.x, hit.y, hit.z);
    if (isCutout(hitId)) {
      candidates.push([hit.x, hit.y, hit.z]);
    } else if (hit.face) {
      candidates.push([hit.x + hit.face[0], hit.y + hit.face[1], hit.z + hit.face[2]]);
    }
  }
  const bx = Math.floor(playerPos.x), by = Math.floor(playerPos.y), bz = Math.floor(playerPos.z);
  const fx = Math.round(-Math.sin(playerYaw || 0) * 5), fz = Math.round(-Math.cos(playerYaw || 0) * 5);
  const offsets = [[0, 0], [fx, fz], [1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dz] of offsets) {
    if (typeof world.surfaceY === 'function') {
      const sy = world.surfaceY(bx + dx, bz + dz);
      if (sy != null && sy >= 2 && sy <= HEIGHT - 2) candidates.push([bx + dx, sy, bz + dz]);
    }
    for (const dy of [0, 1, -1]) candidates.push([bx + dx, by + dy, bz + dz]);
  }
  for (const [x, y, z] of candidates) {
    if (y < 2 || y >= HEIGHT - 2) continue;
    if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) continue;
    if (typeof world.isProtected === 'function' && world.isProtected(x, z)) continue;
    const cur = world.getBlock(x, y, z);
    const below = world.getBlock(x, y - 1, z);
    if (!isSolid(cur) && cur !== B.WATER && isSolid(below)) return [x, y, z];
  }
  return null;
}

// Ensure chunks around `homePos` are generated and resolve a safe non-suffocating spawn position
// with 2 blocks of open headroom beside (or above) the player's Base Flag.
export function resolveSafeBaseSpawn(world, homePos) {
  if (!homePos || !Number.isFinite(homePos.x) || !Number.isFinite(homePos.y) || !Number.isFinite(homePos.z)) {
    return null;
  }
  const x = Math.floor(homePos.x), y = Math.floor(homePos.y), z = Math.floor(homePos.z);
  if (world && typeof world.ensureChunk === 'function') {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) world.ensureChunk(cx + dx, cz + dz);
    }
  }
  if (world) {
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = x + dx, tz = z + dz;
      if (!isSolid(world.getBlock(tx, y, tz)) && !isSolid(world.getBlock(tx, y + 1, tz))) {
        return { x: tx + 0.5, y: y + 0.2, z: tz + 0.5 };
      }
    }
    // Fallback: scan up the flag column until 2 clear headroom blocks are found
    for (let sy = y + 1; sy < HEIGHT - 2; sy++) {
      if (!isSolid(world.getBlock(x, sy, z)) && !isSolid(world.getBlock(x, sy + 1, z))) {
        return { x: x + 0.5, y: sy + 0.2, z: z + 0.5 };
      }
    }
  }
  return { x: x + 0.5, y: y + 1.2, z: z + 0.5 };
}
