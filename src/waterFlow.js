// Centralized naturalistic water-filling engine shared across ALL Moorstead worlds
// (Victorian 1900, Viking 900 AD, Multiplayer, and Free Play).
//
// Rules:
//  1. Gravity: water directly above (x, y+1, z) ALWAYS cascades downward into open air below.
//  2. Infinite body self-healing: any air cell touching >= 2 source water cells horizontally
//     (e.g. removing blocks/pillars/walls inside a sea, river, tarn, or pond) refills seamlessly
//     with dist = 0 so gaps of any size inside water bodies heal completely.
//  3. Hydrostatic culverts & communicating vessels: digging down from a river/sea/tarn,
//     horizontally under a bank/ground, and up into a contained pool pressurizes the tunnel
//     and fills the pool smoothly from the bottom up until level with the connected river surface
//     (stopping at solid walls, never floating into open sky or flooding sloped rivers).
//  4. Bounded lateral flow: uncontained surface breaches (e.g. an open hillside or flat plain)
//     flow outward up to `maxLateral` blocks (default 6) and stop naturally.
//  5. Dry & sloped-river safety: sealed underwater chambers and inland caves stay 100% dry;
//     sloped river steps do NOT spill floating horizontal sheets over lower downstream water.
import { B, HEIGHT, isSolid } from './defs.js';

export const WATER_FLOW_DEFAULTS = Object.freeze({
  maxLateral: 6,
  maxCellsPerWave: 28,
  maxCellsPerBurst: 1200,
  stepInterval: 0.075,
  maxBasinCells: 625,
  maxHeadSearch: 1200,
  maxHeadRange: 40,
});

const HORIZ_DIRS = Object.freeze([
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]);

function cellKey(x, y, z) {
  return `${x},${y},${z}`;
}

function getDist(x, y, z, distMap) {
  if (!distMap) return 0;
  const d = distMap.get(cellKey(x, y, z));
  return d === undefined ? 0 : d; // pre-existing world water is source water (dist = 0)
}

// Does (x, y, z) sit beneath a solid ceiling/bank/earth roof within `maxH` blocks?
function hasOverheadRoof(read, x, y, z, maxH = 6) {
  for (let dy = 1; dy <= maxH; dy++) {
    const ny = y + dy;
    if (ny >= HEIGHT - 1) return false;
    const b = read(x, ny, z);
    if (isSolid(b)) return true;
  }
  return false;
}

// Measure the contiguous top water surface elevation straight above (x, y, z).
function measureColumnSurfaceY(read, x, y, z) {
  let top = y;
  while (top + 1 < HEIGHT - 1 && read(x, top + 1, z) === B.WATER) top++;
  return top;
}

// 2D horizontal containment check at elevation `y`: returns true iff the connected open
// (non-solid, non-water) region containing (x, y, z) is enclosed within `maxBasinCells`
// by solid walls or existing water (a pool, shaft, tunnel, or chamber — never open sky/plain).
export function isBasinContainedAtLevel(world, x, y, z, read, maxBasinCells = WATER_FLOW_DEFAULTS.maxBasinCells) {
  const startB = read(x, y, z);
  if (isSolid(startB) || startB === B.WATER) return false;
  const visited = new Set([`${x},${z}`]);
  const qx = [x];
  const qz = [z];
  let head = 0;

  while (head < qx.length) {
    const cx = qx[head], cz = qz[head];
    head++;
    for (let i = 0; i < 4; i++) {
      const nx = cx + HORIZ_DIRS[i][0], nz = cz + HORIZ_DIRS[i][1];
      const k = `${nx},${nz}`;
      if (visited.has(k)) continue;
      if (typeof world.isLoaded === 'function' && !world.isLoaded(nx, nz)) return false;
      const nb = read(nx, y, nz);
      if (isSolid(nb) || nb === B.WATER) continue;
      visited.add(k);
      if (visited.size > maxBasinCells) return false;
      qx.push(nx);
      qz.push(nz);
    }
  }
  return true;
}

