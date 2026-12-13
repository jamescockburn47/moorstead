// Centralized block placement, overlap, and unsupported-cutout drop rules.
// Shared across Victorian 1900, Viking 900 AD, Multiplayer, and Free Play.
import { B, BLOCKS, HEIGHT, isSolid, isCutout } from './defs.js';

// True if solid block at integer cell (bx, by, bz) overlaps the player's standing AABB.
export function overlapsPlayer(bx, by, bz, playerPos, hw = 0.3, h = 1.75) {
  if (!playerPos) return false;
  return bx + 1 > playerPos.x - hw && bx < playerPos.x + hw
    && bz + 1 > playerPos.z - hw && bz < playerPos.z + hw
    && by + 1 > playerPos.y && by < playerPos.y + h;
}

// Validate whether block `id` can be legally placed at (x, y, z).
// Returns { ok: true } or { ok: false, reason }.
export function canPlaceBlockAt(world, x, y, z, id, playerPos, { hw = 0.3, h = 1.75 } = {}) {
  if (y < 1 || y >= HEIGHT) return { ok: false, reason: 'bounds' };
  if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) return { ok: false, reason: 'unloaded' };
  if (typeof world.isProtected === 'function' && world.isProtected(x, z)) return { ok: false, reason: 'protected' };
  const cur = world.getBlock(x, y, z);
  if (isSolid(cur)) return { ok: false, reason: 'occupied' };
  const def = BLOCKS[id];
  if (def?.kind === 'solid' && overlapsPlayer(x, y, z, playerPos, hw, h)) {
    return { ok: false, reason: 'overlap' };
  }
  if (def?.kind === 'cutout' && !isSolid(world.getBlock(x, y - 1, z))) {
    return { ok: false, reason: 'support' };
  }
  return { ok: true };
}

// Given a list of outgoing [x, y, z, nextId] edits (e.g. digging a block to B.AIR or B.WATER),
// append [x, y + 1, z, B.AIR] for any unsupported cutout plant (heather, fern, flowers, bracken)
// sitting directly on top of a cleared block, preventing floating flora across ALL worlds.
export function appendUnsupportedCutouts(world, edits, maxEdits = 64) {
  const out = [];
  const seen = new Set();
  for (const row of edits) {
    const k = `${row[0]},${row[1]},${row[2]}`;
    if (!seen.has(k)) { seen.add(k); out.push(row); }
  }
  for (const [x, y, z, nextId] of edits) {
    if (out.length >= maxEdits) break;
    if (nextId !== B.AIR && nextId !== B.WATER) continue;
    const ay = y + 1;
    if (ay >= HEIGHT) continue;
    const ak = `${x},${ay},${z}`;
    if (seen.has(ak)) continue;
    const above = world.getBlock(x, ay, z);
    if (isCutout(above) && above !== B.HOME_FLAG) {
      seen.add(ak);
      out.push([x, ay, z, B.AIR]);
    }
  }
  return out;
}
