// Centralized naturalistic water-filling engine shared across ALL Moorstead worlds
// (Victorian 1900, Viking 900 AD, Multiplayer, and Free Play).
//
// Rules:
//  1. Gravity: water directly above (x, y+1, z) ALWAYS cascades downward into open air below.
//  2. Infinite body self-healing: any air cell touching >= 2 source water cells horizontally
//     (e.g. removing blocks/pillars/walls inside a sea, river, tarn, or pond) refills seamlessly
//     with dist = 0 so gaps of any size inside water bodies heal completely.
//  3. Bounded lateral flow: air touching 1 water neighbour horizontally (dug trench, canal,
//     breached dam, pit inlet) flows outward up to `maxLateral` blocks (default 6), stopping
//     naturally at walls/higher ground so an open hillside breach never floods an entire valley.
//  4. Dry & sloped-river safety: sealed underwater chambers and inland caves stay 100% dry
//     (water only propagates from real adjacent B.WATER); sloped river steps do NOT spill
//     floating horizontal sheets over lower downstream water.
import { B, HEIGHT, isSolid } from './defs.js';

export const WATER_FLOW_DEFAULTS = Object.freeze({
  maxLateral: 6,
  maxCellsPerWave: 24,
  maxCellsPerBurst: 320,
  stepInterval: 0.075,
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

// Pure predicate: should open cell (x, y, z) naturally fill with B.WATER right now?
// `overlay` (optional Map<"x,y,z", blockId>) lets callers plan edits atomically before commit.
export function shouldFillWithWater(world, x, y, z, distMap = null, opts = {}) {
  const maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
  const overlay = opts.overlay || null;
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
  for (let i = 0; i < 4; i++) {
    const nx = x + HORIZ_DIRS[i][0], nz = z + HORIZ_DIRS[i][1];
    const nb = read(nx, y, nz);
    if (nb === B.WATER) {
      horizWater++;
      const nd = getDist(nx, y, nz, distMap);
      if (nd === 0) horizSources++;
      if (nd < minWaterDist) minWaterDist = nd;
    } else if (isSolid(nb)) {
      horizSolid++;
    }
  }

  // Source promotion: a freshly flowed cell (dist > 0) that now touches >= 2 source water cells
  // promotes to dist = 0 so large multi-block gaps inside a sea/river/lake heal 100% smoothly.
  if (canPromote) {
    return horizSources >= 2 ? { fill: true, dist: 0, promote: true } : { fill: false };
  }

  // Rule 1: Gravity — water directly overhead cascades straight down into gaps/cavities/pits.
  const top = read(x, y + 1, z);
  if (top === B.WATER) {
    const topDist = getDist(x, y + 1, z, distMap);
    const dist = horizSources >= 2 ? 0 : Math.min(maxLateral, topDist === 0 ? 1 : topDist);
    return { fill: true, dist };
  }

  if (horizWater === 0) return { fill: false };

  // Rule 2: Self-healing body of water — 2+ horizontal source water neighbours always refill
  // with dist = 0, so breaking any block, wall, pier, or island in a sea/river/pond heals 100%.
  if (horizSources >= 2) {
    return { fill: true, dist: 0 };
  }

  // Sloped-river overhang guard: never spill a 1-sided horizontal sheet in mid-air directly
  // above lower open water (keeps natural downhill moor becks from turning into floating ledges),
  // UNLESS tucked inside a solid-walled niche (horizSolid >= 2).
  const below = read(x, y - 1, z);
  if (below === B.WATER && horizWater < 2 && horizSolid < 2) {
    return { fill: false };
  }

  // Rule 3: Bounded lateral flow into trenches, canals, dug pockets, and breached chambers.
  const nextDist = minWaterDist + 1;
  if (nextDist <= maxLateral) {
    return { fill: true, dist: nextDist };
  }
  return { fill: false };
}

// Push (x, y, z) and its 5 downstream/lateral candidates (below + 4 cardinals) into a queue.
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
  }
  return { list, seen };
}