// Bounded 3D water-connectivity search from water cell (sx, sy, sz) for a hydrostatic head
// at elevation >= targetY reached through at least one roofed/confined underground conduit cell.
// Never crawls horizontally along an open-sky river surface, preventing sloped-river upstream creep.
export function findConfinedHead(world, sx, sy, sz, targetY, read, opts = {}) {
  if (read(sx, sy, sz) !== B.WATER) return null;
  const maxSearch = opts.maxHeadSearch ?? WATER_FLOW_DEFAULTS.maxHeadSearch;
  const maxRange = opts.maxHeadRange ?? WATER_FLOW_DEFAULTS.maxHeadRange;

  // Bit 1 = visited with roof=0, Bit 2 = visited with roof=1
  const visited = new Map();
  const startRoof = (opts.startConfined || hasOverheadRoof(read, sx, sy, sz)) ? 1 : 0;
  visited.set(cellKey(sx, sy, sz), startRoof ? 2 : 1);

  const qx = [sx], qy = [sy], qz = [sz], qr = [startRoof];
  let head = 0;
  let steps = 0;

  while (head < qx.length && steps < maxSearch) {
    const cx = qx[head], cy = qy[head], cz = qz[head], roof = qr[head];
    head++;
    steps++;

    const above = read(cx, cy + 1, cz);
    const localRoof = roof || (hasOverheadRoof(read, cx, cy, cz) ? 1 : 0);
    const openSky = above !== B.WATER && !hasOverheadRoof(read, cx, cy, cz);

    if (localRoof) {
      // Submerged column: measure straight up to its water surface immediately!
      if (above === B.WATER) {
        const surfY = measureColumnSurfaceY(read, cx, cy, cz);
        if (surfY >= targetY) return surfY;
      } else if (openSky && cy >= targetY) {
        return cy;
      }
    }

    // Prioritize climbing UP first so shafts to the river resolve in minimal steps.
    const nexts = [
      [cx, cy + 1, cz],
      [cx + 1, cy, cz],
      [cx - 1, cy, cz],
      [cx, cy, cz + 1],
      [cx, cy, cz - 1],
      [cx, cy - 1, cz],
    ];
    for (let i = 0; i < nexts.length; i++) {
      const [nx, ny, nz] = nexts[i];
      if (ny < 1 || ny >= HEIGHT - 1) continue;
      if (Math.abs(nx - sx) + Math.abs(nz - sz) > maxRange) continue;
      if (typeof world.isLoaded === 'function' && !world.isLoaded(nx, nz)) continue;
      if (read(nx, ny, nz) !== B.WATER) continue;

      // Once through a roofed conduit, never crawl sideways across open-sky river water;
      // only step laterally into submerged/roofed water (handles staircase shafts without upstream creep).
      if (localRoof && openSky && ny === cy) {
        const nAbove = read(nx, ny + 1, nz);
        if (nAbove !== B.WATER && !hasOverheadRoof(read, nx, ny, nz)) continue;
      }

      const nr = localRoof || (hasOverheadRoof(read, nx, ny, nz) ? 1 : 0);
      const nk = cellKey(nx, ny, nz);
      const mask = visited.get(nk) || 0;
      const bit = nr ? 2 : 1;
      if (mask & bit) continue;
      visited.set(nk, mask | bit);
      qx.push(nx); qy.push(ny); qz.push(nz); qr.push(nr);
    }
  }
  return null;
}

