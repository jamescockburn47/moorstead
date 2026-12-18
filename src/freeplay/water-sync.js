// Authoritative multi-wave water fill helper for Free Play (uses centralized src/waterFlow.js).
// Breaking a block underwater fills atomically in actions.break(); this controller handles
// gentle follow-up waves if a large breach (>64 cells) or a bomb/weapon blast hits water.
import { B } from '../defs.js';
import { planWaterFillFromWorld } from '../waterFlow.js';

const WAVE_INTERVAL = 0.32;
const MAX_WAVES = 14;
const MAX_CELLS_PER_WAVE = 64;

export class FreeplayWaterSync {
  constructor(game) {
    this.game = game;
    this.seeds = [];
    this.pendingEdits = [];
    this.wavesLeft = 0;
    this.timer = 0;
    this.epoch = 0;
    this.distMap = new Map();
    this.headMap = new Map();
  }

  cancel() {
    this.seeds.length = 0;
    this.pendingEdits.length = 0;
    this.wavesLeft = 0;
    this.timer = 0;
    this.distMap.clear();
    this.headMap.clear();
  }

  // Queue leftover cells (e.g. remaining unsupported canopy leaves on a tall felled tree).
  queueEdits(rows) {
    if (!rows?.length) return;
    this.epoch = this.game.connection?.epoch || 0;
    this.pendingEdits.push(...rows.slice(0, 192));
    this.timer = Math.min(this.timer || WAVE_INTERVAL, 0.24);
  }

  // Queue follow-up water-fill waves after a large underwater break or a crater touching water.
  queue(coords, waves = MAX_WAVES) {
    if (!coords?.length) return;
    this.epoch = this.game.connection?.epoch || 0;
    this.seeds = coords.slice(0, 256);
    this.wavesLeft = Math.min(MAX_WAVES, waves);
    this.timer = WAVE_INTERVAL;
    this.distMap.clear();
    this.headMap.clear();
  }

  // Scan a freshly blasted crater boundary for AIR cells touching loaded WATER.
  seedFromBlast(center, radius, depth) {
    const w = this.game.world;
    if (!w || !center) return;
    const [cx, cy, cz] = center;
    const r = Math.min(28, Math.max(2, Math.ceil(radius || 4)));
    const y0 = Math.max(1, Math.floor(cy - (depth || 4) - 1));
    const y1 = Math.min(62, Math.ceil(cy + 3));
    const hits = [];
    for (let x = cx - r; x <= cx + r && hits.length < 220; x++) {
      for (let z = cz - r; z <= cz + r && hits.length < 220; z++) {
        if ((x - cx) ** 2 + (z - cz) ** 2 > (r + 1) ** 2) continue;
        if (!w.isLoaded(x, z)) continue;
        for (let y = y1; y >= y0; y--) {
          if (w.getBlock(x, y, z) !== B.AIR) continue;
          if (w.getBlock(x, y + 1, z) === B.WATER || w.getBlock(x, y - 1, z) === B.WATER
            || w.getBlock(x + 1, y, z) === B.WATER || w.getBlock(x - 1, y, z) === B.WATER
            || w.getBlock(x, y, z + 1) === B.WATER || w.getBlock(x, y, z - 1) === B.WATER) {
            hits.push([x, y, z]);
            if (hits.length >= 220) break;
          }
        }
      }
    }
    if (hits.length) this.queue(hits, MAX_WAVES);
  }

  update(dt) {
    const g = this.game;
    if (this.pendingEdits.length) {
      if (g.paused || !g.ready || g.applying || g.transactions?.length || g.connection?.epoch !== this.epoch) {
        if (g.connection?.epoch !== this.epoch) this.cancel();
        return;
      }
      this.timer -= dt;
      if (this.timer > 0 || !g.connection?.connected || g.connection.stage || g.connection.pending) return;
      const batch = this.pendingEdits.splice(0, MAX_CELLS_PER_WAVE);
      if (!g.send('edit', { edits: batch })) { this.pendingEdits.unshift(...batch); this.timer = 0.35; return; }
      this.timer = WAVE_INTERVAL;
      return;
    }
    if (this.wavesLeft <= 0 || !this.seeds.length) return;
    if (g.paused || !g.ready || g.applying || g.transactions?.length || g.connection?.epoch !== this.epoch) {
      if (g.connection?.epoch !== this.epoch) this.cancel();
      return;
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    if (!g.connection?.connected || g.connection.stage || g.connection.pending) return;

    const edits = planWaterFillFromWorld(g.world, this.seeds, {
      maxCells: MAX_CELLS_PER_WAVE,
      distMap: this.distMap,
      headMap: this.headMap,
    });
    if (!edits.length) { this.cancel(); return; }
    if (!g.send('edit', { edits })) { this.timer = 0.4; return; }

    this.wavesLeft--;
    this.timer = WAVE_INTERVAL;
    this.seeds = edits.map(([x, y, z]) => [x, y, z]);
    if (this.wavesLeft <= 0) this.cancel();
  }
}
