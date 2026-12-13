// Centralized tree felling & unsupported canopy collapse logic.
// Shared across ALL Moorstead worlds (Victorian 1900, Viking 900 AD, Multiplayer, Free Play)
// so chopping a trunk never leaves floating logs or detached canopies in any mode.
import { B, HEIGHT } from './defs.js';

export function isLeafBlock(id) {
  return id === B.LEAVES || id === B.MONKEY_LEAVES || id === B.ORCHARD_LEAVES;
}

// Collect the 6-connected trunk & branch logs belonging to a felled tree starting at (hx, hy, hz).
// Bounded to a single tree footprint so adjacent woodland trunks are not pulled down.
export function collectFelledLogs(world, hx, hy, hz, maxLogs = 48) {
  const seen = new Set();
  const stack = [[hx, hy, hz]];
  const logs = [];
  let bx = hx, by = hy, bz = hz, maxY = hy;
  let hadOrchard = false;

  while (stack.length && logs.length < maxLogs) {
    const [x, y, z] = stack.pop();
    const k = `${x},${y},${z}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (Math.abs(x - hx) > 5 || Math.abs(z - hz) > 5 || Math.abs(y - hy) > 16) continue;
    if (y < 1 || y >= HEIGHT - 1) continue;
    if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) continue;
    if (world.getBlock(x, y, z) !== B.LOG) continue;

    logs.push([x, y, z]);
    if (y < by) { bx = x; by = y; bz = z; }
    if (y > maxY) maxY = y;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]]) {
      if (world.getBlock(x + dx, y + dy, z + dz) === B.ORCHARD_LEAVES) hadOrchard = true;
    }
    stack.push([x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]);
  }
  return { logs, stump: { x: bx, y: by, z: bz }, maxY, hadOrchard };
}

// Bounded 6-connected leaf-support BFS around (cx, cy, cz).
// Returns every leaf cell inside the inner footprint no longer reachable from a remaining B.LOG
// (within 3 steps for oak/orchard, 5 steps for wide monkey-puzzle whorls).
// Optional `removedKeys` (Set<"x,y,z">) lets callers preview canopy collapse BEFORE mutating world
// (used by Free Play's atomic edit planner).
export function collectUnsupportedLeaves(world, cx, cy, cz, {
  topPad = 14,
  removedKeys = null,
  maxLeaves = 160,
} = {}) {
  if (!world) return [];
  const r = 6, pad = 5;
  const yMin = Math.max(1, cy - 2);
  const yMax = Math.min(HEIGHT - 2, cy + Math.max(10, topPad));
  const sx0 = cx - r - pad, sx1 = cx + r + pad;
  const sz0 = cz - r - pad, sz1 = cz + r + pad;
  const sy0 = Math.max(1, yMin - 3), sy1 = Math.min(HEIGHT - 2, yMax + 3);

  const read = (x, y, z) => {
    if (removedKeys && removedKeys.has(`${x},${y},${z}`)) return B.AIR;
    if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) return B.AIR;
    return world.getBlock(x, y, z);
  };

  // 1. Seed from every surviving B.LOG in the expanded support box
  const dist = new Map();
  const q = [];
  for (let y = sy0; y <= sy1; y++) {
    for (let z = sz0; z <= sz1; z++) {
      for (let x = sx0; x <= sx1; x++) {
        if (read(x, y, z) === B.LOG) {
          dist.set(`${x},${y},${z}`, 0);
          q.push(x, y, z, 0);
        }
      }
    }
  }

  // 2. Propagate support through 6-connected leaves
  let head = 0;
  while (head < q.length) {
    const x = q[head++], y = q[head++], z = q[head++], d = q[head++];
    const nd = d + 1;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < sx0 || nx > sx1 || nz < sz0 || nz > sz1 || ny < sy0 || ny > sy1) continue;
      const nid = read(nx, ny, nz);
      if (!isLeafBlock(nid)) continue;
      const maxD = nid === B.MONKEY_LEAVES ? 5 : 3;
      if (nd > maxD) continue;
      const nk = `${nx},${ny},${nz}`;
      if ((dist.get(nk) ?? 99) <= nd) continue;
      dist.set(nk, nd);
      q.push(nx, ny, nz, nd);
    }
  }

  // 3. Collect unsupported leaves in the inner box (ordered with natural rustle delay)
  const out = [];
  for (let y = yMin; y <= yMax && out.length < maxLeaves; y++) {
    for (let z = cz - r; z <= cz + r && out.length < maxLeaves; z++) {
      for (let x = cx - r; x <= cx + r && out.length < maxLeaves; x++) {
        const id = read(x, y, z);
        if (!isLeafBlock(id)) continue;
        const k = `${x},${y},${z}`;
        if (dist.has(k)) continue;
        const hFrac = (y - yMin) / Math.max(1, yMax - yMin);
        const jitter = ((Math.abs((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) % 100) / 100) * 0.24;
        out.push({ x, y, z, id, delay: 0.05 + hFrac * 0.28 + jitter });
      }
    }
  }
  return out;
}