// Pure predicate: should open cell (x, y, z) naturally fill with B.WATER right now?
// `overlay` (optional Map<"x,y,z", blockId>) lets callers plan edits atomically before commit.
export function shouldFillWithWater(world, x, y, z, distMap = null, opts = {}) {
  const maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
  const maxBasinCells = opts.maxBasinCells ?? WATER_FLOW_DEFAULTS.maxBasinCells;
  const maxHeadSearch = opts.maxHeadSearch ?? WATER_FLOW_DEFAULTS.maxHeadSearch;
  const maxHeadRange = opts.maxHeadRange ?? WATER_FLOW_DEFAULTS.maxHeadRange;
  const overlay = opts.overlay || null;
  const headMap = opts.headMap || null;
  if (y < 1 || y >= HEIGHT - 1) return { fill: false };
  if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) return { fill: false };
  if (typeof world.isProtected === 'function' && world.isProtected(x, z)) return { fill: false };

  const read = (bx, by, bz) => {
    if (overlay) {
      const ov = overlay.get(cellKey(bx, by, bz));
      if (ov !== undefined) return ov;
    }
    return world.getBlock(bx, by, bz);
  };

  const cur = read(x, y, z);
  const existingDist = (cur === B.WATER && distMap) ? distMap.get(cellKey(x, y, z)) : undefined;
  const canPromote = cur === B.WATER && existingDist > 0;
  if (cur !== B.AIR && !canPromote) return { fill: false };

  let horizWater = 0;
  let horizSources = 0;
  let minWaterDist = Infinity;
  let horizSolid = 0;
  let bestHorizHead = null;       // { headY, confined } from headMap or source column
  let bestConfinedHeadY = -1;
  let firstHorizWater = null;

  for (let i = 0; i < 4; i++) {
    const nx = x + HORIZ_DIRS[i][0], nz = z + HORIZ_DIRS[i][1];
    const nb = read(nx, y, nz);
    if (nb === B.WATER) {
      horizWater++;
      if (!firstHorizWater) firstHorizWater = [nx, y, nz];
      const nd = getDist(nx, y, nz, distMap);
      if (nd === 0) horizSources++;
      if (nd < minWaterDist) minWaterDist = nd;
      const nh = headMap?.get(cellKey(nx, y, nz));
      if (nh) {
        if (!bestHorizHead || nh.headY > bestHorizHead.headY || (nh.confined && !bestHorizHead.confined)) {
          bestHorizHead = nh;
        }
        if (nh.confined && nh.headY > bestConfinedHeadY) bestConfinedHeadY = nh.headY;
      } else {
        const surfY = measureColumnSurfaceY(read, nx, y, nz);
        const nOpen = surfY > y || !hasOverheadRoof(read, nx, y, nz);
        if (nOpen && (!bestHorizHead || surfY > bestHorizHead.headY)) {
          bestHorizHead = { headY: surfY, confined: false };
        }
      }
    } else if (isSolid(nb)) {
      horizSolid++;
    }
  }

  // Source promotion: a freshly flowed cell (dist > 0) that now touches >= 2 source water cells
  // promotes to dist = 0 so large multi-block gaps inside a sea/river/lake heal 100% smoothly.
  if (canPromote) {
    return horizSources >= 2 ? { fill: true, dist: 0, promote: true } : { fill: false };
  }

  const roofed = hasOverheadRoof(read, x, y, z);

  // Rule 1: Gravity — water directly overhead cascades straight down into gaps/cavities/pits.
  const top = read(x, y + 1, z);
  if (top === B.WATER) {
    const topDist = getDist(x, y + 1, z, distMap);
    const dist = horizSources >= 2 ? 0 : Math.min(maxLateral, topDist === 0 ? 1 : topDist);
    const topHead = headMap?.get(cellKey(x, y + 1, z));
    const headY = topHead ? topHead.headY : measureColumnSurfaceY(read, x, y + 1, z);
    const confined = !!(topHead?.confined || roofed);
    return { fill: true, dist, headY, confined };
  }

  // Rule 2: Self-healing body of water — 2+ horizontal source water neighbours always refill
  // with dist = 0, so breaking any block, wall, pier, or island in a sea/river/pond heals 100%.
  if (horizSources >= 2) {
    const headY = bestHorizHead ? bestHorizHead.headY : y;
    const confined = !!(bestHorizHead?.confined || roofed);
    return { fill: true, dist: 0, headY, confined };
  }

  const below = read(x, y - 1, z);
  let basinChecked = false;
  let basinContained = false;
  const checkBasin = () => {
    if (!basinChecked) {
      basinChecked = true;
      basinContained = isBasinContainedAtLevel(world, x, y, z, read, maxBasinCells);
    }
    return basinContained;
  };

  // Rule 3A: Hydrostatic upward rise (communicating vessels / culvert / siphon).
  // Water pressing upward from directly below fills an enclosed shaft or pool up to the
  // connected river's surface elevation — never rising into open sky or sloped rivers.
  if (below === B.WATER && checkBasin()) {
    const belowHead = headMap?.get(cellKey(x, y - 1, z));
    let headY = (belowHead?.confined && belowHead.headY >= y) ? belowHead.headY : null;
    if (headY == null) {
      headY = findConfinedHead(world, x, y - 1, z, y, read, {
        startConfined: roofed, maxHeadSearch, maxHeadRange,
      });
      if (headY != null && headMap) headMap.set(cellKey(x, y - 1, z), { headY, confined: true });
    }
    if (headY != null && headY >= y) {
      return { fill: true, dist: 1, headY, confined: true };
    }
  }

  if (horizWater === 0) return { fill: false };

  // Rule 3B: Pressurized horizontal culvert / tunnel / contained pool & canal spread.
  // Underground roofed tunnels (with solid floor, never mid-air under a bridge over a river)
  // and enclosed pools/canals flow freely past `maxLateral` without getting cut off at 6 blocks.
  const roofedTunnel = roofed && below !== B.WATER;
  if (roofedTunnel || checkBasin()) {
    let headY = bestConfinedHeadY >= y ? bestConfinedHeadY : null;
    let confined = headY != null;
    if (headY == null && bestHorizHead && bestHorizHead.headY >= y) {
      headY = bestHorizHead.headY;
      confined = !!(bestHorizHead.confined || roofed);
    }
    if (headY == null && firstHorizWater) {
      headY = findConfinedHead(world, firstHorizWater[0], firstHorizWater[1], firstHorizWater[2], y, read, {
        startConfined: roofed, maxHeadSearch, maxHeadRange,
      });
      if (headY != null) {
        confined = true;
        if (headMap) headMap.set(cellKey(...firstHorizWater), { headY, confined: true });
      }
    }
    if (headY != null && headY >= y) {
      return { fill: true, dist: 1, headY, confined };
    }
  }

  // Sloped-river overhang guard: never spill a 1-sided horizontal sheet in mid-air directly
  // above lower open water (keeps natural downhill moor becks from turning into floating ledges),
  // UNLESS tucked inside a solid-walled niche (horizSolid >= 2).
  if (below === B.WATER && horizWater < 2 && horizSolid < 2) {
    return { fill: false };
  }

  // Rule 4: Bounded lateral flow into open trenches, canals, dug pockets, and breached levees.
  const nextDist = minWaterDist + 1;
  if (nextDist <= maxLateral) {
    const headY = bestHorizHead ? bestHorizHead.headY : y;
    const confined = !!(bestHorizHead?.confined || roofed);
    return { fill: true, dist: nextDist, headY, confined };
  }
  return { fill: false };
}

