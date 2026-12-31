// Chunk storage, streaming, and block access.
import { B, BLOCKS, CHUNK, HEIGHT, isLiquid, isSolid } from './defs.js';
import { categoryOf, isExpired, LIFESPAN } from './editledger.js';
import { FORAGE_LIFESPAN } from './forage.js';
import { snowmanMelted } from './festive.js';
import { Gen } from './worldgen.js';
import { buildChunkMeshes, disposeChunkMeshes } from './mesher.js';
import { LandRegions } from './landRegions.js';
import { tileColor } from './textures.js';
import { WaterFlowController } from './waterFlow.js';

const IDX = (x, y, z) => x + z * CHUNK + y * CHUNK * CHUNK;
const key = (cx, cz) => cx + ',' + cz;

export class World {
  constructor(scene, seed, savedChunks) {
    this.scene = scene;
    this.gen = new Gen(seed);
    this.chunks = new Map();
    this.savedChunks = savedChunks || new Map(); // "cx,cz" -> Uint8Array
    this.onBlockSet = null;      // optional callback(x, y, z, id) — wired by main.js to invalidate surface caches
    this.onWaterFill = null;     // optional callback(x, y, z, prevId, sync) — wired by main.js for net sync + ledger
    this.waterFlow = new WaterFlowController(this);
    this.editLedger = new Map(); // "x,y,z" -> { cat, day, by, was } — harvest edits awaiting regrowth
    this.forageLedger = new Map(); // "x,y,z" -> pickedDay — picked forage cells awaiting regrowth
    this.snowmanLedger = new Map(); // "x,y,z" -> { cfg, day } — player-built snowmen; melt in the spring thaw
    this.treeRegrowth = new Map(); // "x,y,z" (stump) -> felledDay — a sapling sprouts here in time
    this.saplings = new Map(); // "x,y,z" -> sproutedDay — a young tree growing toward full
    this.fruitStumps = new Set(); // "x,y,z" keys whose sapling should regrow as a fruit tree
    this.deeds = [
      { id: 'quarry_moorstead', kind: 'quarry', by: 'parish', cx: 40, cz: 60, radius: 10, paidUntilDay: Infinity, lapsedDay: null },
      { id: 'quarry_goathland', kind: 'quarry', by: 'parish', cx: 280, cz: -80, radius: 10, paidUntilDay: Infinity, lapsedDay: null },
      { id: 'quarry_pickering', kind: 'quarry', by: 'parish', cx: 480, cz: 820, radius: 12, paidUntilDay: Infinity, lapsedDay: null }
    ]; // { id, kind, by, cx, cz, radius, depth, paidUntilDay, lapsedDay } — land claims + mine licences
    this.lanterns = new Set(); // "x,y,z"
    // Meshed Chebyshev radius (chunks). Generation allus runs one ring further (update()
    // loops to renderDist + 1) because border meshing needs REAL neighbour data — getBlock
    // on ungenerated ground answers STONE (below), which would cull seam faces wrongly.
    // 6 → 7 (2026-07-03, deliberate): pushes t' guaranteed meshed edge 96 → 112 blocks so
    // t' horizon fog can sit further out (James: "t' fog's too close"). sky.js
    // STREAM_RADIUS mirrors this — keep t' pair in step.
    this.renderDist = 7;
    this.genQueue = [];
    this.remeshQueue = new Set(); // "cx,cz" — chunks owed a rebuild after an edit burst; update() drains a couple per frame
    this.frame = 0; // ticks in update(); lets setBlock remesh a chunk at most once a frame
    this.land = new LandRegions(scene); // draws settled chunks together
    this.meshedCount = 0; // monotonic counter bumped on every mesh build so overlays track terrain arrival
    this._lastCx = NaN;
    this._lastCz = NaN;
    this._lastChunk = null;
    this._mrCache = { pcx: NaN, pcz: NaN, mc: -1, rd: -1, val: 0 };
  }

  chunkAt(cx, cz) {
    if (cx === this._lastCx && cz === this._lastCz) return this._lastChunk;
    const c = this.chunks.get(key(cx, cz));
    if (c) { this._lastCx = cx; this._lastCz = cz; this._lastChunk = c; }
    return c;
  }