// Synchronous pure BFS planner for atomic edit batches (used by Free Play break() & blasts,
// and testable directly in Node).
// `pendingEdits`: array of [x, y, z, blockId] about to be committed (e.g. [[x, y, z, B.AIR]]).
// Returns a merged deduplicated array of [x, y, z, blockId] where any fillable air cells
// (both the broken cells themselves AND adjacent connected gaps) are upgraded to B.WATER,
// capped at `maxEdits` total cells (default 64, matching Free Play's MAX_EDIT atomic limit).
export function planWaterFillAfterEdits(world, pendingEdits, opts = {}) {
  const maxEdits = opts.maxEdits ?? 64;
  const maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
  const distMap = opts.distMap || new Map();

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

    const check = shouldFillWithWater(world, x, y, z, distMap, { maxLateral, overlay });
    if (!check.fill) continue;

    overlay.set(k, B.WATER);
    distMap.set(k, check.dist);
    if (!check.promote) resultMap.set(k, [x, y, z, B.WATER]);

    // Queue downstream & lateral neighbours so water flows naturally into connected gaps/pits.
    const nexts = [
      [x, y - 1, z],
      [x + 1, y, z],
      [x - 1, y, z],
      [x, y, z + 1],
      [x, y, z - 1],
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

// Find fillable B.WATER cells adjacent to an already-committed region of B.AIR edits
// (e.g. after a Free Play bomb/weapon crater or multi-block carve). Returns up to `maxCells`
// [x, y, z, B.WATER] entries ordered wave-by-wave.
export function planWaterFillFromWorld(world, seedCoords, opts = {}) {
  const maxCells = opts.maxCells ?? 64;
  const maxLateral = opts.maxLateral ?? WATER_FLOW_DEFAULTS.maxLateral;
  const distMap = opts.distMap || new Map();
  const overlay = new Map();
  const filled = [];

  const { list: queue, seen } = collectCandidates(seedCoords);
  let head = 0;

  while (head < queue.length && filled.length < maxCells) {
    const [x, y, z] = queue[head++];
    const k = cellKey(x, y, z);
    const check = shouldFillWithWater(world, x, y, z, distMap, { maxLateral, overlay });
    if (!check.fill) continue;

    overlay.set(k, B.WATER);
    distMap.set(k, check.dist);
    if (!check.promote) filled.push([x, y, z, B.WATER]);

    const nexts = [
      [x, y - 1, z],
      [x + 1, y, z],
      [x - 1, y, z],
      [x, y, z + 1],
      [x, y, z - 1],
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
// Processes gentle ~75ms ripples so water visibly rushes into dug gaps, broken dams,
// and removed underwater blocks without frame-time spikes.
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
      this.distMap.delete(cellKey(x, y, z));
      return;
    }
    if (this.queue.length === 0) {
      this.burstFilled = 0;
      this.timer = Math.min(this.timer, this.stepInterval * 0.5);
    }
    if (newId === B.AIR) {
      this.distMap.delete(cellKey(x, y, z));
      this._enqueue(x, y, z, sync);
    }
    // Check cell below and horizontal neighbours that may now receive water.
    this._enqueue(x, y - 1, z, sync);
    this._enqueue(x + 1, y, z, sync);
    this._enqueue(x - 1, y, z, sync);
    this._enqueue(x, y, z + 1, sync);
    this._enqueue(x, y, z - 1, sync);
  }

  // Advance pending water waves. Returns count of cells filled this tick.
  step(dt, onFill = null) {
    if (!this.queue.length) return 0;
    this.timer -= dt;
    if (this.timer > 0) return 0;
    this.timer = this.stepInterval;

    // Drain only the CURRENT wave frontier so multi-block gaps fill smoothly ripple-by-ripple.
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
      });
      if (!check.fill) continue;

      const prev = this.world.getBlock(item.x, item.y, item.z);
      this.distMap.set(k, check.dist);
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
      );
    }

    if (this.burstFilled < this.maxCellsPerBurst) {
      for (const [nx, ny, nz, sync] of nextFrontier) this._enqueue(nx, ny, nz, sync);
    }

    if (!this.queue.length) {
      this.distMap.clear();
      this.burstFilled = 0;
    }
    return filled;
  }

  clear() {
    this.queue.length = 0;
    this.queued.clear();
    this.distMap.clear();
    this.burstFilled = 0;
    this.timer = 0;
  }
}