// Push (x, y, z) and its 6 neighbours (down, up, 4 cardinals) into a queue.
function collectCandidates(seeds) {
  const seen = new Set();
  const list = [];
  const push = (x, y, z) => {
    if (y < 1 || y >= HEIGHT - 1) return;
    const k = cellKey(x, y, z);
    if (seen.has(k)) return;
    seen.add(k);
    list.push([x, y, z]);
  };
  for (const [x, y, z] of seeds) {
    push(x, y, z);
    push(x, y - 1, z);
    push(x + 1, y, z);
    push(x - 1, y, z);
    push(x, y, z + 1);
    push(x, y, z - 1);
    push(x, y + 1, z);
  }
  return { list, seen };
}

// Synchronous pure BFS planner for atomic edit batches (used by Free Play break() & blasts,
// and testable directly in Node).
export function planWaterFillAfterEdits(world, pendingEdits, opts = {}) {
  const maxEdits = opts.maxEdits ?? 64;
  const maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
  const distMap = opts.distMap || new Map();
  const headMap = opts.headMap || new Map();

  const overlay = new Map();
  const resultMap = new Map();
  const seeds = [];

  for (const [x, y, z, id] of pendingEdits) {
    const k = cellKey(x, y, z);
    overlay.set(k, id);
    resultMap.set(k, [x, y, z, id]);
    if (id === B.AIR || id === B.WATER) seeds.push([x, y, z]);
  }
  if (!seeds.length) return pendingEdits.slice(0, maxEdits);

  const { list: queue, seen } = collectCandidates(seeds);
  let head = 0;

  while (head < queue.length) {
    const [x, y, z] = queue[head++];
    const k = cellKey(x, y, z);
    const alreadyInResult = resultMap.has(k);
    if (!alreadyInResult && resultMap.size >= maxEdits) break;

    const check = shouldFillWithWater(world, x, y, z, distMap, { maxLateral, overlay, headMap });
    if (!check.fill) continue;

    overlay.set(k, B.WATER);
    distMap.set(k, check.dist);
    if (check.headY != null) headMap.set(k, { headY: check.headY, confined: !!check.confined });
    if (!check.promote) resultMap.set(k, [x, y, z, B.WATER]);

    const nexts = [
      [x, y - 1, z],
      [x + 1, y, z],
      [x - 1, y, z],
      [x, y, z + 1],
      [x, y, z - 1],
      [x, y + 1, z],
    ];
    for (const [nx, ny, nz] of nexts) {
      if (ny < 1 || ny >= HEIGHT - 1) continue;
      const nk = cellKey(nx, ny, nz);
      if (!seen.has(nk) || (check.dist === 0 && (distMap.get(nk) || 0) > 0)) {
        seen.add(nk);
        queue.push([nx, ny, nz]);
      }
    }
  }

  return [...resultMap.values()];
}