  ensureChunk(cx, cz) {
    const k = key(cx, cz);
    let c = this.chunks.get(k);
    if (c) return c;
    const saved = this.savedChunks.get(k);
    const data = saved ? new Uint8Array(saved) : this.gen.generateChunk(cx, cz);
    // A SAVED chunk skips generateChunk, so any worldgen change to an inn (the
    // shell, the parlour, the door approach) can never reach an existing solo
    // world — an old save freezes a stale/half-built tavern, walling its door
    // (James, live 2026-07-04). Re-stamp any inn overlapping a loaded chunk so
    // the authored inn always reflects current worldgen. LOSSLESS: the whole
    // inn region is edit-protected (isProtected refuses every setBlock there),
    // so no player build can live inside it — stampInns only ever overwrites
    // its own authored cells, never a player's. Fresh chunks already ran
    // stampInns inside generateChunk, so this is the saved-path only.
    if (saved) this.gen.stampInns(data, cx, cz);
    // shared-moor edits arriving afore their chunk exists land here on gen
    if (this.netEdits) {
      for (const [ek, id] of this.netEdits) {
        const [x, y, z] = ek.split(',').map(Number);
        if (Math.floor(x / CHUNK) === cx && Math.floor(z / CHUNK) === cz) {
          data[(x - cx * CHUNK) + (z - cz * CHUNK) * CHUNK + y * CHUNK * CHUNK] = id;
        }
      }
    }
    c = {
      cx, cz, data,
      modified: !!saved,
      dirty: true,
      meshes: null,
      colors: null, // minimap surface colours
      colorsDirty: true,
    };
    this.chunks.set(k, c);
    // register owt that burns (lanterns, torches an' pit safety-lamps — all
    // ward an' light, an' all get a flame in fireLayer)
    for (let i = 0; i < data.length; i++) {
      if (data[i] === B.LANTERN || data[i] === B.TORCH || data[i] === B.SAFETY_LAMP) {
        const y = Math.floor(i / (CHUNK * CHUNK));
        const r = i % (CHUNK * CHUNK);
        this.lanterns.add(`${cx * CHUNK + (r % CHUNK)},${y},${cz * CHUNK + Math.floor(r / CHUNK)}`);
        this.lightsDirty = true;
      }
    }
    // neighbours that were already meshed may now show stale border faces
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.chunkAt(cx + dx, cz + dz);
      if (n) n.dirty = true;
    }
    return c;
  }

  getBlock(x, y, z) {
    if (y < 0 || y >= HEIGHT) return B.AIR;
    const ix = Math.floor(x), iz = Math.floor(z);
    const cx = ix >> 4, cz = iz >> 4;
    const c = (cx === this._lastCx && cz === this._lastCz) ? this._lastChunk : this.chunkAt(cx, cz);
    if (!c) return B.STONE; // ungenerated: treat as solid so nowt falls through t' world
    return c.data[(ix & 15) + ((iz & 15) << 4) + ((y | 0) << 8)];
  }

  isLoaded(x, z) {
    return !!this.chunkAt(Math.floor(x) >> 4, Math.floor(z) >> 4);
  }

  // True only once the chunk's 3D voxel geometry is actually in the scene (prevents overlays/mobs floating over unmeshed space)
  isMeshed(x, z) {
    const c = this.chunkAt(Math.floor(x) >> 4, Math.floor(z) >> 4);
    return !!(c && c.meshes && c.meshes.length);
  }

  // Guaranteed continuous meshed radius (blocks) around (px, pz)
  meshedRadius(px, pz) {
    const pcx = Math.floor(px) >> 4, pcz = Math.floor(pz) >> 4;
    const R = this.renderDist, cache = this._mrCache;
    if (cache.pcx === pcx && cache.pcz === pcz && cache.mc === this.meshedCount && cache.rd === R) {
      return cache.val;
    }
    let complete = 0;
    for (let r = 1; r <= R; r++) {
      let okRing = true;
      for (let dx = -r; dx <= r && okRing; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const c = this.chunks.get(key(pcx + dx, pcz + dz));
          if (!c || !c.meshes || !c.meshes.length) { okRing = false; break; }
        }
      }
      if (!okRing) break;
      complete = r;
    }
    const val = (complete + 0.5) * CHUNK;
    cache.pcx = pcx; cache.pcz = pcz; cache.mc = this.meshedCount; cache.rd = R; cache.val = val;
    return val;
  }

  // True if (x,z) sits inside any inn's protected box (tavern spec,
  // "Indestructible, both shells") — checked for EVERY setBlock call, place or
  // break, regardless of y, so the exterior walls/roof and the whole underground
  // parlour+shell are covered by one rule. Worldgen's own carve is unaffected:
  // stampInns writes chunk data directly during generation, never through here.
  isProtected(x, z) {
    for (const p of this.gen.inns.values()) {
      const pb = p.protectedBox;
      if (x < pb.x0 || x > pb.x1 || z < pb.z0 || z > pb.z1) continue; // cheap bounding-box pre-reject
      for (const r of p.protectedRects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
    }
    return false;
  }

  setBlock(x, y, z, id, opts = null) {
    if (y < 0 || y >= HEIGHT) return;
    if (this.isProtected(x, z)) return;
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    const c = this.chunks.get(key(cx, cz));
    if (!c) return;
    const lx = x - cx * CHUNK, lz = z - cz * CHUNK;
    const old = c.data[IDX(lx, y, lz)];
    if (old === id) return;
    c.data[IDX(lx, y, lz)] = id;
    c.modified = true;
    c.dirty = true;
    c.colorsDirty = true;
    if (old === B.LANTERN || old === B.TORCH || old === B.SAFETY_LAMP) { this.lanterns.delete(`${x},${y},${z}`); this.lightsDirty = true; }
    if (id === B.LANTERN || id === B.TORCH || id === B.SAFETY_LAMP) { this.lanterns.add(`${x},${y},${z}`); this.lightsDirty = true; }
    // [6] baked lamp light spreads up to 7 blocks: placing/breaking an emitter near a seam
    // queues the neighbouring chunk so light pools never clip on chunk boundaries.
    const lightChanged = old === B.LANTERN || old === B.TORCH || old === B.SAFETY_LAMP || old === B.RANGE
      || id === B.LANTERN || id === B.TORCH || id === B.SAFETY_LAMP || id === B.RANGE;
    // plant on top falls off when its block is dug out
    const above = this.getBlock(x, y + 1, z);
    if (id === B.AIR && BLOCKS[above] && BLOCKS[above].kind === 'cutout') {
      this.setBlock(x, y + 1, z, B.AIR, opts);
    }
    if (this.waterFlow && opts?.waterFlow !== false) {
      this.waterFlow.notifyChange(x, y, z, old, id, opts?.sync !== false);
    }
    const edge = lightChanged ? 7 : 1;
    if (lx < edge) this.queueRemesh(cx - 1, cz);
    if (lx >= CHUNK - edge) this.queueRemesh(cx + 1, cz);
    if (lz < edge) this.queueRemesh(cx, cz - 1);
    if (lz >= CHUNK - edge) this.queueRemesh(cx, cz + 1);
    // t' chunk under t' pick rebuilds NOW — instant feedback on t' block you've
    // just broken or placed. Neighbours wait their turn in remeshQueue above.
    // But only once a frame: a burst (felling a tree, a day-tick regrow sweep)
    // gets one instant rebuild, and t' rest joins t' queue like everyone else.
    if (c.meshes) {
      if (c.remeshFrame !== this.frame) { c.remeshFrame = this.frame; this.remesh(c); }
      else this.remeshQueue.add(key(cx, cz));
    }
    if (this.onBlockSet) this.onBlockSet(x, y, z, id);
  }

  // Advance centralized naturalistic water-fill waves (src/waterFlow.js).
  stepWater(dt) {
    if (!this.waterFlow) return 0;
    return this.waterFlow.step(dt, this.onWaterFill);
  }

  markDirty(cx, cz) {
    const c = this.chunks.get(key(cx, cz));
    if (c) c.dirty = true;
  }

  // A border edit owes t' neighbour a rebuild an' all — but not this instant.
  // It goes on a dedup'd queue (a Set, so a burst of edits along a seam can't
  // stack t' same chunk twice) and update() works through it at a small budget.
  queueRemesh(cx, cz) {
    const c = this.chunks.get(key(cx, cz));
    if (!c) return;
    c.dirty = true;
    this.remeshQueue.add(key(cx, cz));
  }

  // Record a block change so it can revert or decay later. Tracks all edits.
  recordEdit(x, y, z, was, newId, day, by) {
    const k = `${x},${y},${z}`;
    const existing = this.editLedger.get(k);
    const base = existing ? existing.was : was; // the original seed block
    
    if (newId === base) {
      // Returned to base state: remove edit from ledger
      this.editLedger.delete(k);
    } else {
      // Modified state: update/set the edit
      const cat = categoryOf(base, newId);
      this.editLedger.set(k, { cat, day, by, was: base });
    }
  }

  // Revert expired edits: backfill holes, regrow plants/ores, and crumble unclaimed/lapsed builds.
  expireEdits(nowDay, decayScale = 1, free = false) {
    let n = 0;
    const heightFunc = (x, z) => this.gen.height(x, z);
    for (const [k, e] of this.editLedger) {
      const [x, y, z] = k.split(',').map(Number);
      if (!isExpired(e, nowDay, this.deeds, decayScale, x, y, z, heightFunc, free)) continue;
      if (!this.isLoaded(x, z)) continue;          // grows back next time its chunk is loaded
      
      const cur = this.getBlock(x, y, z);
      if (cur === B.HOME_FLAG) continue;           // a planted Base Flag never crumbles away
      if (e.cat === 'harvest' || e.cat === 'dig') {
        if (cur !== B.AIR) { this.editLedger.delete(k); continue; } // summat's built there now
      }
      
      this.setBlock(x, y, z, e.was);               // revert to base block
      this.editLedger.delete(k);
      if (this.netEdits) this.netEdits.delete(k);
      n++;
    }
    return n;
  }

  // Record a forage pick so t' cell reads as spent; expires (regrows) after FORAGE_LIFESPAN days.
  recordForage(x, y, z, day) { this.forageLedger.set(`${x},${y},${z}`, day); }
  isForaged(x, y, z) { return this.forageLedger.has(`${x},${y},${z}`); }
  expireForage(nowDay) {
    for (const [k, day] of this.forageLedger)
      if (nowDay - day >= FORAGE_LIFESPAN) this.forageLedger.delete(k);
  }

  // Player-built snowmen: persist across saves; melt when the season leaves the festive window.
  recordSnowman(x, y, z, cfg, day) { this.snowmanLedger.set(`${x},${y},${z}`, { cfg, day }); }
  getSnowman(x, y, z) { return this.snowmanLedger.get(`${x},${y},${z}`) || null; }
  removeSnowman(x, y, z) { this.snowmanLedger.delete(`${x},${y},${z}`); }
  meltSnowmen(season) { if (snowmanMelted(season)) this.snowmanLedger.clear(); }

  // Gradual tree regrowth: a felled stump sprouts a sapling after the tree lifespan, and a sapling
  // matures into a full tree after more days — so clear-felling leaves saplings (let woods recover).
  growTrees(nowDay) {
    for (const [k, felledDay] of this.treeRegrowth) {
      if (nowDay - felledDay < LIFESPAN.tree) continue;
      const [x, y, z] = k.split(',').map(Number);
      if (!this.isLoaded(x, z)) continue;
      if (this.getBlock(x, y, z) !== B.AIR || !isSolid(this.getBlock(x, y - 1, z))) { this.treeRegrowth.delete(k); this.fruitStumps.delete(k); continue; }
      const fruit = this.fruitStumps.has(k);
      this.setBlock(x, y, z, B.LOG); this.setBlock(x, y + 1, z, fruit ? B.ORCHARD_LEAVES : B.LEAVES); // a wee sapling
      this.saplings.set(k, nowDay);
      this.treeRegrowth.delete(k);
    }
    for (const [k, sproutedDay] of this.saplings) {
      const [x, y, z] = k.split(',').map(Number);
      if (!this.isLoaded(x, z)) continue;
      if (this.getBlock(x, y, z) !== B.LOG) { this.saplings.delete(k); this.fruitStumps.delete(k); continue; } // chopped — forget it
      if (nowDay - sproutedDay < LIFESPAN.sapling) continue;
      const fruit = this.fruitStumps.has(k);
      this.placeTree(x, y, z, 5, fruit);
      this.fruitStumps.delete(k);
      this.saplings.delete(k);
    }
  }

  // Stamp a full 6-connected tree (trunk + branch forks + rounded canopy) at a stump.
  // Pass fruit=true to grow orchard canopy (B.ORCHARD_LEAVES) instead of oak (B.LEAVES).
  placeTree(x, y, z, th = 5, fruit = false) {
    const canopy = fruit ? B.ORCHARD_LEAVES : B.LEAVES;
    const putLeaf = (cx, cy, cz) => { if (this.getBlock(cx, cy, cz) === B.AIR) this.setBlock(cx, cy, cz, canopy); };
    for (let i = 0; i < th; i++) this.setBlock(x, y + i, z, B.LOG);
    // Two interior branch forks
    if (th >= 4) {
      if (this.getBlock(x + 1, y + th - 2, z) === B.AIR) this.setBlock(x + 1, y + th - 2, z, B.LOG);
      if (this.getBlock(x - 1, y + th - 1, z) === B.AIR) this.setBlock(x - 1, y + th - 1, z, B.LOG);
    }
    const topY = y + th;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0 && dy < 0) continue;
        putLeaf(x + dx, topY + dy, z + dz);
      }
      for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) putLeaf(x + dx, topY + dy, z + dz);
    }
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) putLeaf(x + dx, topY + 1, z + dz);
    putLeaf(x, topY + 2, z);
  }

  // Stream chunks around t' player. Budgeted per frame (optional budgetMs caps frame spikes in live play).
  update(px, pz, opts = null) {
    this.frame++; // new frame — edited chunks may earn a fresh instant remesh
    this.land.tick();
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    const R = this.renderDist;
    const budgetMs = (opts && opts.budgetMs) || 0;
    const t0 = budgetMs > 0 ? performance.now() : 0;

    // generate missing, nearest first
    let genBudget = (opts && opts.genBudget != null) ? opts.genBudget : 3;
    outer:
    for (let r = 0; r <= R + 1 && genBudget > 0; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (!this.chunks.has(key(pcx + dx, pcz + dz))) {
            this.ensureChunk(pcx + dx, pcz + dz);
            genBudget--;
            if (genBudget <= 0 || (budgetMs > 0 && performance.now() - t0 >= budgetMs)) break outer;
          }
        }
      }
    }

    // mesh dirty chunks that have all 4 neighbours, nearest first
    let meshBudget = (opts && opts.meshBudget != null) ? opts.meshBudget : 3;
    const dirty = [];
    for (const c of this.chunks.values()) {
      if (!c.dirty) continue;
      const d = Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz));
      if (d > R) continue;
      if (!this.chunkAt(c.cx + 1, c.cz) || !this.chunkAt(c.cx - 1, c.cz) ||
          !this.chunkAt(c.cx, c.cz + 1) || !this.chunkAt(c.cx, c.cz - 1)) continue;
      dirty.push([d, c]);
    }
    dirty.sort((a, b) => a[0] - b[0]);
    for (const [, c] of dirty) {
      if (meshBudget-- <= 0) break;
      this.remesh(c);
      if (budgetMs > 0 && performance.now() - t0 >= budgetMs) break;
    }

    // drain t' neighbour-remesh queue, nearest first — border edits from
    // setBlock land here so mining a seam can't rebuild half t' parish in
    // one frame. Owt unloaded (or already rebuilt) just falls off t' queue.
    let queueBudget = 2;
    if (this.remeshQueue.size > 0 && !(budgetMs > 0 && performance.now() - t0 >= budgetMs)) {
      const queued = [];
      for (const k of this.remeshQueue) {
        const c = this.chunks.get(k);
        if (!c || !c.dirty) { this.remeshQueue.delete(k); continue; }
        if (!this.chunkAt(c.cx + 1, c.cz) || !this.chunkAt(c.cx - 1, c.cz) ||
            !this.chunkAt(c.cx, c.cz + 1) || !this.chunkAt(c.cx, c.cz - 1)) {
          this.remeshQueue.delete(k); continue; // streaming pass takes over once its neighbours gen
        }
        queued.push([Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)), k, c]);
      }
      queued.sort((a, b) => a[0] - b[0]);
      for (const [, k, c] of queued) {
        if (queueBudget-- <= 0) break;
        this.remeshQueue.delete(k);
        this.remesh(c);
        if (budgetMs > 0 && performance.now() - t0 >= budgetMs) break;
      }
    }

    // unload distant chunks
    for (const [k, c] of this.chunks) {
      const d = Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz));
      if (d > R + 3) {
        if (c.modified) this.savedChunks.set(k, c.data);
        this.dropMeshes(c);
        this.chunks.delete(k);
        if (this._lastChunk === c) { this._lastCx = NaN; this._lastCz = NaN; this._lastChunk = null; }
      }
    }
  }

  // Take a chunk's meshes away, whether they are drawn alone or as part of a region.
  dropMeshes(c) {
    if (!c.meshes) return;
    this.land.removed(c);
    disposeChunkMeshes(this.scene, c.meshes);
  }

  remesh(c) {
    this.dropMeshes(c);
    c.meshes = buildChunkMeshes(this, c);
    this.meshedCount++;
    for (const m of c.meshes) {
      this.scene.add(m);
      m.updateMatrixWorld(true); // land never moves, so work its place out once, not every frame
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
    }
    this.land.added(c);
    c.dirty = false;
  }

  // Is every chunk within `r` of t' position meshed yet?
  readyAround(px, pz, r = 2) {
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      const c = this.chunkAt(pcx + dx, pcz + dz);
      if (!c || (c.dirty && !c.meshes)) return false;
    }
    return true;
  }

  // Surface colours for t' minimap (lazily refreshed per chunk).
  surfaceColors(cx, cz) {
    const c = this.chunkAt(cx, cz);
    if (!c) return null;
    if (!c.colorsDirty && c.colors) return c.colors;
    const cols = c.colors || new Uint8ClampedArray(CHUNK * CHUNK * 3);
    for (let lz = 0; lz < CHUNK; lz++) for (let lx = 0; lx < CHUNK; lx++) {
      let col = [20, 20, 30];
      for (let y = HEIGHT - 1; y >= 0; y--) {
        const id = c.data[IDX(lx, y, lz)];
        if (id === B.AIR) continue;
        const def = BLOCKS[id];
        const base = tileColor(def.tex.t);
        const f = 0.6 + (y / HEIGHT) * 0.7; // height shading
        col = [base[0] * f, base[1] * f, base[2] * f];
        if (isLiquid(id)) col = [base[0] * 0.9, base[1] * 0.9, base[2] * 0.9];
        break;
      }
      const o = (lz * CHUNK + lx) * 3;
      cols[o] = col[0]; cols[o + 1] = col[1]; cols[o + 2] = col[2];
    }
    c.colors = cols;
    c.colorsDirty = false;
    return cols;
  }

  collectModified() {
    const out = new Map(this.savedChunks);
    for (const [k, c] of this.chunks) {
      if (c.modified) out.set(k, c.data);
    }
    return out;
  }

  solidAt(x, y, z) { return isSolid(this.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))); }

  // Parsed [x,y,z] of every burning light, cached and only rebuilt when lanterns change.
  // Shared by nearLight() and the per-frame lantern-light placement so neither re-parses the
  // "x,y,z" key Set every call.
  lightsArr() {
    if (this.lightsDirty || !this._lightsArr) {
      this._lightsArr = [...this.lanterns].map(k => k.split(',').map(Number));
      this.lightsDirty = false;
    }
    return this._lightsArr;
  }

  // Is there a burning light (lantern/torch) within r of this spot?
  // Dark things won't come near flame.
  nearLight(x, z, r) {
    const r2 = r * r;
    for (const [lx, , lz] of this.lightsArr()) {
      const dx = lx - x, dz = lz - z;
      if (dx * dx + dz * dz < r2) return true;
    }
    return false;
  }
}
