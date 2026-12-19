// Active vertical Lift block (ID 228) helpers — works like a vertical conveyor/geyser, NOT a vehicle.
// Max 6 connected blocks per platform (2×3 footprint). Hold Space = UP, Shift = DOWN, release to hold steady.
export const LIFT_ID = 228;
export const MAX_LIFT_BLOCKS = 6;
export const LIFT_SPEED = 6.5;
export const LIFT_SHAFT_HEIGHT = 24;

export function countConnectedLift(world, startX, startY, startZ, extra = null) {
  const seen = new Set();
  const key = (x, y, z) => `${x},${y},${z}`;
  const isLift = (x, y, z) => (extra && x === extra[0] && y === extra[1] && z === extra[2]) || world.getBlock(x, y, z) === LIFT_ID;
  const q = [[startX, startY, startZ]];
  seen.add(key(startX, startY, startZ));
  let minX = startX, maxX = startX, minZ = startZ, maxZ = startZ;
  while (q.length && seen.size <= MAX_LIFT_BLOCKS + 1) {
    const [x, y, z] = q.shift();
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz, k = key(nx, y, nz);
      if (seen.has(k) || !isLift(nx, y, nz)) continue;
      seen.add(k); q.push([nx, y, nz]);
    }
  }
  const w = maxX - minX + 1, d = maxZ - minZ + 1;
  return { count: seen.size, ok: seen.size <= MAX_LIFT_BLOCKS && Math.min(w, d) <= 2 && Math.max(w, d) <= 3 };
}

export function findLiftBelow(world, x, y, z) {
  const bx = Math.floor(x), bz = Math.floor(z), startY = Math.floor(y + 0.05);
  for (let dy = 0; dy <= LIFT_SHAFT_HEIGHT; dy++) {
    const gy = startY - dy;
    if (gy < 1) break;
    const b = world.getBlock(bx, gy, bz);
    if (b === LIFT_ID) return gy;
    if (b !== 0 && dy > 0) break;
  }
  return null;
}

export function stepPlayerOnLift(player, world, keys, onParticle = null) {
  if (!player?.pos || !world || player.flying) return false;
  const liftY = findLiftBelow(world, player.pos.x, player.pos.y - 0.05, player.pos.z);
  if (liftY == null) return false;
  const up = !!keys?.Space;
  const down = !!(keys?.ShiftLeft || keys?.ShiftRight);
  if (up && !down) {
    player.vel.y = LIFT_SPEED;
    player.onGround = false;
    onParticle?.('up', liftY);
  } else if (down && !up) {
    if (player.pos.y > liftY + 1.04) {
      player.vel.y = -LIFT_SPEED;
      player.onGround = false;
      onParticle?.('down', liftY);
    } else {
      player.pos.y = liftY + 1;
      player.vel.y = 0;
      player.onGround = true;
    }
  } else {
    player.vel.y = 0;
    player.onGround = true;
  }
  return true;
}