// Find fillable B.WATER cells adjacent to an already-committed region of B.AIR/B.WATER edits
// (e.g. after a Free Play bomb/weapon crater or multi-wave pool fill).
export function planWaterFillFromWorld(world, seedCoords, opts = {}) {
  const maxCells = opts.maxCells ?? 64;
  const maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
  const distMap = opts.distMap || new Map();
  const headMap = opts.headMap || new Map();
  const overlay = new Map();
  const filled = [];

  const { list: queue, seen } = collectCandidates(seedCoords);
  let head = 0;

  while (head < queue.length && filled.length < maxCells) {
    const [x, y, z] = queue[head++];
    const k = cellKey(x, y, z);
    const check = shouldFillWithWater(world, x, y, z, distMap, { maxLateral, overlay, headMap });
    if (!check.fill) continue;

    overlay.set(k, B.WATER);
    distMap.set(k, check.dist);
    if (check.headY != null) headMap.set(k, { headY: check.headY, confined: !!check.confined });
    if (!check.promote) filled.push([x, y, z, B.WATER]);

    const nexts = [
      [x, y - 1, z],
      [x + 1, y, z],
      [x - 1, y, z],
      [x, y, z + 1],
      [x, y, z - 1],
      [x, y + 1, z],
    ];
    for (const [nx, ny, nz] of nexts) {
      if (ny < 1 || ny >= HEIGHT - 1) continue;
      const nk = cellKey(nx, ny, nz);
      if (!seen.has(nk) || (check.dist === 0 && (distMap.get(nk) || 0) > 0)) {
        seen.add(nk);
        queue.push([nx, ny, nz]);
      }
    }
  }
  return filled;
}

// Animated wave-by-wave water fill controller owned by World (Main Worlds & Multiplayer).
// Processes gentle ~75ms ripples so water visibly rushes through tunnels and rises up into pools
// without frame-time spikes.
export class WaterFlowController {
  constructor(world, opts = {}) {
    this.world = world;
    this.maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
    this.maxCellsPerWave = opts.maxCellsPerWave ?? WATER_FLOW_DEFAULTS.maxCellsPerWave;
    this.maxCellsPerBurst = opts.maxCellsPerBurst ?? WATER_FLOW_DEFAULTS.maxCellsPerBurst;
    this.stepInterval = opts.stepInterval ?? WATER_FLOW_DEFAULTS.stepInterval;
    this.queue = [];        // [{ x, y, z, sync }]
    this.queued = new Set();
    this.distMap = new Map();
    this.headMap = new Map();
    this.timer = 0;
    this.burstFilled = 0;
  }

  _enqueue(x, y, z, sync) {
    if (y < 1 || y >= HEIGHT - 1) return;
    const k = cellKey(x, y, z);
    if (this.queued.has(k)) return;
    this.queued.add(k);
    this.queue.push({ x, y, z, sync });
  }

  // Called automatically whenever a block changes to B.AIR or B.WATER.
  notifyChange(x, y, z, oldId, newId, sync = true) {
    if (newId !== B.AIR && newId !== B.WATER) {
      const k = cellKey(x, y, z);
      this.distMap.delete(k);
      this.headMap.delete(k);
      return;
    }
    if (this.queue.length === 0) {
      this.burstFilled = 0;
      this.timer = Math.min(this.timer, this.stepInterval * 0.5);
    }
    if (newId === B.AIR) {
      const k = cellKey(x, y, z);
      this.distMap.delete(k);
      this.headMap.delete(k);
      this._enqueue(x, y, z, sync);
    }
    // Check cells below, horizontally, and above that may now receive water.
    this._enqueue(x, y - 1, z, sync);
    this._enqueue(x + 1, y, z, sync);
    this._enqueue(x - 1, y, z, sync);
    this._enqueue(x, y, z + 1, sync);
    this._enqueue(x, y, z - 1, sync);
    this._enqueue(x, y + 1, z, sync);
  }

  // Advance pending water waves. Returns count of cells filled this tick.
  step(dt, onFill = null) {
    if (!this.queue.length) return 0;
    this.timer -= dt;
    if (this.timer > 0) return 0;
    this.timer = this.stepInterval;

    const waveLen = Math.min(this.queue.length, this.maxCellsPerWave);
    let filled = 0;
    const nextFrontier = [];

    for (let i = 0; i < waveLen; i++) {
      const item = this.queue.shift();
      const k = cellKey(item.x, item.y, item.z);
      this.queued.delete(k);

      if (this.burstFilled >= this.maxCellsPerBurst) continue;
      const check = shouldFillWithWater(this.world, item.x, item.y, item.z, this.distMap, {
        maxLateral: this.maxLateral,
        headMap: this.headMap,
      });
      if (!check.fill) continue;

      const prev = this.world.getBlock(item.x, item.y, item.z);
      this.distMap.set(k, check.dist);
      if (check.headY != null) this.headMap.set(k, { headY: check.headY, confined: !!check.confined });
      if (!check.promote) {
        this.world.setBlock(item.x, item.y, item.z, B.WATER, { waterFlow: false });
        filled++;
        this.burstFilled++;
        if (onFill) onFill(item.x, item.y, item.z, prev, item.sync);
      }

      nextFrontier.push(
        [item.x, item.y - 1, item.z, item.sync],
        [item.x + 1, item.y, item.z, item.sync],
        [item.x - 1, item.y, item.z, item.sync],
        [item.x, item.y, item.z + 1, item.sync],
        [item.x, item.y, item.z - 1, item.sync],
        [item.x, item.y + 1, item.z, item.sync],
      );
    }

    if (this.burstFilled < this.maxCellsPerBurst) {
      for (const [nx, ny, nz, sync] of nextFrontier) this._enqueue(nx, ny, nz, sync);
    }

    if (!this.queue.length) {
      this.distMap.clear();
      this.headMap.clear();
      this.burstFilled = 0;
    }
    return filled;
  }

  clear() {
    this.queue.length = 0;
    this.queued.clear();
    this.distMap.clear();
    this.headMap.clear();
    this.burstFilled = 0;
    this.timer = 0;
  }
}
