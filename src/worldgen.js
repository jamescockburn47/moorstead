// Terrain generation for t' North York Moors.
import { B, BLOCKS, CHUNK, HEIGHT, WATER_LEVEL } from './defs.js';
import { fbm2, fbm3, noise3, hash2i, hash3i, mulberry32, strSeed } from './noise.js';
import { Geography, ROSEBERRY, WAINSTONES, KILNS, CASTLE } from './geography.js';
import { MoorsGeography } from './moorsgeo.js';
import { stationOrient } from './railpath.js';
import { innPlan, relCell } from './innplan.js';
import { isVikingSeed, eraForSeed, ERA_VIKING } from './era.js';

// The real-Moors world id — the seed string main.js uses for the solo world + the shared room
export const MOORS_SEED = strSeed('t-moors-1900');
export function isMoorsSeed(seed) { return (seed | 0) === (MOORS_SEED | 0) || isVikingSeed(seed); }

const IDX = (x, y, z) => x + z * CHUNK + y * CHUNK * CHUNK;

export class Gen {
  constructor(seed) {
    this.seed = seed | 0;
    this.era = eraForSeed(seed);
    this.geo = isMoorsSeed(seed) ? new MoorsGeography(seed) : new Geography(seed);

    // One inn per configured village (innplan.js INN_NAMES), built once at
    // construction time — deterministic, so every client with the same seed
    // produces byte-identical inns (INVARIANTS.md rule 6).
    this.inns = new Map();
    for (const v of this.geo.villages || []) {
      const plan = innPlan(this.geo, v.name, this.seed);
      if (plan) this.inns.set(v.name, plan);
    }
  }

  height(x, z) { return this.geo.height(x, z); }
  bogginess(x, z) { return this.geo.bogginess(x, z); }

  // blanket bog pool on t' tops — kept sparse (t' real moors are drier than tha'd
  // think), so t' threshold's high: only t' boggiest hollows hold open water.
  isBogPool(x, z) {
    const h = this.geo.height(x, z);
    return h >= 33 && this.geo.bogginess(x, z) > 0.74 && !this.geo.inVillage(x, z, 4);
  }

  // distinct woods an' copses, wi' open moor between — not a scattered forest
  woodiness(x, z) {
    return fbm2(x * 0.01 + 77.7, z * 0.01 + 31.3, 3, this.seed ^ 0x300d);
  }

  // A guaranteed copse just outside every village, plus an oak on t' green, so a
  // newcomer is never stuck for wood — t' first rung o' t' whole ladder. Built
  // once, deterministic frae t' seed, keyed by "x,z" -> trunk height.
  homeTrees() {
    if (this._homeTrees) return this._homeTrees;
    const m = new Map();
    const geo = this.geo;
    const plantable = (x, z, hiH = 40) => {
      const h = geo.height(x, z);
      return h > WATER_LEVEL && h < hiH && geo.bogginess(x, z) < 0.42 && geo.coastT(x, z) <= 0;
    };
    for (const v of geo.villages) {
      const rng = mulberry32((this.seed ^ Math.imul(v.x | 0, 73856093) ^ Math.imul(v.z | 0, 19349663)) | 0);
      // one tall oak on an open green/closes column near t' middle — wood at hand frae t' off
      for (let k = 0; k < 16; k++) {
        const a = rng() * Math.PI * 2, d = 6 + rng() * 10;
        const tx = Math.round(v.x + Math.cos(a) * d), tz = Math.round(v.z + Math.sin(a) * d);
        const col = geo.villageColumn(tx, tz);
        if (col && (col.kind === 'green' || col.kind === 'closes') && plantable(tx, tz)) { m.set(tx + ',' + tz, 5); break; }
      }
      // a copse o' six-or-so oaks just past t' village edge: scan rays outward an'
      // tek t' NEAREST plantable spot, so even a coastal town like Whitby gets a
      // wood inland rather than out to sea
      let cx = 0, cz = 0, found = false, bestD = Infinity;
      for (let ray = 0; ray < 48; ray++) {
        const a = ray / 48 * Math.PI * 2;
        for (let d = v.radius + 4; d <= v.radius + 30; d += 3) {
          const tx = Math.round(v.x + Math.cos(a) * d), tz = Math.round(v.z + Math.sin(a) * d);
          if (plantable(tx, tz, 40) && !geo.inVillage(tx, tz, 0) && !geo.villageColumn(tx, tz)) {
            if (d < bestD) { bestD = d; cx = tx; cz = tz; found = true; }
            break; // nearest along this ray
          }
        }
      }
      if (found) {
        for (let k = 0; k < 8; k++) {
          const a = rng() * Math.PI * 2, d = rng() * 5;
          const tx = Math.round(cx + Math.cos(a) * d), tz = Math.round(cz + Math.sin(a) * d);
          if (plantable(tx, tz, 40) && !geo.inVillage(tx, tz, 0) && !geo.villageColumn(tx, tz)) m.set(tx + ',' + tz, 4 + ((rng() * 2) | 0));
        }
      }
    }
    this._homeTrees = m;
    return m;
  }

  treeAt(x, z) {
    const home = this.homeTrees().get(x + ',' + z);
    if (home) return home;
    const h = this.geo.height(x, z);
    if (h <= WATER_LEVEL || h > 42) return 0;
    if (this.geo.coastT(x, z) > 0) return 0;
    if (this.geo.bogginess(x, z) > 0.42 && h > 33) return 0;
    if (this.geo.inVillage(x, z, 4)) {
      // one fine owd oak on t' green
      const v = this.geo.village;
      return (x === v.x + 4 && z === v.z + 4) ? 4 : 0;
    }
    const wood = this.woodiness(x, z);
    const dale = this.geo.daleness(x, z);
    let p = 0.0002; // bare moor: nigh on nowt
    if (this.era === ERA_VIKING) {
      // c. 900 AD: wilder ancient oak & birch woodland clothing the dales
      if (wood > 0.30 && h < 37) p = 0.11;
      else if (wood > 0.18 && dale > 0.25 && h < 35) p = 0.022;
    } else {
      if (wood > 0.4 && h < 36) p = 0.06;             // proper woodland
      else if (wood > 0.25 && dale > 0.35 && h < 34) p = 0.008; // wood edges in t' dales
    }
    if (hash2i(x, z, this.seed ^ 0x7ee) > p) return 0;
    return 3 + ((hash2i(x, z, this.seed ^ 0x7ef) * 2) | 0);
  }

  // fruit trees — apple, pear an' plum orchards in t' ring just outside villages.
  // Returns true if this column should carry a fruit tree.
  fruitTreeAt(x, z) {
    const h = this.geo.height(x, z);
    if (h <= WATER_LEVEL || h > 38) return false;
    if (this.geo.coastT(x, z) > 0) return false;
    if (this.geo.inVillage(x, z, 2)) return false;        // not in t' village itself
    if (!this.geo.inVillage(x, z, 16)) return false;       // only t' ring just outside it
    const clump = fbm2(x * 0.06, z * 0.06, 1, (this.seed ^ 0x0ac2) >>> 0);
    if (clump < 0.3) return false;                         // one or two orchard patches, not a full ring
    return hash2i(x, z, this.seed ^ 0x0ac1) < 0.10;        // fruit trees within t' patch
  }

  // gritstone breaks up t' empty stretches — most a lone stone, some a middlin'
  // cluster, t' odd proud tor up on t' tops. Returns 0 | 1 (stone) | 2 (cluster) | 3 (tor).
  boulderAt(x, z) {
    const h = this.geo.height(x, z);
    if (h < 30 || this.geo.coastT(x, z) > 0 || this.geo.inVillage(x, z, 8)) return 0;
    if (this.geo.bogginess(x, z) > 0.45 || this.geo.villageColumn(x, z)) return 0;
    const r = hash2i(x, z, this.seed ^ 0xb01d);
    if (r < 0.00035 && h >= 36) return 3; // a gritstone tor, Wainstones in miniature
    if (r < 0.0016) return 2;             // a middlin' cluster
    if (r < 0.004) return 1;              // a lone weathered stone
    return 0;
  }

  // monkey puzzles — a Victorian fancy, planted about t' edges o' settlements
  // (gardens, station yards), wi' t' rare lone specimen gone wild on t' moor.
  // Returns 0 or t' trunk height.
  monkeyPuzzleAt(x, z) {
    if (this.era === ERA_VIKING) return 0; // exotic Victorian ornamental — absent in 900 AD
    const h = this.geo.height(x, z);
    if (h <= WATER_LEVEL || h > 40) return 0;
    if (this.geo.coastT(x, z) > 0 || this.geo.bogginess(x, z) > 0.4) return 0;
    if (this.geo.villageColumn(x, z)) return 0; // never on a building, path or green
    const fringe = this.geo.inVillage(x, z, 14) && !this.geo.inVillage(x, z, 0);
    const r = hash2i(x, z, this.seed ^ 0x70e5);
    if (fringe) { if (r > 0.012) return 0; }
    else { if (r > 0.00012) return 0; } // ultra-rare wild specimen
    return 9 + ((hash2i(x, z, this.seed ^ 0x70e6) * 5) | 0); // tall: 9-13
  }

  // drystone field walls: t' dale pastures are squared off; t' open moor in't
  wallAt(x, z) {
    // c. 900 AD Danelaw: North York Moors enclosure drystone walls date to the 18th-19th c.
    // Enclosure Acts — keep open dales & moors unenclosed in Viking mode (only timber farm folds remain).
    if (this.era === ERA_VIKING) return false;
    const h = this.geo.height(x, z);
    if (h <= WATER_LEVEL || h > 34) return false;
    if (this.geo.bogginess(x, z) > 0.4 || this.geo.coastT(x, z) > 0) return false;
    if (this.geo.inVillage(x, z, 8)) return false;
    if (this.geo.nearRiver && this.geo.nearRiver(x, z, 1)) return false; // walls stop at the beck, not over it
    if (Math.abs(x - 60) < 4 && z > -420 && z < 60) return false; // keep off Wade's Causey
    // real Moors: wobble the grid lines + thin the runs so the walls aren't a dead-straight
    // square grid (the stylised world keeps its tidy grid — wob/gap stay at the old values)
    const real = !!this.geo.realWorld;
    const wobX = real ? Math.round(fbm2(z * 0.07 + 2.1, 1.3, 2, this.seed ^ 0xa13) * 3) : 0;
    const wobZ = real ? Math.round(fbm2(x * 0.07 + 5.4, 7.7, 2, this.seed ^ 0xa14) * 3) : 0;
    const stepX = this.era === ERA_VIKING ? 76 : 48;
    const stepZ = this.era === ERA_VIKING ? 68 : 40;
    const gx = (((x - wobX) % stepX) + stepX) % stepX, gz = (((z - wobZ) % stepZ) + stepZ) % stepZ;
    if (gx !== 0 && gz !== 0) return false;
    const gap = this.era === ERA_VIKING ? 0.52 : (real ? 0.2 : 0.12);
    if (hash2i(x, z, this.seed ^ 0xa11) < gap) return false;
    const onX = gx === 0;
    const h2 = this.geo.height(x + (onX ? 0 : 1), z + (onX ? 1 : 0));
    if (Math.abs(h - h2) > 2) return false;
    return true;
  }

  caveAt(x, y, z, h) {
    if (y < 4 || y >= h - 3) return false;
    if (h < WATER_LEVEL + 1) return false;
    const n = fbm3(x * 0.055, y * 0.085, z * 0.055, 3, this.seed ^ 0xcafe);
    return n > 0.58;
  }

  // Seed cave drifts (old workings): free deep mining on faces bordering natural
  // cave air. Solid rock below grade still needs a quarry or licensed mine.
  inNaturalCaveVolume(x, y, z) {
    const h = this.height(x, z);
    if (y >= h - 1 || y < 4) return false;
    if (this.caveAt(x, y, z, h)) return true;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nh = this.height(x + dx, z + dz);
      if (this.caveAt(x + dx, y + dy, z + dz, nh)) return true;
    }
    return false;
  }

  // Scattered worldgen quarries (stampQuarry): log-framed pits on t' open moor.
  wildQuarryChunk(cx, cz) {
    const geo = this.geo;
    if (geo.realWorld) return null;   // no stylised scattered moor-pits in the real-OS world
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const midH = geo.height(x0 + 8, z0 + 8);
    if (midH <= WATER_LEVEL + 1 || geo.bogginess(x0 + 8, z0 + 8) > 0.4) return null;
    if (geo.inVillage(x0 + 8, z0 + 8, 24)) return null;
    if (geo.coastT(x0 + 8, z0 + 8) > 0) return null;
    const r = hash2i(cx, cz, this.seed ^ 0x57c);
    if (r < 0.008) return null;
    if (r < 0.016 && midH >= 33) return null;
    if (r >= 0.026) return null;
    const fx = 5, fz = 5, size = 6;
    const top = geo.height(x0 + fx + 3, z0 + fz + 3);
    if (top <= WATER_LEVEL + 2) return null;
    return { top, qx0: x0 + fx, qz0: z0 + fz, size, cx: x0 + fx + 3, cz: z0 + fz + 3 };
  }

  wildQuarryAt(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    const q = this.wildQuarryChunk(cx, cz);
    if (!q) return null;
    if (x < q.qx0 || x >= q.qx0 + q.size || z < q.qz0 || z >= q.qz0 + q.size) return null;
    return q;
  }

  /** All scattered moor pits in t' playable bounds (cached per seed). */
  listWildQuarries(minX = -750, maxX = 600, minZ = -920, maxZ = 720) {
    if (!this._wildQuarrySites) {
      const sites = [];
      for (let cx = Math.floor(minX / CHUNK); cx <= Math.floor(maxX / CHUNK); cx++) {
        for (let cz = Math.floor(minZ / CHUNK); cz <= Math.floor(maxZ / CHUNK); cz++) {
          const q = this.wildQuarryChunk(cx, cz);
          if (q) sites.push({ kind: 'wild', name: 'Old moor pit', cx: q.cx, cz: q.cz, radius: 4, free: true });
        }
      }
      this._wildQuarrySites = sites;
    }
    return this._wildQuarrySites;
  }

  inWildQuarryVolume(x, y, z) {
    if (!this.wildQuarryAt(x, z)) return false;
    const grade = this.height(x, z);
    if (y >= grade - 1 || y < 3) return false;
    return true;
  }

  inOldWorkingsVolume(x, y, z) {
    return this.inNaturalCaveVolume(x, y, z) || this.inWildQuarryVolume(x, y, z);
  }

  oreAt(x, y, z) {
    // Ore comes in VEINS, not lone specks: one low-frequency 3D field, thresholded
    // by depth, so finding one lump means there's more about — tha can follow a
    // seam. Caves cut through t' seams, so they show in t' cave walls an' all.
    // A rich vein has a jet-or-iron core wi' coal round t' edges; t' deeper an'
    // richer t' field, t' better t' ore. Rosedale's grand for ironstone an' jet.
    const v = noise3(x * 0.17, y * 0.17, z * 0.17, this.seed ^ 0x04e); // one noise call; most blocks cheap-out below
    if (v <= 0.50) return B.STONE;
    
    const geo = this.geo;
    const cx = geo.coastX(z);
    
    // Cleveland ironstone / Jet thinning near old workings (Rosedale kilns)
    const nearKilns = Math.hypot(x - KILNS.x, z - KILNS.z) < 70;
    
    // STYLISED world only — none of these belong in the c.1900 real Moors:
    //  • Boulby potash/polyhalite mine is 1960s+ (≈70 yr too early)
    //  • deep rock salt: by 1900 Cleveland salt was Teesside brine-pumping, off this map
    //  • the NYM alum industry collapsed ≈1871, so by 1900 it's gone (player said: strict, no ruins)
    if (!geo.realWorld) {
      const isNECoast = z > 0 && x > cx - 180;
      if (isNECoast && y < 12 && v > 0.85) return B.POLYHALITE;
      if (isNECoast && y < 16 && v > 0.65) return B.ROCK_SALT;
      const isCoastCliff = x > cx - 100 && x < cx - 10;
      if (isCoastCliff && y >= 15 && y < 45 && v > 0.65) return B.ALUM_SHALE;
    }

    // jet: in the real-Moors world it's the Whitby jet rock — won at the Whitby cliffs/moors, rare elsewhere
    const jetThresh = geo.realWorld
      ? ((geo.jetAt && geo.jetAt(x, z)) ? 0.62 : 0.97)
      : (nearKilns ? 0.94 : 0.86);
    if (y < 20 && v > jetThresh) return B.JET_ORE;    // jet
    // ironstone: in the real-Moors world it's the Rosedale field — rich seams there, rare elsewhere
    const ironThresh = geo.realWorld
      ? ((geo.ironstoneAt && geo.ironstoneAt(x, z)) ? 0.5 : 0.92)
      : (nearKilns ? 0.82 : 0.68);
    if (y < 34 && v > ironThresh) return B.IRON_ORE;                  // ironstone
    // coal: the NYM moor seams were thin, poor an' nigh worked-out by 1900 (Durham coal came by rail) — scarce
    const coalThresh = geo.realWorld ? 0.9 : (nearKilns ? 0.78 : 0.61);
    if (y < 48 && v > coalThresh) return B.COAL_ORE;                  // coal
    
    return B.STONE;
  }

  generateChunk(cx, cz) {
    const data = new Uint8Array(CHUNK * CHUNK * HEIGHT);
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const geo = this.geo;
    const railCols = []; // columns in t' loading gauge — re-cleared after t' stamps

    for (let lz = 0; lz < CHUNK; lz++) {
      for (let lx = 0; lx < CHUNK; lx++) {
        const x = x0 + lx, z = z0 + lz;
        const h = geo.height(x, z);
        const inn = this.innAt(x, z);
        const bog = geo.bogginess(x, z);
        const coast = geo.coastT(x, z);
        const onCliff = coast > 0.03 && coast < 0.85 && h > WATER_LEVEL;
        const blanketBog = h >= 33 && bog > 0.45;
        const pool = this.isBogPool(x, z);
        const rocky = h >= 45 || onCliff;
        const vcol = geo.villageColumn(x, z);
        const onRoad = geo.onRoad(x, z) && h > WATER_LEVEL && !blanketBog;

        // beach: the moors coast lays a flat sand strip at the foot of the cliffs (h≈WL+1,
        // hard by the sea); the stylised world keeps its DEM-coast rule.
        const beach = geo.realWorld
          ? (h <= WATER_LEVEL + 1 && geo.coastDistCoarse(x, z) <= 14)
          : (coast > 0.3 && h >= 22 && h <= 27);
        for (let y = 0; y <= h; y++) {
          let id;
          if (y === 0) id = B.BEDROCK;
          else if (y < h - 3) {
            id = (inn ? false : this.caveAt(x, y, z, h)) ? B.AIR : this.oreAt(x, y, z);
          } else if (y < h) {
            id = beach ? B.SAND : blanketBog ? B.PEAT : (rocky ? B.STONE : B.DIRT);
          } else { // surface
            if (beach) id = B.SAND;
            else if (h < WATER_LEVEL) id = B.GRAVEL;
            else if (pool) id = B.PEAT;
            else if (blanketBog) id = B.PEAT;
            else if (rocky) id = B.STONE;
            else if (vcol && (vcol.kind === 'path')) id = B.GRAVEL;
            else if (onRoad) id = hash2i(x, z, this.seed ^ 0x60af) < 0.7 ? B.COBBLE : B.GRAVEL;
            else id = B.GRASS;
          }
          data[IDX(lx, y, lz)] = id;
        }

        // t' sea, tarns and becks
        if (h < WATER_LEVEL) {
          for (let y = h + 1; y <= WATER_LEVEL; y++) data[IDX(lx, y, lz)] = B.WATER;
        }
        // moor rivers (client carve): cut the beck bed into the un-carved ground and run
        // water down it (h is the un-carved ground). Don't flood the track gauge — the rail
        // crosses on its embankment for now (proper bridges/culverts are a later slice).
        let inRiver = false, riverRC = null;
        if (geo.realWorld && geo.riverColumn && !vcol) {
          const rc = geo.riverColumn(x, z);
          if (rc) {
            inRiver = true; riverRC = rc;
            for (let y = rc.bed + 1; y <= h + 2 && y < HEIGHT; y++) data[IDX(lx, y, lz)] = B.AIR; // clear the channel
            if (rc.bed > 0) data[IDX(lx, rc.bed, lz)] = B.GRAVEL;                                  // gravel bed
            for (let y = rc.bed + 1; y <= rc.wl && y < HEIGHT; y++) data[IDX(lx, y, lz)] = B.WATER; // water runs through (the rail crosses on a culvert)
          }
        }
        // blanket bog pools: two deep, dark and hungry — STYLISED world only.
        // The real Moors' tops are walkable peat-marsh, so no open liquid there.
        if (pool && !geo.realWorld) {
          data[IDX(lx, h, lz)] = B.BOG;
          if (h - 1 > 0) data[IDX(lx, h - 1, lz)] = B.BOG;
          if (h - 2 > 0) data[IDX(lx, h - 2, lz)] = B.PEAT;
        }

        // t' railway profile (deck height an' distance frae t' line) — wanted
        // both for t' permanent way below an' for t' lineside planting
        const ri = geo.railInfo(x, z);

        // surface vegetation
        if (!vcol && (!pool || geo.realWorld) && !onRoad && !inRiver && h >= WATER_LEVEL && h <= HEIGHT - 3) {
          const surf = data[IDX(lx, h, lz)];
          const r = hash2i(x, z, this.seed ^ 0xf10);
          const heath = geo.heatheriness(x, z);
          const onVerge = ri && ri.d >= 4 && ri.d < 7;   // widened band, beyond the four-foot
          if (onVerge && (surf === B.GRASS || surf === B.DIRT) && data[IDX(lx, h + 1, lz)] === B.AIR) {
            // lineside verge: dense varied band — brambles, ferns, foxgloves,
            // holly an' bracken; t' four-foot stays clean beyond ri.d < 4
            const v = hash2i(x, z, this.seed ^ 0x5a1e);
            let plant = 0;
            if (v < 0.22) plant = B.BRAMBLE;            // brambles
            else if (v < 0.46) plant = B.FERN;          // thick ferns
            else if (v < 0.62) plant = B.FOXGLOVE;      // foxglove spikes
            else if (v < 0.74) plant = B.HOLLY;         // evergreen winter anchor
            else if (v < 0.84) plant = B.BRACKEN;       // bracken
            else if (v < 0.90) plant = B.BLACKTHORN;    // sloes in autumn
            else if (v < 0.96) plant = B.HAZEL;         // hazelnuts in autumn
            if (plant) data[IDX(lx, h + 1, lz)] = plant;   // ~4% left bare
          } else if (surf === B.GRASS) {
            // patches o' colour on an open moor: heather drifts (purple),
            // gorse banks (yellow), woods — wi' bare ground between
            const gorse = this.geo.heatheriness(x + 1731, z - 942); // an independent patch field
            const wood = this.woodiness(x, z);
            if (h >= 33) {
              if (heath > 0.28) { // a heather drift
                if (r < 0.5) data[IDX(lx, h + 1, lz)] = B.HEATHER;
                else if (r < 0.56) data[IDX(lx, h + 1, lz)] = B.BILBERRY_BUSH;
                else if (r < 0.574) data[IDX(lx, h + 1, lz)] = B.FOXGLOVE; // t' odd spire in t' heather
              } else if (gorse > 0.34) { // a gorse bank
                if (r < 0.4) data[IDX(lx, h + 1, lz)] = B.GORSE;
                else if (r < 0.43) data[IDX(lx, h + 1, lz)] = B.FERN;
              } else {
                // open moor: a touch more life than t' bare stretches afore
                if (r < 0.07) data[IDX(lx, h + 1, lz)] = B.TUSSOCK;
                else if (r < 0.085) data[IDX(lx, h + 1, lz)] = B.HEATHER;
                else if (r < 0.095) data[IDX(lx, h + 1, lz)] = B.GORSE;
                else if (r < 0.10) data[IDX(lx, h + 1, lz)] = B.FOXGLOVE;
              }
            } else {
              // dale pasture an' fringe: gorse on t' banks, ferns an' bracken near
              // t' woods, dog rose an' elder in t' hedgerow
              if (gorse > 0.4 && r < 0.3) data[IDX(lx, h + 1, lz)] = B.GORSE;
              else if (wood > 0.3 && r < 0.16) data[IDX(lx, h + 1, lz)] = B.BRACKEN;
              else if (wood > 0.3 && r < 0.21) data[IDX(lx, h + 1, lz)] = B.FERN;
              else if (wood > 0.25 && r < 0.235) data[IDX(lx, h + 1, lz)] = B.FOXGLOVE;
              else if (r < 0.05) data[IDX(lx, h + 1, lz)] = B.TUSSOCK;
              else if (r < 0.062) data[IDX(lx, h + 1, lz)] = B.BILBERRY_BUSH;
              else if (r < 0.072) data[IDX(lx, h + 1, lz)] = B.DOG_ROSE;
              else if (r < 0.078) data[IDX(lx, h + 1, lz)] = B.ELDER;
              else if (r < 0.088) data[IDX(lx, h + 1, lz)] = B.BLACKTHORN;
              else if (r < 0.092) data[IDX(lx, h + 1, lz)] = B.HAZEL;
            }
          } else if (surf === B.PEAT) {
            if (geo.realWorld && geo.bogginess(x, z) > 0.6 && r < 0.16) data[IDX(lx, h + 1, lz)] = B.COTTONGRASS;
            else if (r < 0.14) data[IDX(lx, h + 1, lz)] = B.TUSSOCK;
            else if (r < 0.2) data[IDX(lx, h + 1, lz)] = B.HEATHER;
          } else if (surf === B.STONE && r < 0.04) {
            data[IDX(lx, h + 1, lz)] = B.TUSSOCK;
          }
        }
        // t' village green gets a few wildflowers o' heather
        if (vcol && vcol.kind === 'green') {
          const r = hash2i(x, z, this.seed ^ 0xf11);
          if (r < 0.05) data[IDX(lx, h + 1, lz)] = B.HEATHER;
        }

        // t' Moors Railway: a proper engineered permanent way — t' deck
        // follows t' line's own smoothed profile, so it rides embankments
        // an' causeways ower t' dips an' cuts a slot through t' rises.
        // (T' rails an' sleepers themselves are drawn as real geometry.)
        if (ri && ri.d < 2.8) {
          // floor (not round) so t' voxel bed tucks UNDER t' smooth ballast crown
          const deck = Math.max(1, Math.min(HEIGHT - 5, Math.floor(ri.deck)));
          // embankment / causeway: fill frae t' ground (or t' watter bed) up to
          // t' deck so there's a level shoulder either side — no trench. BUT where t'
          // line crosses a beck, leave a CULVERT: keep t' water, cap it wi' a stone
          // lintel, an' raise t' embankment frae there up — t' beck flows under t' rails.
          // In the river-crossing zone, a raised deck becomes an OPEN arch carried on a
          // stone deck slab — symmetrically over BOTH the beck and the raised banks (dry
          // relief arches), so no side is a blank embankment wall. Solid dressed-stone only
          // where the deck comes down to the ground (the abutment ends). Normal earth
          // embankment away from rivers.
          const bridgeZone = geo.realWorld && geo.nearRiver && geo.nearRiver(x, z, 3);
          const overSea = geo.realWorld && geo.coastT && geo.coastT(x, z) > 0.5;
          const spanLevel = riverRC ? riverRC.wl : h;
          // t' water table under t' span: t' beck's own level in t' channel, sea level ower
          // t' tidal flats (t' estuary by Whitby is water wi' no riverColumn). T' stamp must
          // never carve nor wall below it — t' culvert promise above: t' water runs through.
          const waterTop = riverRC ? Math.max(riverRC.wl, h < WATER_LEVEL ? WATER_LEVEL : 0)
                                   : (h < WATER_LEVEL ? WATER_LEVEL : -1);
          if (bridgeZone && deck - spanLevel > 2) {
            for (let y = Math.max(spanLevel, waterTop) + 1; y <= deck - 2 && y < HEIGHT; y++) data[IDX(lx, y, lz)] = B.AIR; // open arch, sprung clear o' t' water
            if (deck - 1 > waterTop && deck - 1 > 0) data[IDX(lx, deck - 1, lz)] = B.STONEBRICK; // deck slab carries the track
          } else if (overSea && deck > WATER_LEVEL + 2) {
            // SEA VIADUCT (Larpool, over the Esk estuary): open span over the water on a stone
            // deck slab, with a masonry pier every few blocks down to the seabed — sea flows under.
            for (let y = WATER_LEVEL + 1; y <= deck - 2 && y < HEIGHT; y++) data[IDX(lx, y, lz)] = B.AIR;
            if (deck - 1 > 0) data[IDX(lx, deck - 1, lz)] = B.STONEBRICK; // deck slab
            if ((x + z) % 6 === 0) for (let y = WATER_LEVEL - 8; y < deck - 1 && y > 0; y++) data[IDX(lx, y, lz)] = B.STONEBRICK; // pier
          } else if (bridgeZone) {
            // low deck ower water: a CULVERT, not a dam — stone springs frae just ABOVE t'
            // water line (t' lintel), t' beck keeps its full depth underneath.
            for (let y = Math.max(Math.min(h, deck), waterTop + 1); y < deck && y > 0; y++) data[IDX(lx, y, lz)] = B.STONEBRICK; // dressed-stone abutment
          } else {
            for (let y = Math.min(h, deck); y < deck && y > 0; y++) data[IDX(lx, y, lz)] = B.STONE; // earth embankment
          }
          // clear t' loading gauge: a slot WIDE an' TALL enough for t' train wi'
          // her sway — cuttings get the full slot, open ground just the air
          const clearTop = Math.min(HEIGHT - 1, Math.max(deck + 6, h + 1));
          for (let y = deck + 1; y <= clearTop; y++) data[IDX(lx, y, lz)] = B.AIR;
          // ballast under t' rails, dressed-stone edging, grassy verge beyond
          data[IDX(lx, deck, lz)] = ri.d < 1.4 ? B.GRAVEL : ri.d < 2.2 ? B.COBBLE : B.GRASS;
          railCols.push({ lx, lz, deck, d: ri.d });
        }

        // drystone walls stop at t' lineside — t' railway bought its land
        if (!vcol && !(ri && ri.d < 3.4) && this.wallAt(x, z)) {
          data[IDX(lx, h + 1, lz)] = B.COBBLE;
          if (hash2i(x, z, this.seed ^ 0xa12) < 0.85) data[IDX(lx, h + 2, lz)] = B.COBBLE;
        }
      }
    }

    // trees, rocks an' t' odd monkey puzzle (canopies up to radius 3 may cross
    // chunk borders — scan -3..CHUNK+2 so canopies are 100% seamless & never clipped)
    for (let lz = -3; lz < CHUNK + 3; lz++) {
      for (let lx = -3; lx < CHUNK + 3; lx++) {
        const x = x0 + lx, z = z0 + lz;
        const gh = this.geo.height(x, z);
        if (gh <= WATER_LEVEL) continue; // fast skip sea, bays & submerged riverbeds
        const fruit = this.fruitTreeAt(x, z);
        const th = fruit ? 0 : this.treeAt(x, z);
        const size = (fruit || th) ? 0 : this.boulderAt(x, z);
        const mh = (fruit || th || size) ? 0 : this.monkeyPuzzleAt(x, z);
        if (!fruit && !th && !size && !mh) continue;
        if (geo.realWorld && geo.nearRiver && geo.nearRiver(x, z, 2)) continue; // nowt grows in t' beck
        const tri = geo.railInfo(x, z);
        if (tri && tri.d < (mh ? 6.5 : 5.2)) continue; // a cleared verge — canopies never overhang t' four-foot
        if (geo.realWorld && geo.nearTownBuilding && geo.nearTownBuilding(x, z, 5)) continue; // streets kept clear o' trees
        if (geo.realWorld && geo.nearAbbey && geo.nearAbbey(x, z, 4)) continue; // a clear headland round the abbey
        if (fruit) this.stampTree(data, lx, gh + 1, lz, 4, true, x, z);
        else if (th) this.stampTree(data, lx, gh + 1, lz, th, false, x, z);
        else if (size) this.stampBoulder(data, lx, gh, lz, size, x, z);
        else this.stampMonkeyPuzzle(data, lx, gh + 1, lz, mh, x, z);
      }
    }

    this.stampVillage(data, cx, cz);
    this.stampTownExtras(data, cx, cz);
    this.stampLandmarks(data, cx, cz);
    this.stampAbbey(data, cx, cz);
    this.stampWorks(data, cx, cz);
    this.stampFarm(data, cx, cz);
    this.stampShelters(data, cx, cz);
    this.stampStructures(data, cx, cz);
    this.stampCastle(data, cx, cz);
    // re-clear t' loading gauge now t' trees, walls an' buildings are down, so
    // nowt's left stood in t' train's road. Stations come AFTER, so platforms
    // an' their furniture are laid into t' cleared slot an' kept.
    for (const c of railCols) {
      const top = Math.min(HEIGHT - 1, c.deck + 6);
      for (let y = c.deck + 1; y <= top; y++) data[IDX(c.lx, y, c.lz)] = B.AIR;
      data[IDX(c.lx, c.deck, c.lz)] = c.d < 1.4 ? B.GRAVEL : c.d < 2.2 ? B.COBBLE : B.GRASS;
    }
    if (this.era !== ERA_VIKING) {
      this.stampStations(data, cx, cz);
      this.stampBridges(data, cx, cz);
    }
    // Inns stamp LAST so the tavern always wins inside its own protected box.
    // Grosmont & Pickering taverns sit hard against their (grand) stations, and
    // the station's platform-clearing was wiping the tavern's door forecourt
    // footing — walling the door (James, live 2026-07-04; caught by the live-seed
    // forecourt check in verify-inn-interior). The inn box is small and edit-
    // protected; where it overlaps a station the tavern takes a clean bite, which
    // is far better than an unenterable pub.
    this.stampInns(data, cx, cz);
    return data;
  }

  // Is (x,z) inside any inn's PRECISE protected region (the per-room rects, not the
  // phantom-cornered bounding box)? protectedBox is a cheap pre-reject. O(inns*rooms) —
  // both tiny — called once per column per chunk generation.
  innAt(x, z) {
    for (const p of this.inns.values()) {
      const pb = p.protectedBox;
      if (x < pb.x0 || x > pb.x1 || z < pb.z0 || z > pb.z1) continue;
      for (const r of p.protectedRects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return p;
    }
    return null;
  }

  // Merlin's Keep: a great stone castle stood alone on t' empty north-west moor.
  // Curtain walls wi' battlements, four corner towers, a south gatehouse, an' a
  // tall central keep — set on a flattened plinth so it sits proud o' t' heather.
  stampCastle(data, cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const CXp = CASTLE.x, CZp = CASTLE.z;
    const OUT = 32;                 // curtain-wall half-extent (~66x66 footprint)
    const M = OUT + 4;
    if (x0 + CHUNK <= CXp - M || x0 > CXp + M || z0 + CHUNK <= CZp - M || z0 > CZp + M) return;

    const put = (wx, wy, wz, id) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
    };
    // plinth level — clamped so even t' keep's battlements clear t' world ceiling
    const base = Math.max(WATER_LEVEL + 1, Math.min(HEIGHT - 26, this.geo.height(CXp, CZp)));

    // --- plinth, curtain wall, corner towers, gatehouse ---
    for (let dz = -OUT - 3; dz <= OUT + 3; dz++) {
      for (let dx = -OUT - 3; dx <= OUT + 3; dx++) {
        const wx = CXp + dx, wz = CZp + dz;
        if (wx < x0 - 1 || wx >= x0 + CHUNK + 1 || wz < z0 - 1 || wz >= z0 + CHUNK + 1) continue;
        const ax = Math.abs(dx), az = Math.abs(dz);
        const inFoot = ax <= OUT && az <= OUT;
        const terr = this.geo.height(wx, wz);

        // level the ground: clear owt above the plinth, fill any hollow below
        for (let y = base + 1; y < base + 26; y++) put(wx, y, wz, B.AIR);
        if (inFoot) {
          for (let y = Math.min(terr, base); y < base; y++) put(wx, y, wz, B.STONE);
          put(wx, base, wz, B.COBBLE);                 // bailey / courtyard floor
        } else {
          for (let y = Math.min(terr, base); y < base; y++) put(wx, y, wz, B.DIRT);
          if (terr < base) put(wx, base, wz, B.GRASS);  // a clear, level approach
        }

        const corner = ax >= OUT - 3 && az >= OUT - 3;
        const onWall = (ax === OUT || az === OUT);
        const gate = az === OUT && dz > 0 && ax <= 3;   // south gatehouse opening

        const vkWall = this.era === ERA_VIKING ? B.LOG : B.STONEBRICK;
        const vkKeep = this.era === ERA_VIKING ? B.PLANKS : B.STONEBRICK;
        if (corner) {
          const th = this.era === ERA_VIKING ? 11 : 17; // corner watchtowers
          for (let y = base + 1; y <= base + th; y++) put(wx, y, wz, vkWall);
          if (((dx + dz) & 1) === 0) put(wx, base + th + 1, wz, vkWall); // crenellations / palisade spikes
          if (((dx + dz) & 3) === 0) { put(wx, base + 6, wz, B.WINDOW); if (th > 12) put(wx, base + 12, wz, B.WINDOW); }
          if (dx === 0 || dz === 0) put(wx, base + th, wz, B.LANTERN);
        } else if (gate) {
          for (let y = base + 5; y <= base + (this.era === ERA_VIKING ? 8 : 11); y++) put(wx, y, wz, vkWall); // arch over
          if (ax === 3) { for (let y = base + 1; y <= base + (this.era === ERA_VIKING ? 8 : 11); y++) put(wx, y, wz, vkWall); put(wx, base + 5, wz, B.LANTERN); }
        } else if (onWall) {
          const wh = this.era === ERA_VIKING ? 6 : 9; // palisade or stone curtain wall
          for (let y = base + 1; y <= base + wh; y++) put(wx, y, wz, vkWall);
          if (((dx + dz) & 1) === 0) put(wx, base + wh + 1, wz, vkWall); // merlons / sharpened stakes
          else if (dx % 8 === 0 || dz % 8 === 0) put(wx, base + wh + 1, wz, B.LANTERN); // braziers / wall lamps
          if ((dx + dz) % 6 === 0) put(wx, base + wh - 3, wz, B.WINDOW); // arrow slits
        }
        void vkKeep;
      }
    }

    // --- central keep ---
    const K = 8, kh = 22;
    for (let dz = -K; dz <= K; dz++) {
      for (let dx = -K; dx <= K; dx++) {
        const wx = CXp + dx, wz = CZp + dz;
        if (wx < x0 - 1 || wx >= x0 + CHUNK + 1 || wz < z0 - 1 || wz >= z0 + CHUNK + 1) continue;
        const ax = Math.abs(dx), az = Math.abs(dz);
        if (ax === K || az === K) {
          for (let y = base + 1; y <= base + kh; y++) put(wx, y, wz, B.STONEBRICK);
          if (((dx + dz) & 1) === 0) put(wx, base + kh + 1, wz, B.STONEBRICK);
          if (((dx + dz) & 3) === 0) { put(wx, base + 5, wz, B.WINDOW); put(wx, base + 11, wz, B.WINDOW); put(wx, base + 17, wz, B.WINDOW); }
        } else {
          for (let y = base + 1; y < base + kh; y++) put(wx, y, wz, ((y - base) % 6 === 0) ? B.PLANKS : B.AIR);
          if (dx === 0 && dz === 0) for (let y = base + 2; y < base + kh; y += 6) put(wx, y, wz, B.LANTERN);
        }
      }
    }
    for (let dx = -1; dx <= 1; dx++) for (let y = base + 1; y <= base + 3; y++) put(CXp + dx, y, CZp + K, B.AIR); // keep doorway
    put(CXp, base + kh + 2, CZp, B.LANTERN); // a beacon atop the keep

    this._castleBase = base;
  }

  // One inn's exterior shell + underground parlour, stamped into whichever
  // chunk(s) its protectedBox overlaps. Same idiom as stampStations: local
  // put() closure bounds-checked against the current chunk only, so a
  // structure straddling a chunk boundary gets finished by its OTHER chunk's
  // own call — every chunk only ever writes its own CHUNK x CHUNK x HEIGHT slab.
  stampInns(data, cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const put = (wx, wy, wz, id) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy >= 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
    };
    for (const p of this.inns.values()) {
      if (p.protectedBox.x1 < x0 || p.protectedBox.x0 >= x0 + CHUNK || p.protectedBox.z1 < z0 || p.protectedBox.z0 >= z0 + CHUNK) continue;

      // --- exterior shell: a modest stone building, gabled slate roof, one door ---
      // Footprint is 9(x) x 7(z) — x is the LONG axis. The ridge runs along x
      // (constant height for every wx), with height falling off toward fz0/fz1
      // (the LONG walls become eaves); the SHORT end walls (wx=fx0/fx1) are
      // closed gable triangles that climb from the eave line up to the ridge
      // peak, matching stampStations' buildOne (worldgen.js buildOne, roofY
      // formula: peak = g+wallH+1+half, roofY = g+wallH+1+(half-|off-centre|)).
      const { x0: fx0, z0: fz0, x1: fx1, z1: fz1 } = p.footprint;
      const wallH = 3, g = p.groundY;
      const midX = Math.round((fx0 + fx1) / 2), midZ = Math.round((fz0 + fz1) / 2);
      const gableHalf = Math.floor((fz1 - fz0) / 2); // 3 for a 7-deep footprint
      const ridgeY = g + wallH + 1 + gableHalf;       // peak height, constant along x
      const vk = this.era === ERA_VIKING;
      const hallWall = vk ? B.PLANKS : B.STONEBRICK;
      const hallRoof = vk ? B.THATCH : B.SLATE;
      for (let wx = fx0; wx <= fx1; wx++) for (let wz = fz0; wz <= fz1; wz++) {
        const perim = (wx === fx0 || wx === fx1 || wz === fz0 || wz === fz1);
        const corner = (wx === fx0 || wx === fx1) && (wz === fz0 || wz === fz1);
        const roofY = g + wallH + 1 + (gableHalf - Math.abs(wz - midZ));
        put(wx, g, wz, B.PLANKS); // floor
        for (let y = g + 1; y <= g + wallH; y++) put(wx, y, wz, perim ? (vk && corner ? B.LOG : hallWall) : B.AIR);
        put(wx, g + wallH + 1, wz, vk ? B.LOG : B.STONEBRICK);
        for (let y = g + wallH + 2; y < roofY; y++) put(wx, y, wz, B.AIR);
        if (wx === fx0 || wx === fx1) for (let y = g + wallH + 2; y <= roofY; y++) put(wx, y, wz, vk ? B.LOG : B.STONEBRICK);
        put(wx, roofY, wz, vk && wz === midZ ? B.LOG : hallRoof); // timber ridge beam on Viking mead hall
      }
      // door: centred on doorSide, door block at ground+1, clear air at ground+2
      const doorPos = p.doorSide === 'n' ? [midX, fz0] : p.doorSide === 's' ? [midX, fz1]
        : p.doorSide === 'e' ? [fx1, midZ] : [fx0, midZ];
      put(doorPos[0], g + 1, doorPos[1], B.INN_DOOR);
      put(doorPos[0], g + 2, doorPos[1], B.INN_DOOR);
      // doorstep forecourt: the site scan tolerates ±1 of terrain slope at the
      // corners, so the ground outside the door can sit a block proud and wall
      // the doorway off (James, live at Grosmont 2026-07-04: "the door is
      // blocked"). A single-file 2-cell slot was reachable but claustrophobic —
      // widen to a 3-WIDE, 2-DEEP flat cobbled forecourt at the tavern's own
      // floor level, cleared to head+1 (so a proud bank AND any cutout scrub —
      // a blackthorn generated at head height fouled the east approach — can't
      // wall it). Kept 2 deep on purpose: a 3rd row would punch into the
      // Grosmont station building that sits ~3 blocks off the south door.
      const [odx, odz] = p.doorSide === 'n' ? [0, -1] : p.doorSide === 's' ? [0, 1]
        : p.doorSide === 'e' ? [1, 0] : [-1, 0];
      // lateral offsets perpendicular to the door's out-direction (±1 across the front)
      const lat = (p.doorSide === 'n' || p.doorSide === 's') ? [[-1, 0], [0, 0], [1, 0]]
        : [[0, -1], [0, 0], [0, 1]];
      for (let step = 1; step <= 2; step++) for (const [lx, lz] of lat) {
        const sx = doorPos[0] + odx * step + lx, sz = doorPos[1] + odz * step + lz;
        put(sx, g, sz, B.COBBLE);              // a firm step at the tavern's own floor level
        for (let y = g + 1; y <= g + 3; y++) put(sx, y, sz, B.AIR); // clear bank + scrub to head+1
      }

      // windows: 2 per long wall (z=fz0, z=fz1) at g+2, skipping the door column
      for (const wz of [fz0, fz1]) {
        for (const wx of [fx0 + 2, fx1 - 2]) {
          if (wx === doorPos[0] && wz === doorPos[1]) continue;
          put(wx, g + 2, wz, B.WINDOW);
        }
      }

      // chimney: Victorian red-brick stack (1900) OR Viking carved dragon-finial smoke-louvre (900 AD)
      {
        const chx = fx0;
        if (vk) {
          put(fx0, ridgeY + 1, midZ, B.LOG);
          put(fx1, ridgeY + 1, midZ, B.LOG);
          put(midX, ridgeY + 1, midZ, B.LANTERN);
        } else {
          for (let y = ridgeY + 1; y <= ridgeY + 3; y++) put(chx, y, midZ, B.RBRICK);
        }
      }

      // --- THE UNDERCROFT: a big multi-room warren carved into the rock below the
      // site, reached by the teleport (crossThreshold drops the player at origin,
      // floorY+1). Authored in the door-relative (f,l) frame (innplan.js relCell),
      // so ONE layout is correct for every doorSide. Two passes — fill every room's
      // wall-ring SOLID, THEN hollow every interior — so no room's wall can ever
      // overwrite a neighbour's hollow (order-independent, review-proof). ---
      const par = p.parlour;
      const fY = par.floorY, ph = par.h;                 // main floor y, interior clear height
      const rc = (f, l) => relCell(p.origin, p.doorSide, f, l);

      // pass 1: fill each room's wall-ring box SOLID. Walls are WAINSCOTED — wood
      // panelling (PLANKS) for the lower two rows, dressed STONEBRICK above — over a
      // SLATE flagstone floor, so the rooms read as a panelled pub, not a stone box.
      // (Interior cells get these too, then pass 2 hollows them.)
      for (const r of par.rooms) {
        for (let f = r.f0 - 1; f <= r.f1 + 1; f++) for (let l = r.l0 - 1; l <= r.l1 + 1; l++) {
          const w = rc(f, l);
          put(w.x, fY - 1, w.z, B.STONEBRICK);            // footing
          put(w.x, fY, w.z, B.SLATE);                     // flagstone floor
          put(w.x, fY + 1, w.z, B.PLANKS);                // wainscot row 1
          put(w.x, fY + 2, w.z, B.PLANKS);                // wainscot row 2
          for (let y = fY + 3; y <= fY + ph; y++) put(w.x, y, w.z, B.STONEBRICK); // dressed stone above
          put(w.x, fY + ph + 1, w.z, B.STONEBRICK);       // ceiling
        }
      }
      // pass 2: hollow each room's INTERIOR (floor + ceiling stay solid)
      for (const r of par.rooms) {
        for (let f = r.f0; f <= r.f1; f++) for (let l = r.l0; l <= r.l1; l++) {
          const w = rc(f, l);
          for (let y = fY + 1; y <= fY + ph; y++) put(w.x, y, w.z, B.AIR);
        }
      }
      // pass 3: carve 2-wide × 2-high doorways through the shared partitions
      for (const d of par.doors) {
        for (const [f, l] of d.cells) {
          const w = rc(f, l);
          put(w.x, fY + 1, w.z, B.AIR);
          put(w.x, fY + 2, w.z, B.AIR);
        }
      }

      // interior exit door: a B.INN_DOOR in the Entry Hall's BACK wall (f=-2,l=0),
      // at floorY+1 (low y, so main.js reads hit.y<groundY as "leaving"). It's a
      // teleport trigger, not a passage — right-clicking it returns to the surface.
      {
        const w = rc(-2, 0);
        put(w.x, fY + 1, w.z, B.INN_DOOR);
        put(w.x, fY + 2, w.z, B.INN_DOOR);
        const b = rc(-2, 1);                              // the inn notes board beside it (D6)
        put(b.x, fY + 2, b.z, B.BOARD);
      }

      // the sunken Strongroom vault: a 2×2 pit in the Servery floor, two treads
      // down to vaultFloorY, open to the room above, red-brick-lined.
      {
        const vfY = par.vaultFloorY, pit = par.vault.pit;
        for (let f = pit.f0; f <= pit.f1; f++) for (let l = pit.l0; l <= pit.l1; l++) {
          const w = rc(f, l);
          for (let y = vfY + 1; y <= fY; y++) put(w.x, y, w.z, B.AIR);  // open the shaft down to the pit
          put(w.x, vfY, w.z, B.RBRICK);                   // pit floor (sits on bedrock y0)
        }
        for (const [f, l, topY] of par.vault.treads) {    // step down: servery floor -> y2 -> pit
          const w = rc(f, l);
          for (let y = topY + 1; y <= fY; y++) put(w.x, y, w.z, B.AIR);
          put(w.x, topY, w.z, B.STONEBRICK);
        }
      }

      // --- furniture (from plan fields, door-relative → world) ---
      const fur = p.furnish;
      for (const t of par.tables) { const w = rc(t.f, t.l); put(w.x, fY + 1, w.z, B.PLANKS); } // game tables
      for (const b of fur.benches) { const w = rc(b.f, b.l); put(w.x, fY + 1, w.z, B.BENCH); } // a settle by each
      // servery hatch: a 2-wide counter opening in the tap/servery wall (bench at
      // counter height, air above so you can see and be served over it)
      for (const [f, l] of [[fur.servery.f, fur.servery.l], [fur.servery.f + 1, fur.servery.l]]) {
        const w = rc(f, l);
        put(w.x, fY + 1, w.z, B.BENCH);
        put(w.x, fY + 2, w.z, B.AIR);
      }
      // the cast-iron range set in a red-brick chimney breast on the tap forward
      // wall, an oak mantel shelf over it, flanked by high-backed settles. The
      // innDecor layer drops a living flame into the firebox in front.
      {
        const h = rc(fur.hearth.f, fur.hearth.l);
        put(h.x, fY + 1, h.z, B.RANGE);                                   // the range
        const breast = rc(fur.hearth.f + 1, fur.hearth.l);                // the wall cell behind
        for (let y = fY + 1; y <= fY + ph; y++) put(breast.x, y, breast.z, B.RBRICK); // brick chimney breast
        put(h.x, fY + 2, h.z, B.LOG);                                     // oak mantel shelf over the firebox
        for (const [f, l] of [[fur.hearth.f, fur.hearth.l - 1], [fur.hearth.f, fur.hearth.l + 1]]) {
          const w = rc(f, l); put(w.x, fY + 1, w.z, B.BENCH);             // a settle either side
        }
      }
      for (const bd of fur.beds) { const w = rc(bd.f, bd.l); put(w.x, fY + 1, w.z, B.WOOL); } // letting beds
      { const w = rc(fur.strongbox.f, fur.strongbox.l); put(w.x, fur.strongbox.y, w.z, B.STRONGBOX); } // the vault chest

      // --- exposed oak ceiling beams: a LOG tie-beam every 3 cells across each room,
      // just under the ceiling, for the low-beamed pub feel ---
      for (const r of par.rooms) {
        for (let f = r.f0; f <= r.f1; f += 3) for (let l = r.l0; l <= r.l1; l++) {
          const w = rc(f, l); put(w.x, fY + ph, w.z, B.LOG);
        }
      }
      // --- lighting: a lantern hung from the beams near each room's centre + a torch
      // by the exit door. Lanterns emit real light; no floating glow quads. ---
      for (const r of par.rooms) {
        const w = rc(Math.round((r.f0 + r.f1) / 2), Math.round((r.l0 + r.l1) / 2));
        put(w.x, fY + ph - 1, w.z, B.LANTERN);   // hung just below the beamed ceiling
      }
      { const t = rc(-2, -1); put(t.x, fY + 2, t.z, B.TORCH); } // a torch in the back wall by the exit door (off the walkway)
    }
  }

  // Station: platforms laid parallel to t' rails, an NER timber (or grand
  // stone) station building, lamps, a running-in board — an' at t' big stations
  // an overall trainshed an' a lattice footbridge. cell(a,w): a along t' line,
  // w across it (w>0 t' near platform side, w<0 t' far side).
  stampStations(data, cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const put = (wx, wy, wz, id) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
    };
    const at = (wx, wy, wz) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx < 0 || lx >= CHUNK || lz < 0 || lz >= CHUNK || wy <= 0 || wy >= HEIGHT) return undefined;
      return data[IDX(lx, wy, lz)];
    };
    const stamped = new Set();
    for (const { name: lineName, path } of this.geo.railPaths()) {
      const line = this.geo.railLines().find(l => l.name === lineName);
      const stns = line ? line.stops : [];
      for (let si = 0; si < stns.length; si++) {
      const s = stns[si];
      if (s.x < x0 - 24 || s.x > x0 + CHUNK + 24 || s.z < z0 - 24 || s.z > z0 + CHUNK + 24) continue;
      if (stamped.has(s.name)) continue;   // a shared junction (Grosmont/Whitby) is stamped once
      stamped.add(s.name);
      const sp = this.geo.samplePosOn(path, path.stationS[si]);
      const g = Math.max(Math.round(sp.deck), WATER_LEVEL + 1);
      const ux = sp.tx, uz = sp.tz, px = uz, pz = -ux;
      const cell = (a, w) => [Math.round(sp.x + ux * a + px * w), Math.round(sp.z + uz * a + pz * w)];
      const { along: bAl, across: bAc } = stationOrient(ux, uz);
      const isPickering = s.name === 'Pickering';
      const isBig = isPickering || s.name === 'Whitby';
      const sides = isBig ? [1, -1] : [1];
      const aHalf = isBig ? 9 : 5;
      // The building is stamped on a world-cardinal basis (n/s or e/w) so it's a clean box, not a
      // staircased diagonal. Its CENTRE is offset along the rail-perpendicular (px,pz — the platform
      // side), NOT the cardinal axis: on a diagonal line the cardinal offset isn't perpendicular and
      // sits the box back on the rails (Sandsend). Platforms/track/furniture keep `cell` (rail-parallel).
      const bOff = isBig ? 10 : 8;
      // pick the side (±rail-perpendicular) whose footprint best clears ALL tracks and isn't over
      // the sea — at a junction (Grosmont) one side sits on the crossing line; on the coast one
      // side is open water. Ties favour +px (the platform side, so the door faces the platform).
      const sideAt = (sgn) => {
        const bx = Math.round(sp.x + px * sgn * bOff), bz = Math.round(sp.z + pz * sgn * bOff);
        if (this.geo.coastT && this.geo.coastT(bx, bz) > 0.3) return { bx, bz, md: -1 };
        let md = Infinity;
        for (let a = -4; a <= 4; a++) for (let w = -2; w <= 2; w++) {
          const ri = this.geo.railInfo(bx + bAl[0] * a + bAc[0] * w, bz + bAl[1] * a + bAc[1] * w);
          if (ri) md = Math.min(md, ri.d);
        }
        return { bx, bz, md };
      };
      const sP = sideAt(1), sM = sideAt(-1), pick = sM.md > sP.md ? sM : sP;
      const bX = pick.bx, bZ = pick.bz;
      const boxCell = (a, w) => [bX + bAl[0] * a + bAc[0] * w, bZ + bAl[1] * a + bAc[1] * w];

      // platforms (planks level wi' t' deck, footing carried down to t' ground)
      for (const sd of sides) for (let a = -aHalf; a <= aHalf; a++) for (let w = 2; w <= 4; w++) {
        const [wx, wz] = cell(a, sd * w);
        put(wx, g, wz, B.PLANKS);
        for (let y = g + 1; y <= g + 3; y++) put(wx, y, wz, B.AIR);
        for (let y = g - 1; y > 0 && y >= g - 7; y--) { const b = at(wx, y, wz); if (b === undefined || (b !== B.AIR && b !== B.WATER)) break; put(wx, y, wz, B.STONE); }
      }

      // a station building beside t' platform — cream/Indian-red NER timber, or
      // dressed stone for t' grand stations, wi' a slate roof an' a brick stack
      const buildOne = (sd, a0, a1, w0, w1, wallH, stone) => {
        const wc = (w0 + w1) / 2, half = (w1 - w0) / 2;
        const lowMat = stone ? B.STONEBRICK : B.ST_RED, hiMat = stone ? B.STONEBRICK : B.ST_CREAM;
        const peak = g + wallH + 1 + Math.round(half);
        for (let a = a0; a <= a1; a++) for (let w = w0; w <= w1; w++) {
          const [wx, wz] = boxCell(a, sd * w);
          const roofY = g + wallH + 1 + Math.round(half - Math.abs(w - wc));
          for (let y = g + 1; y <= peak + 1; y++) put(wx, y, wz, B.AIR);
          put(wx, g, wz, B.PLANKS);
          const perim = (a === a0 || a === a1 || w === w0 || w === w1);
          if (perim) {
            for (let y = g + 1; y <= g + wallH; y++) put(wx, y, wz, y === g + 1 ? lowMat : hiMat);
            if (a === a0 || a === a1) for (let y = g + wallH + 1; y < roofY; y++) put(wx, y, wz, hiMat);
          }
          put(wx, roofY, wz, B.SLATE);
        }
        const am = Math.round((a0 + a1) / 2);
        const fr = (a, w, y, id) => { const [wx, wz] = boxCell(a, sd * w); put(wx, y, wz, id); };
        fr(am - 1, w0, g + 1, B.AIR); fr(am, w0, g + 1, B.AIR); fr(am, w0, g + 2, B.AIR); // doorway
        fr(a0 + 1, w0, g + 2, B.WINDOW); fr(a1 - 1, w0, g + 2, B.WINDOW);
        // (the running-in board is now a big free-standing departures board on the platform — see below)
        const [chx, chz] = boxCell(a0 + 1, sd * Math.round(wc));
        for (let y = g + wallH + 1; y <= peak + 2; y++) put(chx, y, chz, B.RBRICK); // chimney
      };

      if (isPickering) { this.stampTrainshed(put, cell, g, aHalf); buildOne(1, -4, 4, -2, 2, 4, true); }
      else buildOne(1, -3, 3, -2, 1, 3, false);

      // platform furniture
      for (const a of [-aHalf + 1, aHalf - 1]) { const c = cell(a, 3); put(c[0], g + 1, c[1], B.LANTERN); }
      let c = cell(0, 4); put(c[0], g + 1, c[1], B.SIGNPOST);
      c = cell(-2, 4); put(c[0], g + 1, c[1], B.BENCH);

      // a big, can't-miss DEPARTURES & MARKET board on every platform: a 3-wide, 2-high
      // panel on stout posts, stood plain at t' platform edge. Right-click any of it to
      // open t' boards (nearStation covers the whole structure).
      for (const ba of [2, 3, 4]) {
        const [bx, bz] = cell(ba, sides[0] * 4);
        put(bx, g + 1, bz, B.LOG);    // post
        put(bx, g + 2, bz, B.BOARD);  // panel (lower)
        put(bx, g + 3, bz, B.BOARD);  // panel (upper)
      }

      if (isBig) this.stampFootbridge(put, cell, g, aHalf);
      if (s.name === 'Grosmont') this.stampTerrace(put, cell);
      }
    }
  }

  // simple low stone-arch overbridges — REAL voxel masonry (dressed stone) carried
  // ower t' line where she runs in a cutting, so t' arch sits natural in t' bank an'
  // is textured an' lit like t' rest o' t' world (no flat overlay slab). Stamped
  // AFTER t' loading-gauge re-clear, so nowt erases her; she leaves t' portal clear.
  stampBridges(data, cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const put = (wx, wy, wz, id) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
    };
    const path = this.geo.railPath();
    if (!path) return;
    const SP = 240, OPEN = 3, ABE = 5, AD = 2;     // half-span, abutment edge, half-depth along t' line
    for (let bk = 1; bk * SP < path.length; bk++) {
      const hsh = ((bk * 2654435761) >>> 0) / 4294967296;
      if (hsh > 0.62) continue;                    // not every slot earns a bridge
      const sb = bk * SP + (hsh - 0.3) * 130;      // jittered along t' line
      if (sb < 60 || sb > path.length - 60) continue;
      if (path.stationS.some(ss => Math.abs(ss - sb) < 40)) continue; // well clear o' stations
      const sp = this.geo.samplePos(sb);
      if (sp.x < x0 - 22 || sp.x > x0 + CHUNK + 22 || sp.z < z0 - 22 || sp.z > z0 + CHUNK + 22) continue;
      if (this.geo.coastT && this.geo.coastT(sp.x, sp.z) > 0.05) continue; // not out ower t' sands
      if (this.geo.inVillage && this.geo.inVillage(sp.x, sp.z, 18)) continue;
      const deck = Math.floor(sp.deck); // match t' rail carve + clearance check (both floor t' deck)
      const ux = sp.tx, uz = sp.tz, px = uz, pz = -ux;
      const cell = (a, w) => [Math.round(sp.x + ux * a + px * w), Math.round(sp.z + uz * a + pz * w)];
      // t' moors line mostly runs at grade, so t' overbridge springs frae t' lineside
      // ground an' arches ower. Skip only where t' line stands proud on an embankment
      // (an arch'd float) or runs low by t' water.
      let gMax = 0;
      for (const a of [-AD, 0, AD]) for (const w of [ABE + 1, -(ABE + 1)]) { const c = cell(a, w); gMax = Math.max(gMax, this.geo.height(c[0], c[1])); }
      if (gMax < deck - 1 || deck < WATER_LEVEL + 2) continue;
      const crownU = deck + 7, springU = deck + 5; // soffit sits ABOVE t' loading gauge (deck+1..deck+5) wi' a block to spare
      const floor = deck - 1, road = crownU + 1;
      // a FLAT soffit across t' gauge width (|w|<=2), curving down to t' springs
      // beyond — so t' train's road is always clear, even wi' deck-rounding wobble.
      const underside = (w) => {
        const aw = Math.abs(w);
        if (aw <= 2) return crownU;
        const f = (aw - 2) / Math.max(1, OPEN - 2);
        return Math.round(crownU - (crownU - springU) * f);
      };
      for (let a = -AD; a <= AD; a++) {
        for (let w = -ABE; w <= ABE; w++) {
          const [wx, wz] = cell(a, w);
          if (Math.abs(w) <= OPEN) {
            const u = underside(w);
            for (let y = deck + 1; y < u; y++) put(wx, y, wz, B.AIR);      // keep t' portal clear for t' train
            for (let y = u; y <= road; y++) put(wx, y, wz, B.STONEBRICK);  // arch ring + spandrel ower t' opening
          } else {
            for (let y = floor; y <= road; y++) put(wx, y, wz, B.STONEBRICK); // dressed-stone abutment / wing wall
          }
          if (Math.abs(a) === AD) put(wx, road + 1, wz, B.STONEBRICK);     // a low parapet down each side o' t' road
          else put(wx, road, wz, B.COBBLE);                                // cobbled lane atween t' parapets
        }
      }
    }
  }

  // a great overall roof spanning both platforms an' t' track, on stone walls,
  // open at both ends so t' train runs through (rides ABOVE t' loading gauge)
  stampTrainshed(put, cell, g, aHalf) {
    const W = 5, eave = g + 6;
    const roofAt = w => eave + (W - Math.abs(w)); // ridge ower t' track
    for (let a = -aHalf - 1; a <= aHalf + 1; a++) {
      for (let w = -W; w <= W; w++) { const [wx, wz] = cell(a, w); put(wx, roofAt(w), wz, B.SLATE); }
      for (const w of [-W, W]) { const [wx, wz] = cell(a, w); for (let y = g + 1; y <= eave; y++) put(wx, y, wz, B.STONEBRICK); }
    }
    for (const a of [-aHalf - 1, aHalf + 1]) for (let w = -W; w <= W; w++) { // gable screens above t' eaves
      const [wx, wz] = cell(a, w);
      for (let y = eave + 1; y < roofAt(w); y++) put(wx, y, wz, B.STONEBRICK);
    }
  }

  // a footbridge ower t' line wi' stone piers an' stairs down to t' platform
  stampFootbridge(put, cell, g, aHalf) {
    const W = 5, deckY = g + 7, ab = aHalf - 1;
    for (const a of [ab, ab + 1]) for (let w = -W; w <= W; w++) { const [wx, wz] = cell(a, w); put(wx, deckY, wz, B.PLANKS); put(wx, deckY + 1, wz, B.AIR); }
    for (const sd of [1, -1]) {
      for (let y = g + 1; y <= deckY; y++) { let c = cell(ab, sd * W); put(c[0], y, c[1], B.STONEBRICK); c = cell(ab + 1, sd * W); put(c[0], y, c[1], B.STONEBRICK); }
      for (let w = W; w >= 3; w--) { // stairs
        const sy = g + Math.max(1, Math.round((deckY - g) * (w - 3) / (W - 3)));
        const c = cell(ab + 2, sd * w); put(c[0], sy, c[1], B.PLANKS);
        for (let y = sy + 1; y <= deckY; y++) put(c[0], y, c[1], B.AIR);
      }
    }
  }

  // a row o' colourful cottages stepped down t' far side o' t' line — slate
  // roofs, brick stacks, a different wash on each, each sat on its own ground
  stampTerrace(put, cell) {
    const fronts = [B.TER_MINT, B.ST_CREAM, B.TER_BLUE, B.TER_YELLOW, B.TER_PINK];
    const wFront = -9, depth = 4, hH = 5, half = (depth - 1) / 2;
    for (let a = -10; a <= 10; a++) {
      const hi = Math.floor((a + 10) / 3);          // which cottage
      const col = fronts[hi % fronts.length];
      const party = ((a + 10) % 3 === 0);           // wall between cottages
      const doorBay = ((a + 10) % 3 === 1);
      for (let d = 0; d < depth; d++) {
        const w = wFront - d;
        const [wx, wz] = cell(a, w);
        const base = this.geo.height(wx, wz);
        if (base <= WATER_LEVEL) continue;
        const roofY = base + hH + 1 + Math.round(half - Math.abs(d - half));
        for (let y = base + 1; y <= roofY + 1; y++) put(wx, y, wz, B.AIR);
        put(wx, base, wz, B.PLANKS);
        const frontBack = (d === 0 || d === depth - 1);
        if (party || frontBack) {
          for (let y = base + 1; y <= base + hH; y++) put(wx, y, wz, d === 0 ? col : B.STONEBRICK);
          if (party) for (let y = base + hH + 1; y < roofY; y++) put(wx, y, wz, B.STONEBRICK);
        }
        put(wx, roofY, wz, B.SLATE);
        if (d === 0) {
          if (doorBay) { put(wx, base + 1, wz, B.AIR); put(wx, base + 2, wz, B.AIR); }
          else { put(wx, base + 2, wz, B.WINDOW); put(wx, base + 4, wz, B.WINDOW); }
        }
        if (party && d === 1) for (let y = base + hH + 2; y <= base + hH + 4; y++) put(wx, y, wz, B.RBRICK);
      }
    }
  }

  // moor shelters an' waymark signposts
  stampShelters(data, cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const geo = this.geo;
    const put = (wx, wy, wz, id) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
    };

    for (let gx = Math.floor((x0 - 8) / 144); gx <= Math.floor((x0 + CHUNK + 8) / 144); gx++) {
      for (let gz = Math.floor((z0 - 8) / 144); gz <= Math.floor((z0 + CHUNK + 8) / 144); gz++) {
        const s = geo.shelterAt(gx, gz);
        if (!s) continue;
        if (s.x < x0 - 7 || s.x > x0 + CHUNK + 7 || s.z < z0 - 7 || s.z > z0 + CHUNK + 7) continue;
        const g = geo.height(s.x, s.z);
        // 5x5 stone hut: doorway south, lantern an' bench inside, flat slab roof
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          const x = s.x + dx, z = s.z + dz;
          // clear an' floor
          for (let y = g + 1; y <= g + 5; y++) put(x, y, z, B.AIR);
          put(x, g, z, B.GRAVEL);
          const perim = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          if (perim && !(dx === 0 && dz === 2)) {
            for (let y = 1; y <= 3; y++) put(x, g + y, z, B.STONEBRICK);
          }
          put(x, g + 4, z, B.STONEBRICK); // roof
        }
        put(s.x, g + 1, s.z, B.LANTERN);
        put(s.x - 1, g + 1, s.z - 1, B.BENCH);
        // signpost by t' door
        put(s.x + 1, g + 1, s.z + 3, B.SIGNPOST);
      }
    }

    // lone waymarks on t' open moor
    for (let gx = Math.floor((x0 - 2) / 96); gx <= Math.floor((x0 + CHUNK + 2) / 96); gx++) {
      for (let gz = Math.floor((z0 - 2) / 96); gz <= Math.floor((z0 + CHUNK + 2) / 96); gz++) {
        const sp = geo.signAt(gx, gz);
        if (!sp) continue;
        if (sp.x < x0 || sp.x >= x0 + CHUNK || sp.z < z0 || sp.z >= z0 + CHUNK) continue;
        const h = geo.height(sp.x, sp.z);
        const i = IDX(sp.x - x0, h + 1, sp.z - z0);
        if (data[i] === B.AIR || BLOCKS[data[i]] && BLOCKS[data[i]].kind === 'cutout') {
          data[i] = B.SIGNPOST;
        }
      }
    }
  }

  // ---------------- villages ----------------
  stampVillage(data, cx, cz) {
    const geo = this.geo;
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    for (const vv of geo.villages) {
      if (Math.abs(vv.x - (x0 + 8)) > vv.radius + 12 || Math.abs(vv.z - (z0 + 8)) > vv.radius + 12) continue;
      for (let lz = 0; lz < CHUNK; lz++) {
        for (let lx = 0; lx < CHUNK; lx++) {
          const x = x0 + lx, z = z0 + lz;
          const vcol = geo.villageColumn(x, z);
          if (!vcol || vcol.kind !== 'building' || vcol.v !== vv) continue;
          this.stampBuildingColumn(data, lx, lz, x, z, vcol.b, vcol.b.g != null ? vcol.b.g : vv.ground);
        }
      }
    }
    const v = geo.village;
    if (Math.abs(v.x - (x0 + 8)) > 56 || Math.abs(v.z - (z0 + 8)) > 56) return;
    const g = v.ground;

    // t' village cross an' notice board (stamped from any chunk they touch)
    const cxw = v.x, czw = v.z;
    if (cxw >= x0 - 16 && cxw < x0 + CHUNK + 16 && czw >= z0 - 16 && czw < z0 + CHUNK + 16) {
      const put = (wx, wy, wz, id) => {
        const lx = wx - x0, lz = wz - z0;
        if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
      };
      if (this.era === ERA_VIKING) {
        // Carved standing Runestone pillar (no medieval stone cross in 900 AD)
        put(cxw, g + 1, czw, B.STONEBRICK);
        put(cxw, g + 2, czw, B.STONEBRICK);
        put(cxw, g + 3, czw, B.STONEBRICK);
        put(cxw, g + 4, czw, B.STONE);
      } else {
        put(cxw, g + 1, czw, B.STONE);
        put(cxw, g + 2, czw, B.STONE);
        put(cxw, g + 3, czw, B.STONE);
        put(cxw + 1, g + 3, czw, B.STONE);
        put(cxw - 1, g + 3, czw, B.STONE);
        put(cxw, g + 4, czw, B.STONE);
      }
      // t' parish notice board by t' lane
      put(cxw - 3, g + 1, czw - 12, B.LOG);
      put(cxw - 3, g + 2, czw - 12, B.BOARD);
      put(cxw - 4, g + 2, czw - 12, B.BOARD);
    }

    // t' owd croft: corner posts an' a gravel edging, waiting for t' newcomer
    const p = v.buildings && geo.village.plot;
    if (p) {
      for (let x = p.x0; x <= p.x1; x++) for (let z = p.z0; z <= p.z1; z++) {
        const lx = x - x0, lz = z - z0;
        if (lx < 0 || lx >= CHUNK || lz < 0 || lz >= CHUNK) continue;
        const edge = x === p.x0 || x === p.x1 || z === p.z0 || z === p.z1;
        const corner = (x === p.x0 || x === p.x1) && (z === p.z0 || z === p.z1);
        if (edge) data[IDX(lx, g, lz)] = B.GRAVEL;
        if (corner) {
          data[IDX(lx, g + 1, lz)] = B.LOG;
          data[IDX(lx, g + 2, lz)] = B.LOG;
        }
      }
    }
  }

  // Whitby Abbey — a dramatic, imposing GOTHIC RUIN on the East Cliff: soaring nave walls with
  // tall pointed-arch lancets, a great east window frame over the sea, broken jagged tops and
  // standing crossing-piers. Trees are cleared off the headland round it.
  stampAbbey(data, cx, cz) {
    const geo = this.geo;
    if (!geo.realWorld || !geo.data) return;
    const lm = (geo.data.landmarks || []).find(l => l.kind === 'abbey');
    if (!lm) return;
    const x0c = cx * CHUNK, z0c = cz * CHUNK;
    if (lm.x < x0c - 12 || lm.x > x0c + CHUNK + 12 || lm.z < z0c - 14 || lm.z > z0c + CHUNK + 14) return;
    const put = (wx, wy, wz, id) => { const lx = wx - x0c, lz = wz - z0c; if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id; };
    const g = Math.max(WATER_LEVEL + 1, Math.round(geo.height(lm.x, lm.z)));
    const NX0 = lm.x - 3, NX1 = lm.x + 3, Z0 = lm.z - 6, Z1 = lm.z + 6; // nave: 7 wide × 13 long, E end at Z1 (the sea)
    // precinct: clear the headland (trees + air), lay a grassed-rubble floor under the church
    for (let x = lm.x - 5; x <= lm.x + 5; x++) for (let z = lm.z - 8; z <= lm.z + 8; z++) {
      for (let y = g + 1; y <= g + 20 && y < HEIGHT; y++) put(x, y, z, B.AIR);
      if (x >= NX0 - 1 && x <= NX1 + 1 && z >= Z0 - 1 && z <= Z1 + 1) put(x, g, z, ((x * 3 + z) % 4 === 0) ? B.GRASS : B.GRAVEL);
    }
    // the two long nave walls — tall, ruined (jagged tops), with tall pointed-arch lancets
    const vk = this.era === ERA_VIKING;
    for (const wx of [NX0, NX1]) for (let z = Z0; z <= Z1; z++) {
      const top = g + (vk ? 9 : 14) - (hash2i(wx, z, this.seed ^ 0xabbe) * (vk ? 4 : 5) | 0);
      const arch = ((z - Z0) % 3 === 1);
      for (let y = g + 1; y <= top && y < HEIGHT; y++) { if (arch && y >= g + 3 && y <= g + (vk ? 6 : 9)) continue; put(wx, y, z, B.STONEBRICK); }
    }
    // the GREAT EAST WINDOW — soaring Gothic frame (1900) or burned Streoneshalh stone gable (900 AD)
    for (let x = NX0; x <= NX1; x++) for (let y = g + 1; y <= g + (vk ? 11 : 18) && y < HEIGHT; y++) {
      if (!(x > NX0 && x < NX1 && y >= g + 3 && y <= g + (vk ? 8 : 15))) put(x, y, Z1, B.STONEBRICK);
    }
    // west gable — lower, broken
    for (let x = NX0; x <= NX1; x++) { const top = g + (vk ? 6 : 8) - (hash2i(x, Z0, this.seed ^ 0xabc) * 3 | 0); for (let y = g + 1; y <= top; y++) put(x, y, Z0, B.STONEBRICK); }
    // standing crossing-piers (1900) or charred oak roof-beams + runic cairn (900 AD)
    if (vk) {
      for (const px of [lm.x - 2, lm.x + 2]) for (const pz of [lm.z - 2, lm.z + 2]) {
        for (let y = g + 1; y <= g + 5 && y < HEIGHT; y++) put(px, y, pz, B.LOG);
      }
      for (let y = g + 1; y <= g + 4 && y < HEIGHT; y++) put(lm.x, y, lm.z, B.STONEBRICK);
      put(lm.x, g + 1, lm.z - 1, B.LANTERN);
    } else {
      for (const px of [lm.x - 2, lm.x + 2]) for (const pz of [lm.z - 1, lm.z + 1]) for (let y = g + 1; y <= g + 12 && y < HEIGHT; y++) put(px, y, pz, B.STONEBRICK);
    }
  }

  // The industrial WORKS: Rosedale's calcining kilns (a long bank of arched stone kilns built into
  // the slope) and the Grosmont blast furnace (a tall stone stack with a brick chimney + cast-house).
  // Sites are found by the geography; the yard is cleared + floored.
  stampWorks(data, cx, cz) {
    const geo = this.geo;
    if (!geo.realWorld || !geo.worksSites) return;
    const x0c = cx * CHUNK, z0c = cz * CHUNK;
    const put = (wx, wy, wz, id) => { const lx = wx - x0c, lz = wz - z0c; if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id; };
    for (const s of geo.worksSites()) {
      if (s.x < x0c - 18 || s.x > x0c + CHUNK + 18 || s.z < z0c - 18 || s.z > z0c + CHUNK + 18) continue;
      const g = s.g;
      // clear + floor the yard (also clears any trees)
      for (let x = s.x - s.hw - 3; x <= s.x + s.hw + 3; x++) for (let z = s.z - s.hd - 3; z <= s.z + s.hd + 3; z++) {
        for (let y = g + 1; y <= g + 14 && y < HEIGHT; y++) put(x, y, z, B.AIR);
        put(x, g, z, B.GRAVEL);
      }
      if (this.era === ERA_VIKING) {
        // Viking Bog-Iron Bloomery Hearth: clay/cobble beehive smelting mounds + oak charcoal piles + glowing fire-pit
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          const r2 = dx * dx + dz * dz;
          if (r2 <= 4) {
            const hMound = r2 === 0 ? 4 : r2 <= 2 ? 3 : 2;
            for (let y = g + 1; y <= g + hMound && y < HEIGHT; y++) put(s.x + dx, y, s.z + dz, B.COBBLE);
          }
        }
        put(s.x, g + 1, s.z - 2, B.LANTERN); // glowing bloomery hearth mouth
        put(s.x, g + 2, s.z - 2, B.AIR);
        put(s.x, g + 4, s.z, B.TORCH);       // chimney ember glow
        // stacked oak charcoal & smith's anvil bench
        for (let dx = -3; dx <= -2; dx++) for (let dz = 2; dz <= 3; dz++) put(s.x + dx, g + 1, s.z + dz, B.LOG);
        put(s.x + 3, g + 1, s.z, B.BENCH);
      } else if (s.kind === 'kiln') {
        // a bank of calcining kilns: a tall stone face with arched draw-holes, the bank rising behind
        for (let dx = -s.hw; dx <= s.hw; dx++) {
          const wx = s.x + dx, arch = ((dx + s.hw) % 3 === 1);
          for (let y = g + 1; y <= g + 5 && y < HEIGHT; y++) { if (arch && y <= g + 3) continue; put(wx, y, s.z + s.hd, B.STONEBRICK); }
          for (let d = 0; d <= s.hd * 2; d++) put(wx, g + 1 + Math.min(d, 4), s.z + s.hd - d, B.STONE); // the filled bank, sloping up
        }
      } else if (s.kind === 'jetshop') {
        // a small jet carver's workshop: stone walls, a pitched slate roof, a window an' a bench
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          const perim = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          for (let y = g + 1; y <= g + 3; y++) put(s.x + dx, y, s.z + dz, perim ? B.COBBLE : B.AIR);
          put(s.x + dx, g + 4 + (2 - Math.abs(dz)), s.z + dz, B.SLATE); // little gable, ridge along x
        }
        put(s.x, g + 1, s.z - 2, B.AIR); put(s.x, g + 2, s.z - 2, B.AIR);                 // doorway
        put(s.x + 1, g + 2, s.z - 2, B.WINDOW); put(s.x - 1, g + 2, s.z - 2, B.WINDOW);   // shop windows
        put(s.x, g + 1, s.z + 1, B.BENCH);                                                // the carver's bench
      } else {
        // the blast furnace: a 5x5 stone stack, hollow, with a brick chimney top + a slated cast-house
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          const perim = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          for (let y = g + 1; y <= g + 11 && y < HEIGHT; y++) put(s.x + dx, y, s.z + dz, perim ? B.STONEBRICK : B.AIR);
        }
        for (let y = g + 1; y <= g + 13 && y < HEIGHT; y++) put(s.x, y, s.z, B.RBRICK); // the chimney up the middle
        for (let dx = -2; dx <= 2; dx++) for (let dz = 3; dz <= 5; dz++) { put(s.x + dx, g, s.z + dz, B.PLANKS); put(s.x + dx, g + 4, s.z + dz, B.SLATE); for (let y = g + 1; y <= g + 3; y++) if (Math.abs(dx) === 2 || dz === 5) put(s.x + dx, y, s.z + dz, B.STONEBRICK); }
      }
    }
  }

  // Farmsteads: farmhouse + barn stamped via the town building column stamper;
  // fold as a 2-high fence ring on the ground so Task-3's barrier rule pens the stock.
  // Moors-gated; the stylised world is untouched.
  stampFarm(data, cx, cz) {
    const geo = this.geo;
    if (!geo.realWorld || !geo.farmSites) return;
    const x0c = cx * CHUNK, z0c = cz * CHUNK;
    for (const f of geo.farmSites()) {
      for (const b of geo._farmBuildings(f)) {
        if (b.x1 < x0c - 1 || b.x0 > x0c + CHUNK || b.z1 < z0c - 1 || b.z0 > z0c + CHUNK) continue;
        if (b.type === 'fold') {
          // a 2-high fence ring — stock can't hop it (Task 3 barrier rule)
          for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) {
            if (x !== b.x0 && x !== b.x1 && z !== b.z0 && z !== b.z1) continue; // perimeter only
            const lx = x - x0c, lz = z - z0c;
            if (lx < 0 || lx >= CHUNK || lz < 0 || lz >= CHUNK) continue;
            const g = this.geo.height(x, z);
            data[IDX(lx, g + 1, lz)] = B.FENCE;
            data[IDX(lx, g + 2, lz)] = B.FENCE;
          }
        } else {
          // farmhouse / barn — reuse the town building column stamper
          for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) {
            const lx = x - x0c, lz = z - z0c;
            if (lx < 0 || lx >= CHUNK || lz < 0 || lz >= CHUNK) continue;
            this.stampBuildingColumn(data, lx, lz, x, z, b, b.g != null ? b.g : geo.height(x, z));
          }
        }
      }
    }
  }

  // Town dressing: a sign post + a levelled, accessible doorstep outside every place of business,
  // so folk are led to them an' can actually get in (the door's on t' -z wall).
  stampTownExtras(data, cx, cz) {
    const geo = this.geo, x0 = cx * CHUNK, z0 = cz * CHUNK;
    if (!geo.realWorld || !geo._townBuildings) return;
    const put = (wx, wy, wz, id) => { const lx = wx - x0, lz = wz - z0; if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id; };
    for (const v of geo.villages) {
      if (Math.abs(v.x - (x0 + 8)) > v.radius + 24 || Math.abs(v.z - (z0 + 8)) > v.radius + 24) continue;
      for (const b of geo._townBuildings(v)) {
        const midX = Math.floor((b.x0 + b.x1) / 2), g = b.g;
        const doorZ = b.type === 'barn' ? b.z1 : b.z0;
        const outDir = b.type === 'barn' ? 1 : -1;
        // Levelled cobble threshold outside EVERY building doorway — zero misaligned gaps at the bottom!
        for (let dx = -1; dx <= 1; dx++) for (let dd = 1; dd <= 2; dd++) {
          const sx = midX + dx, sz = doorZ + outDir * dd;
          if (geo.railInfo && geo.railInfo(sx, sz)?.d < 3.5) continue;
          put(sx, g, sz, B.COBBLE);
          for (let y = g - 1; y >= Math.max(1, g - 3); y--) {
            const lx = sx - x0, lz = sz - z0;
            if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && data[IDX(lx, y, lz)] === B.AIR) data[IDX(lx, y, lz)] = B.DIRT;
          }
          for (let y = g + 1; y <= g + 4; y++) put(sx, y, sz, B.AIR);
        }
        if (!b.biz) continue; // only places of business get a sign post + hanging board
        const sx = midX + 1, sz = b.z0 - 1;
        if (!geo.railInfo || !(geo.railInfo(sx, sz)?.d < 3.5)) {
          for (let y = g + 1; y <= g + 3; y++) put(sx, y, sz, B.LOG);
          put(sx, g + 4, sz, B.BOARD);
          put(midX, g + 4, b.z0 - 1, B.BOARD);  // a board hung out over the doorway
        }
      }
    }
  }

  stampBuildingColumn(data, lx, lz, x, z, b, g) {
    if (b.type === 'minster') return this.stampMinsterColumn(data, lx, lz, x, z, b, g);
    if (b.type === 'ruin') return this.stampRuinColumn(data, lx, lz, x, z, b, g);
    const vk = !!(b.viking || this.era === ERA_VIKING);
    const wallMat = vk
      ? (b.wall === 'log' ? B.PLANKS : B.RBRICK) // B.RBRICK is retinted as timber-framed wattle-and-daub in Viking era!
      : (b.wall === 'cobble' ? B.COBBLE : b.wall === 'stonebrick' ? B.STONEBRICK : (b.type === 'barn' ? B.PLANKS : B.STONEBRICK));
    const onPerim = x === b.x0 || x === b.x1 || z === b.z0 || z === b.z1;
    const corner = (x === b.x0 || x === b.x1) && (z === b.z0 || z === b.z1);
    const midX = Math.floor((b.x0 + b.x1) / 2);

    // clear t' inside up to t' rafters (extra headroom for crenellated church towers)
    for (let y = g + 1; y <= Math.min(HEIGHT - 1, g + 15); y++) data[IDX(lx, y, lz)] = B.AIR;
    // footings and floor (parish churches get dressed Yorkshire flagstones along the centre aisle!)
    const isParishChurch = b.type === 'chapel' && !vk && b.churchStyle === 'parish';
    data[IDX(lx, g, lz)] = onPerim
      ? (vk && corner ? B.LOG : wallMat)
      : (isParishChurch && Math.abs(x - midX) <= 1 ? B.STONEBRICK : B.PLANKS);
    for (let y = g - 1; y >= Math.max(1, g - 5); y--) {
      if (data[IDX(lx, y, lz)] === B.AIR) data[IDX(lx, y, lz)] = B.DIRT;
    }

    if (onPerim) {
      for (let y = 1; y <= b.wallH; y++) data[IDX(lx, g + y, lz)] = (vk && corner) ? B.LOG : wallMat;
      // doorway: south wall, middle (barns & parish churches get a grand wide 3-block open entrance;
      // cottages, shops, farmhouses & chapels get real 1x2 wooden doors — one block down, one block up!)
      const doorWall = b.type === 'barn' ? (z === b.z1) : (z === b.z0);
      const doorHere = doorWall && ((b.type === 'barn' || isParishChurch) ? Math.abs(x - midX) <= 1 : (x === midX));
      if (doorHere) {
        if (b.type === 'barn' || isParishChurch) {
          data[IDX(lx, g + 1, lz)] = B.AIR;
          data[IDX(lx, g + 2, lz)] = B.AIR;
          if (isParishChurch && g + 3 < HEIGHT) data[IDX(lx, g + 3, lz)] = B.AIR;
        } else {
          data[IDX(lx, g + 1, lz)] = B.WOOD_DOOR;
          data[IDX(lx, g + 2, lz)] = B.WOOD_DOOR;
        }
        // Upper lancet / fanlight window centred above church & chapel doorways
        if (b.type === 'chapel' && !vk && g + 4 < HEIGHT && b.wallH >= 5) {
          data[IDX(lx, g + 4, lz)] = B.WINDOW;
        }
      } else if (!corner && b.type !== 'barn' && (x + z) % 3 === 0) {
        data[IDX(lx, g + 2, lz)] = B.WINDOW;
        if (b.type === 'chapel' && !vk) data[IDX(lx, g + 3, lz)] = B.WINDOW; // tall arched lancet lights
      } else if (isParishChurch && corner && g + 2 < HEIGHT) {
        // Dressed ashlar plinth buttress corners on medieval parish churches
        data[IDX(lx, g + 1, lz)] = B.COBBLE;
        data[IDX(lx, g + 2, lz)] = B.COBBLE;
      }
    }

    // gabled thatch roof, ridge along x
    const rise = Math.min(z - b.z0, b.z1 - z);
    const roofY = g + b.wallH + 1 + rise;
    if (roofY < HEIGHT) {
      if ((x === b.x0 || x === b.x1) && rise > 0) {
        // stone (1900) or oak timber (Viking) gable ends up to roof line
        for (let y = g + b.wallH + 1; y < roofY && y < HEIGHT; y++) data[IDX(lx, y, lz)] = vk ? B.LOG : wallMat;
      }
      const isRidge = vk && Math.abs((z - b.z0) - (b.z1 - z)) <= 1 && rise > 0;
      data[IDX(lx, roofY, lz)] = isRidge ? B.LOG : (b.roof === 'slate' ? B.SLATE : b.roof === 'pantile' ? B.ST_RED : B.THATCH);
      // Moorstead 3.0: brick / stone chimney stack rising proudly above cottages, farms, pubs & shops
      if (!vk && b.type !== 'barn' && b.type !== 'chapel' && x === b.x1 - 1 && z === b.z1 - 1) {
        for (let cy = roofY + 1; cy <= Math.min(HEIGHT - 1, roofY + 2); cy++) data[IDX(lx, cy, lz)] = B.RBRICK;
      }
    }

    // Historically accurate 1900 North York Moors church tower or Methodist bellcote
    if (b.type === 'chapel' && !vk) {
      if (isParishChurch) {
        // Medieval Yorkshire Parish Church: square crenellated bell-tower with belfry louvres,
        // oak bell-frame beam, and corner/midpoint parapet merlons rising to g + 12!
        const bw = b.x1 - b.x0 + 1;
        const inset = bw >= 8 ? 2 : 1;
        const tx0 = b.x0 + inset, tx1 = b.x1 - inset, tz0 = b.z1 - Math.min(3, b.z1 - b.z0 - 1), tz1 = b.z1;
        if (x >= tx0 && x <= tx1 && z >= tz0 && z <= tz1) {
          const tPerim = x === tx0 || x === tx1 || z === tz0 || z === tz1;
          const tCorner = (x === tx0 || x === tx1) && (z === tz0 || z === tz1);
          const tMidX = x === Math.floor((tx0 + tx1) / 2);
          const tMidZ = z === Math.floor((tz0 + tz1) / 2);
          for (let y = g + 1; y <= g + 11 && y < HEIGHT; y++) {
            const innerArch = y <= g + 3 && !tCorner && (z === tz0 || ((x === tx0 || x === tx1) && z < tz1));
            if (!tPerim || innerArch) {
              // Keep the ground-floor sanctuary/chancel completely open & walkable; oak bell-frame at g + 10
              data[IDX(lx, y, lz)] = (!tPerim && y === g + 10 && tMidZ) ? B.LOG : B.AIR;
            } else if (!tCorner && (y === g + 9 || y === g + 10) && (tMidX || tMidZ)) {
              // Open arched belfry louvre openings on all four faces of the bell chamber
              data[IDX(lx, y, lz)] = B.AIR;
            } else {
              data[IDX(lx, y, lz)] = B.STONEBRICK;
            }
          }
          // Lead/slate flat tower deck at g + 11 inside + crenellated stone battlements at g + 12
          if (!tPerim && g + 11 < HEIGHT) data[IDX(lx, g + 11, lz)] = B.SLATE;
          if (tPerim && g + 12 < HEIGHT && (tCorner || tMidX || tMidZ)) {
            data[IDX(lx, g + 12, lz)] = B.STONEBRICK; // merlons
          }
        }
      } else {
        // 19th-Century Wesleyan / Primitive Methodist Moorland Chapel:
        // Dressed stone gable bellcote rising cleanly above the south front ridge!
        if (z === b.z0 && Math.abs(x - midX) <= 1 && roofY + 2 < HEIGHT) {
          const isBellMid = x === midX;
          data[IDX(lx, roofY + 1, lz)] = isBellMid ? B.AIR : B.STONEBRICK;
          data[IDX(lx, roofY + 2, lz)] = B.STONEBRICK; // bellcote cap arch
        }
      }
    }

    // furnishings
    const inside = !onPerim;
    if (inside) {
      const fx = x - b.x0, fz = z - b.z0;
      // guard: no lantern in t' doorway column (x===midX) at the first interior row
      // — keeps the threshold clear an' lets folk see the door is open.
      const doorFx = midX - b.x0;
      const blocksThreshold = (testFx, testFz) => testFx === doorFx && testFz <= 1;
      if (b.type === 'pub') {
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 2 && fz === 4) data[IDX(lx, g + 1, lz)] = B.BENCH;
        if (fx === 7 && fz === 1) data[IDX(lx, g + 1, lz)] = B.RANGE;
        if (fx === 5 && fz === 4) data[IDX(lx, g + 1, lz)] = B.LANTERN;
      } else if (b.type === 'farm') {
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 9 && fz === 5) data[IDX(lx, g + 1, lz)] = B.RANGE;
        if (fx === 5 && fz === 5) data[IDX(lx, g + 1, lz)] = B.BENCH;
      } else if (b.type === 'chapel') {
        const maxFx = b.x1 - b.x0 - 1, maxFz = b.z1 - b.z0 - 1;
        // Authentic enterable church/chapel interior: clear central aisle from south door to
        // north sanctuary, wooden nave pews on both sides, chancel altar/pulpit & warm lanterns!
        if (fz === maxFz && fx === doorFx) {
          data[IDX(lx, g + 1, lz)] = isParishChurch ? B.STONEBRICK : B.BOARD; // altar / preacher's pulpit
        } else if (fz === maxFz && (fx === doorFx - 1 || fx === doorFx + 1)) {
          data[IDX(lx, g + 1, lz)] = B.LANTERN; // sanctuary candles flanking the altar/pulpit
        } else if (fz === maxFz - 1 && isParishChurch && fx === doorFx + 1 && fx < maxFx) {
          data[IDX(lx, g + 1, lz)] = B.BOARD; // wooden lectern / pulpit
        } else if (fx !== doorFx && fz >= 1 && fz <= maxFz - 1 && fz % 2 === 1) {
          if (!blocksThreshold(fx, fz)) data[IDX(lx, g + 1, lz)] = B.BENCH; // rows of wooden pews
        } else if (fz === 1 && (fx === 1 || fx === maxFx) && !blocksThreshold(fx, 1)) {
          data[IDX(lx, g + 1, lz)] = B.LANTERN; // welcoming oil lanterns by the entrance
        }
      } else if (b.type === 'cottage') {
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
      } else if (b.type === 'shop') {
        // counter, light, an' a bench or range so t' shops are useful
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 2 && fz === 3) data[IDX(lx, g + 1, lz)] = ((b.x0 + b.z0) % 2 === 0) ? B.BENCH : B.RANGE;
        if (fx === 4 && fz === 1) data[IDX(lx, g + 1, lz)] = B.BOARD;
      } else if (b.type === 'museum') {
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 3 && fz === 1 && !blocksThreshold(3, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 5 && fz === 2) data[IDX(lx, g + 1, lz)] = B.BOARD;
        if (fx === 2 && fz === 4) data[IDX(lx, g + 1, lz)] = B.BOARD;
        if (fx === 6 && fz === 4) data[IDX(lx, g + 1, lz)] = B.BOARD;
      } else if (b.type === 'fishchip') {
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 3 && fz === 2) data[IDX(lx, g + 1, lz)] = B.RANGE;
        if (fx === 5 && fz === 1 && !blocksThreshold(5, 1)) data[IDX(lx, g + 1, lz)] = B.BENCH;
      } else if (b.type === 'fossilshop') {
        if (fx === 1 && fz === 1 && !blocksThreshold(1, 1)) data[IDX(lx, g + 1, lz)] = B.LANTERN;
        if (fx === 4 && fz === 2) data[IDX(lx, g + 1, lz)] = B.BENCH;
        if (fx === 2 && fz === 1) data[IDX(lx, g + 1, lz)] = B.BOARD;
      } else if (b.type === 'barn') {
        if (fx === 1 && fz === 1 && hash2i(x, z, this.seed) < 0.5) data[IDX(lx, g + 1, lz)] = B.WOOL;
        if (fx === 2 && fz === 5) data[IDX(lx, g + 1, lz)] = B.WOOL;
      }
    }
  }

  // a proper minster: tall nave, arched lights, a great square tower
  stampMinsterColumn(data, lx, lz, x, z, b, g) {
    const onPerim = x === b.x0 || x === b.x1 || z === b.z0 || z === b.z1;
    for (let y = g + 1; y <= Math.min(HEIGHT - 1, g + 16); y++) data[IDX(lx, y, lz)] = B.AIR;
    data[IDX(lx, g, lz)] = onPerim ? B.STONEBRICK : B.STONE; // flagstone floor
    for (let y = g - 1; y > g - 4 && y > 0; y--) data[IDX(lx, y, lz)] = B.DIRT;
    const midX = Math.floor((b.x0 + b.x1) / 2);
    if (onPerim) {
      for (let y = 1; y <= 6; y++) data[IDX(lx, g + y, lz)] = B.STONEBRICK;
      // great door south; tall arched lights along t' sides
      if (z === b.z1 && Math.abs(x - midX) <= 1) {
        data[IDX(lx, g + 1, lz)] = B.AIR; data[IDX(lx, g + 2, lz)] = B.AIR; data[IDX(lx, g + 3, lz)] = B.AIR;
      } else if ((x === b.x0 || x === b.x1) && (z - b.z0) % 3 === 1) {
        data[IDX(lx, g + 2, lz)] = B.WINDOW; data[IDX(lx, g + 3, lz)] = B.WINDOW; data[IDX(lx, g + 4, lz)] = B.WINDOW;
      }
    }
    // vaulted stone roof
    const rise = Math.min(Math.min(x - b.x0, b.x1 - x), 3);
    const roofY = g + 7 + rise;
    if (roofY < HEIGHT) data[IDX(lx, roofY, lz)] = B.STONEBRICK;
    if ((x === b.x0 || x === b.x1)) {
      for (let y = g + 7; y < roofY; y++) data[IDX(lx, y, lz)] = B.STONEBRICK;
    }
    // t' tower at t' north end, twelve courses an' crenellated
    const tx0 = midX - 2, tx1 = midX + 2, tz0 = b.z0, tz1 = b.z0 + 4;
    if (x >= tx0 && x <= tx1 && z >= tz0 && z <= tz1) {
      const tPerim = x === tx0 || x === tx1 || z === tz0 || z === tz1;
      for (let y = g + 1; y <= g + 12 && y < HEIGHT; y++) {
        data[IDX(lx, y, lz)] = tPerim ? B.STONEBRICK : B.AIR;
      }
      if (g + 12 < HEIGHT) data[IDX(lx, g + 12, lz)] = B.STONEBRICK;
      if (tPerim && g + 13 < HEIGHT && (x + z) % 2 === 0) data[IDX(lx, g + 13, lz)] = B.STONEBRICK;
      if (tPerim && (z === tz0 || z === tz1) && g + 9 < HEIGHT && Math.abs(x - midX) <= 1) {
        data[IDX(lx, g + 9, lz)] = B.WINDOW; // belfry lights
      }
    }
    // lanterns down t' nave
    const fz = z - b.z0;
    if (!onPerim && (x === b.x0 + 2 || x === b.x1 - 2) && fz > 5 && fz % 6 === 0) {
      data[IDX(lx, g + 1, lz)] = B.LANTERN;
    }
  }

  // a broken abbey arch for Rosedale
  stampRuinColumn(data, lx, lz, x, z, b, g) {
    for (let y = g + 1; y <= Math.min(HEIGHT - 1, g + 9); y++) data[IDX(lx, y, lz)] = B.AIR;
    data[IDX(lx, g, lz)] = B.GRAVEL;
    const onPerim = x === b.x0 || x === b.x1 || z === b.z0 || z === b.z1;
    if (!onPerim) return;
    const hgt = 2 + (hash2i(x, z, this.seed ^ 0xa8b) * 4 | 0);
    const midZ = Math.floor((b.z0 + b.z1) / 2);
    const arch = (x === b.x0 || x === b.x1) && Math.abs(z - midZ) <= 1;
    for (let y = 1; y <= (arch ? 5 : hgt); y++) {
      if (arch && y <= 3 && Math.abs(z - midZ) === 0) continue; // t' opening
      data[IDX(lx, g + y, lz)] = B.STONEBRICK;
    }
  }

  // ---------------- landmarks ----------------
  stampLandmarks(data, cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const geo = this.geo;
    const put = (wx, wy, wz, id) => {
      const lx = wx - x0, lz = wz - z0;
      if (lx >= 0 && lx < CHUNK && lz >= 0 && lz < CHUNK && wy > 0 && wy < HEIGHT) data[IDX(lx, wy, lz)] = id;
    };

    // Real-Moors crosses: fixed at their true sites (data list), not the 96-grid —
    // adjacent crosses (Young Ralph + Fat Betty) share a cell, so iterate directly.
    if (geo.realWorld && geo.data && geo.data.landmarks) {
      for (const lm of geo.data.landmarks) {
        if (lm.kind !== 'cross') continue;
        if (lm.x < x0 - 2 || lm.x > x0 + CHUNK + 1 || lm.z < z0 - 2 || lm.z > z0 + CHUNK + 1) continue;
        const h = geo.height(lm.x, lm.z);
        if (this.era === ERA_VIKING) {
          // Carved Norse Runestone & mossy burial howe cairn
          put(lm.x, h + 1, lm.z, B.STONEBRICK);
          put(lm.x, h + 2, lm.z, B.STONEBRICK);
          put(lm.x, h + 3, lm.z, B.STONEBRICK);
          put(lm.x, h + 4, lm.z, B.STONE);
          put(lm.x + 1, h + 1, lm.z, B.COBBLE);
          put(lm.x - 1, h + 1, lm.z, B.COBBLE);
          put(lm.x, h + 1, lm.z + 1, B.LANTERN);
        } else {
          const white = (lm.params && lm.params.white) || /Betty/.test(lm.name);
          const mat = white ? B.WOOL : B.STONE;
          put(lm.x, h + 1, lm.z, B.STONE);
          put(lm.x, h + 2, lm.z, B.STONE);
          put(lm.x, h + 3, lm.z, mat);
          put(lm.x + 1, h + 3, lm.z, mat);
          put(lm.x - 1, h + 3, lm.z, mat);
          put(lm.x, h + 4, lm.z, mat);
        }
      }
    }

    // --- moor crosses (96-grid; whole cross stamped from any chunk it touches) ---
    for (let gx = Math.floor((x0 - 4) / 96); gx <= Math.floor((x0 + CHUNK + 4) / 96); gx++) {
      for (let gz = Math.floor((z0 - 4) / 96); gz <= Math.floor((z0 + CHUNK + 4) / 96); gz++) {
        const cr = geo.crossAt(gx, gz);
        if (!cr) continue;
        if (cr.x < x0 - 2 || cr.x > x0 + CHUNK + 1 || cr.z < z0 - 2 || cr.z > z0 + CHUNK + 1) continue;
        const h = geo.height(cr.x, cr.z);
        const mat = cr.fatBetty ? B.WOOL : B.STONE;
        put(cr.x, h + 1, cr.z, B.STONE);
        put(cr.x, h + 2, cr.z, B.STONE);
        put(cr.x, h + 3, cr.z, mat);
        put(cr.x + 1, h + 3, cr.z, mat);
        put(cr.x - 1, h + 3, cr.z, mat);
        put(cr.x, h + 4, cr.z, mat);
      }
    }

    // --- the Wainstones: a craggy jumble on t' ridge ---
    if (Math.abs(WAINSTONES.x - (x0 + 8)) < 30 && Math.abs(WAINSTONES.z - (z0 + 8)) < 30) {
      for (let lz = 0; lz < CHUNK; lz++) for (let lx = 0; lx < CHUNK; lx++) {
        const x = x0 + lx, z = z0 + lz;
        const r = Math.hypot(x - WAINSTONES.x, z - WAINSTONES.z);
        if (r > WAINSTONES.r) continue;
        const hr = hash2i(x, z, this.seed ^ 0x3a17);
        if (hr < 0.3) {
          const h = geo.height(x, z);
          const ph = 1 + ((hr * 14) | 0) % 4 + (r < 4 ? 2 : 0);
          for (let y = 1; y <= ph && h + y < HEIGHT; y++) put(x, h + y, z, B.STONE);
        }
      }
    }

    // --- Rosedale ironstone kilns: a bank o' stone arches ---
    {
      const k = KILNS;
      if (k.x >= x0 - 20 && k.x < x0 + CHUNK + 20 && k.z >= z0 - 8 && k.z < z0 + CHUNK + 8) {
        const g = geo.height(k.x, k.z);
        for (let i = 0; i < 3; i++) {
          const ax = k.x - 7 + i * 5; // each arch 4 wide, 1 gap
          for (let dx = 0; dx <= 3; dx++) for (let dz = 0; dz <= 2; dz++) {
            for (let y = 1; y <= 5; y++) {
              const solidFront = dz === 0 && (dx === 0 || dx === 3 || y >= 4);
              const isBack = dz === 2;
              const isSide = false;
              if (dz === 1 && y <= 3 && dx >= 1 && dx <= 2) {
                put(ax + dx, g + y, k.z + dz, B.AIR); // t' chamber
              } else if (solidFront || isBack || dz === 1) {
                put(ax + dx, g + y, k.z + dz, B.STONEBRICK);
              }
            }
            put(ax + dx, g + 6, k.z + dz, B.STONEBRICK); // capping course
          }
          // glowing ember left in t' middle kiln
          if (i === 1) put(ax + 1, g + 1, k.z + 1, B.LANTERN);
        }
      }
    }

    // --- t' abbey ruin on t' cliff top ---
    {
      const ab = geo.abbeySite();
      if (ab.x >= x0 - 24 && ab.x < x0 + CHUNK + 24 && ab.z >= z0 - 12 && ab.z < z0 + CHUNK + 12) {
        const g = geo.height(ab.x, ab.z);
        const rng = mulberry32(this.seed ^ 0xabbe);
        // every wall stands on a made footing: stone filled frae t' slope up
        // to t' abbey floor, so nowt floats where t' cliff falls away
        const found = (x, z) => {
          for (let y = Math.max(1, geo.height(x, z)); y <= g; y++) put(x, y, z, B.STONEBRICK);
        };
        // nave: two long walls wi' arched gaps, crumbling toward t' west
        for (let dx = 0; dx < 20; dx++) {
          for (const dz of [0, 7]) {
            const x = ab.x + dx, z = ab.z + dz;
            found(x, z);
            const crumble = hash2i(x, z, this.seed ^ 0xabb1);
            let wh = dx > 14 ? 7 : Math.floor(2 + crumble * 6);
            if (dx > 14) wh = 7; // east end stands proud
            for (let y = 1; y <= wh; y++) {
              // arched openings every 4 blocks
              const arch = (dx % 4 === 1 || dx % 4 === 2) && y <= 3 && dx < 18;
              if (!arch) put(x, g + y, z, B.STONEBRICK);
            }
          }
        }
        // east end wall wi' t' great window hole
        for (let dz = 0; dz <= 7; dz++) {
          found(ab.x + 19, ab.z + dz);
          for (let y = 1; y <= 8; y++) {
            const window = dz >= 2 && dz <= 5 && y >= 3 && y <= 6;
            if (!window) put(ab.x + 19, g + y, ab.z + dz, B.STONEBRICK);
          }
        }
        // scattered pillar stumps in t' nave
        for (let i = 0; i < 5; i++) {
          const px = ab.x + 2 + ((rng() * 16) | 0), pz = ab.z + 2 + ((rng() * 4) | 0);
          const ph = 1 + ((rng() * 3) | 0);
          found(px, pz);
          for (let y = 1; y <= ph; y++) put(px, g + y, pz, B.STONEBRICK);
        }
        // holy water font — a stone basin wi' a glimmer o' light
        const font = geo.abbeyFont();
        found(font.x, font.z);
        put(font.x, g, font.z, B.STONEBRICK);
        put(font.x, g + 1, font.z, B.STONEBRICK);
        put(font.x, g + 2, font.z, B.LANTERN);
      }
    }

    // --- Whitby pier: planks out into t' harbour ---
    {
      const pier = geo.pierHead();
      const wv = geo.villages.find(v => v.name === 'Whitby');
      if (wv && pier.x >= x0 - 20 && pier.x < x0 + CHUNK + 20 && pier.z >= z0 - 20 && pier.z < z0 + CHUNK + 20) {
        const pg = geo.height(pier.x, pier.z);
        for (let i = 0; i < 14; i++) {
          const px = pier.x - i, pz = pier.z;
          const h = geo.height(px, pz);
          for (let dx = -1; dx <= 1; dx++) {
            put(px + dx, h, pz, B.PLANKS);
            if (i % 3 === 0 && dx === 0) put(px, h + 1, pz, B.LOG);
          }
        }
        put(pier.x, pg + 1, pier.z, B.LANTERN);
      }
    }
  }

  stampTree(data, lx, base, lz, th, fruit = false, wx = lx, wz = lz) {
    const canopy = fruit ? B.ORCHARD_LEAVES : B.LEAVES;
    const put = (x, y, z, id, keep) => {
      if (x < 0 || x >= CHUNK || z < 0 || z >= CHUNK || y < 1 || y >= HEIGHT) return;
      const i = IDX(x, y, z);
      if (keep && data[i] !== B.AIR) return;
      data[i] = id;
    };
    const isGround = (x, y, z) => {
      if (x < 0 || x >= CHUNK || z < 0 || z >= CHUNK || y < 1 || y >= HEIGHT) return false;
      const id = data[IDX(x, y, z)];
      return id === B.GRASS || id === B.DIRT || id === B.STONE || id === B.MOOR_GRASS || id === B.PEAT;
    };

    // World-seeded species variation (100% deterministic across chunk boundaries!)
    const hVar = hash2i(wx, wz, this.seed ^ 0x517e);
    const isSlender = !fruit && hVar > 0.66; // ~34% graceful Yorkshire dale ash/birch, ~66% broad oak
    const trH = fruit ? Math.max(3, th) : isSlender ? Math.max(5, th + 2) : Math.max(4, th + 1);

    // 1. Sturdy main trunk
    for (let y = 0; y < trH; y++) put(lx, base + y, lz, B.LOG);

    // Subtle buttress root flare on grand oaks (strictly when solid ground sits beneath)
    if (!fruit && !isSlender && trH >= 5) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let i = 0; i < 4; i++) {
        const [dx, dz] = dirs[i];
        if (hash2i(wx + dx * 3, wz + dz * 3, this.seed ^ 0x5183) < 0.38 && isGround(lx + dx, base - 1, lz + dz)) {
          put(lx + dx, base, lz + dz, B.LOG, true);
        }
      }
    }

    // 2. Interior wooden branch forks supporting the canopy (visible from below)
    const branchDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const bStart = Math.floor(hVar * 4) & 3;
    if (!isSlender && trH >= 4) {
      const nBoughs = fruit ? 2 : (trH >= 5 ? 4 : 3);
      for (let i = 0; i < nBoughs; i++) {
        const [dx, dz] = branchDirs[(bStart + i) & 3];
        const by = base + trH - 2 + (i & 1);
        put(lx + dx, by, lz + dz, B.LOG, true);
        // Secondary upward branch elbow on grand oaks
        if (!fruit && trH >= 5 && i < 2) {
          put(lx + dx, by + 1, lz + dz, B.LOG, true);
        }
      }
    } else if (isSlender) {
      for (let i = 0; i < 2; i++) {
        const [dx, dz] = branchDirs[(bStart + i * 2) & 3];
        put(lx + dx, base + trH - 2, lz + dz, B.LOG, true);
      }
    }

    // 3. Strictly 6-connected multi-tiered organic canopy (mathematically zero floating blobs!)
    // Every outer cell is placed ONLY adjoining an unconditionally placed inner core block.
    const topY = base + trH;
    if (isSlender) {
      // Graceful taller dale ash/birch: layered oval crown (-2..+2)
      for (let dy = -2; dy <= 1; dy++) {
        const broad = dy === -1 || dy === 0;
        // Solid inner 3x3 cross (always connected to trunk / centre)
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dz === 0 && dy < 0) continue;
          if (!broad && Math.abs(dx) === 1 && Math.abs(dz) === 1 && hash3i(wx + dx, topY + dy, wz + dz, 71) < 0.45) continue;
          put(lx + dx, topY + dy, lz + dz, canopy, true);
        }
        // Cardinal outer fronds on the broad mid tiers (always touching solid inner +-1)
        if (broad) {
          for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
            if (hash3i(wx + dx, topY + dy, wz + dz, 83) < 0.65) {
              put(lx + dx, topY + dy, lz + dz, canopy, true);
            }
          }
        }
      }
      // Solid connected sunlit spire
      put(lx, topY + 2, lz, canopy, true);
    } else {
      // Broad spreading Yorkshire Oak / Orchard crown
      // Lower bough skirt (dy = -1) and full mid-crown (dy = 0)
      for (let dy = -1; dy <= 0; dy++) {
        // Solid 3x3 inner core around trunk & branch forks
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dz === 0 && dy < 0) continue;
          put(lx + dx, topY + dy, lz + dz, canopy, true);
        }
        // Rounded radius-2 outer ring: cardinal arms always attached to inner 3x3,
        // diagonal shoulders attached to inner (dx,dz) and cardinal neighbours
        for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
          put(lx + dx, topY + dy, lz + dz, canopy, true);
          // Optional gnarled 3-block bough reach on grand oaks (strictly attached to +-2!)
          if (!fruit && dy === 0 && trH >= 5 && hash3i(wx + dx, topY, wz + dz, 107) < 0.45) {
            put(lx + (dx > 0 ? 3 : dx < 0 ? -3 : 0), topY, lz + (dz > 0 ? 3 : dz < 0 ? -3 : 0), canopy, true);
          }
        }
        for (const [dx, dz] of [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2]]) {
          const keepProb = dy === 0 ? 0.72 : 0.48;
          if (hash3i(wx + dx, topY + dy, wz + dz, 77) < keepProb) {
            put(lx + dx, topY + dy, lz + dz, canopy, true);
          }
        }
      }
      // Upper rounded dome (dy = +1): solid + cross, soft diagonal shoulders
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        put(lx + dx, topY + 1, lz + dz, canopy, true);
      }
      for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        if (hash3i(wx + dx, topY + 1, wz + dz, 91) < 0.68) {
          put(lx + dx, topY + 1, lz + dz, canopy, true);
        }
      }
      // Connected sunlit crown cap (dy = +2): centre always present, optional cardinal tuft touching centre
      put(lx, topY + 2, lz, canopy, true);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (hash3i(wx + dx, topY + 2, wz + dz, 113) < 0.35) {
          put(lx + dx, topY + 2, lz + dz, canopy, true);
        }
      }
    }
  }

  // a boulder/cluster/tor sat on t' ground at (lx,lz). Seeded frae t' world
  // co-ords so it stamps t' same frae whichever chunk catches it.
  stampBoulder(data, lx, base, lz, size, x, z) {
    const rng = mulberry32(((x * 73856093) ^ (z * 19349663) ^ this.seed) | 0);
    const put = (px, py, pz, id) => {
      if (px < 0 || px >= CHUNK || pz < 0 || pz >= CHUNK || py < 1 || py >= HEIGHT) return;
      const cur = data[IDX(px, py, pz)];
      // rest on t' surface — fill air or low plants, never gouge solid ground
      if (cur === B.AIR || (BLOCKS[cur] && BLOCKS[cur].kind === 'cutout')) data[IDX(px, py, pz)] = id;
    };
    if (size === 1) {
      put(lx, base + 1, lz, B.STONE);
      if (rng() < 0.4) put(lx, base + 2, lz, B.COBBLE);
    } else if (size === 2) {
      const ry = 1 + ((rng() * 2) | 0);
      for (let dy = 1; dy <= ry + 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const t = (dx * dx) / 1.3 + (dz * dz) / 1.3 + ((dy - 1) / (ry + 0.5)) ** 2;
          if (t < 1 && rng() < 0.85) put(lx + dx, base + dy, lz + dz, rng() < 0.5 ? B.STONE : B.COBBLE);
        }
      }
    } else {
      // a proper gritstone tor — stacked an' weathered, taperin' toward t' top
      const ry = 3 + ((rng() * 3) | 0);
      for (let dy = 1; dy <= ry; dy++) {
        const rad = 2 - (dy / ry) * 1.6;
        const r2 = (rad + 0.4) ** 2;
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          if (dx * dx + dz * dz <= r2 && rng() < 0.9) {
            put(lx + dx, base + dy, lz + dz, (dy > ry - 2 && rng() < 0.5) ? B.COBBLE : B.STONE);
          }
        }
      }
      put(lx, base + ry + 1, lz, B.STONE); // a capstone
    }
  }

  // Authentic Victorian Monkey Puzzle (Araucaria araucana):
  // Tall straight bare lower trunk rising into distinct spaced horizontal spoked
  // bough whorls with curving upturned candelabra tips and a rounded umbrella dome.
  // 100% 6-connected — zero random holes and zero floating blocks.
  stampMonkeyPuzzle(data, lx, base, lz, th, wx = lx, wz = lz) {
    const put = (px, py, pz, id, keep) => {
      if (px < 0 || px >= CHUNK || pz < 0 || pz >= CHUNK || py < 1 || py >= HEIGHT) return;
      const i = IDX(px, py, pz);
      if (keep && data[i] !== B.AIR) return;
      data[i] = id;
    };
    const L = B.MONKEY_LEAVES;
    const h = Math.max(9, th);
    // 1. Tall straight bare lower trunk
    for (let y = 0; y < h; y++) put(lx, base + y, lz, B.LOG);

    // Helper: stamp one strictly 6-connected spoked horizontal whorl with upturned arm tips
    const stampWhorl = (wy, reach, diagArms, upturn) => {
      // Cardinal spokes straight out from trunk (reach 2 or 3)
      for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let r = 1; r <= reach; r++) {
          put(lx + sx * r, wy, lz + sz * r, L, true);
        }
        // Classic upturned Araucaria tip sitting directly on top of the spoke end
        if (upturn) put(lx + sx * reach, wy + 1, lz + sz * reach, L, true);
      }
      // Diagonal boughs stepped strictly via orthogonal inner collar (6-connected!)
      if (diagArms) {
        for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          put(lx + dx, wy, lz + dz, L, true);
          if (reach >= 3) {
            // Extend wide lower diagonal bough out to (2,1) & (2,2) with upturned tip
            put(lx + dx * 2, wy, lz + dz, L, true);
            put(lx + dx, wy, lz + dz * 2, L, true);
            put(lx + dx * 2, wy, lz + dz * 2, L, true);
            if (upturn) put(lx + dx * 2, wy + 1, lz + dz * 2, L, true);
          } else if (reach === 2 && upturn) {
            put(lx + dx, wy + 1, lz + dz, L, true);
          }
        }
      }
    };

    // 2. Spaced architectural tiers up the upper 60% of the trunk (clear sky gaps between whorls!)
    const firstWhorl = base + Math.max(4, Math.floor(h * 0.42));
    const topY = base + h;
    let tier = 0;
    for (let wy = firstWhorl; wy <= topY - 3; wy += 3) {
      const f = (wy - firstWhorl) / Math.max(1, (topY - 3) - firstWhorl);
      const reach = tier === 0 ? 3 : (f < 0.65 ? 2 : 2);
      const diag = (tier % 2 === 0) || reach >= 3;
      stampWhorl(wy, reach, diag, true);
      tier++;
    }

    // 3. Signature broad flat-domed Araucaria umbrella crown capping the trunk top
    const crownBase = topY - 1;
    // Lower umbrella rim (radius 2 cardinal + diagonal collar)
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (dx === 0 && dz === 0) continue;
      put(lx + dx, crownBase, lz + dz, L, true);
    }
    for (const [sx, sz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      put(lx + sx, crownBase, lz + sz, L, true);
      put(lx + sx, crownBase + 1, lz + sz, L, true); // curving rim
    }
    // Solid umbrella canopy deck right atop trunk
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      put(lx + dx, topY, lz + dz, L, true);
    }
    // Rounded sunlit dome crest (strictly 6-connected to deck below)
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      put(lx + dx, topY + 1, lz + dz, L, true);
    }
  }

  // ---------------- scattered ruins (as before, rarer) ----------------
  stampStructures(data, cx, cz) {
    const r = hash2i(cx, cz, this.seed ^ 0x57c);
    const rng = mulberry32((this.seed ^ (cx * 73856093) ^ (cz * 19349663)) | 0);
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const midH = this.geo.height(x0 + 8, z0 + 8);
    if (midH <= WATER_LEVEL + 1 || this.geo.bogginess(x0 + 8, z0 + 8) > 0.4) return;
    if (this.geo.inVillage(x0 + 8, z0 + 8, 24)) return;
    if (this.geo.coastT(x0 + 8, z0 + 8) > 0) return;

    if (r < 0.008) this.stampFarmhouse(data, rng, x0, z0);
    else if (r < 0.016 && midH >= 33) this.stampStoneCircle(data, rng, x0, z0);
    else if (r < 0.026) this.stampQuarry(data, rng, x0, z0);
  }

  stampFarmhouse(data, rng, x0, z0) {
    const w = 9, d = 7, fx = 3, fz = 4;
    const floor = this.geo.height(x0 + fx + 4, z0 + fz + 3);
    if (floor + 6 >= HEIGHT) return;
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
      for (let y = floor + 1; y < floor + 7; y++) data[IDX(fx + dx, y, fz + dz)] = B.AIR;
      data[IDX(fx + dx, floor, fz + dz)] = (dx === 0 || dz === 0 || dx === w - 1 || dz === d - 1) ? B.STONEBRICK : B.PLANKS;
      for (let y = floor - 1; y > floor - 4 && y > 0; y--) {
        if (data[IDX(fx + dx, y, fz + dz)] === B.AIR) data[IDX(fx + dx, y, fz + dz)] = B.DIRT;
      }
    }
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
      const edge = dx === 0 || dz === 0 || dx === w - 1 || dz === d - 1;
      if (!edge) continue;
      const corner = (dx === 0 || dx === w - 1) && (dz === 0 || dz === d - 1);
      if (dz === 0 && (dx === 4 || dx === 5)) continue;
      let wh = corner ? 3 : 1 + ((rng() * 3) | 0);
      for (let y = 1; y <= wh; y++) data[IDX(fx + dx, floor + y, fz + dz)] = B.STONEBRICK;
      if (wh === 3 && rng() < 0.4) data[IDX(fx + dx, floor + 4, fz + dz)] = B.THATCH;
    }
    data[IDX(fx + 2, floor + 1, fz + 2)] = B.BENCH;
    data[IDX(fx + w - 3, floor + 1, fz + d - 3)] = B.LANTERN;
    if (rng() < 0.6) data[IDX(fx + w - 3, floor + 1, fz + 2)] = B.RANGE;
  }

  stampStoneCircle(data, rng, x0, z0) {
    const cxl = 8, czl = 8, rad = 5;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const px = cxl + Math.round(Math.cos(a) * rad);
      const pz = czl + Math.round(Math.sin(a) * rad);
      if (px < 1 || px > 14 || pz < 1 || pz > 14) continue;
      const h = this.geo.height(x0 + px, z0 + pz);
      const ph = 2 + ((rng() * 2) | 0);
      for (let y = 1; y <= ph; y++) {
        if (h + y < HEIGHT) data[IDX(px, h + y, pz)] = B.STONE;
      }
    }
  }

  stampQuarry(data, rng, x0, z0) {
    const fx = 5, fz = 5, size = 6;
    const top = this.geo.height(x0 + fx + 3, z0 + fz + 3);
    if (top <= WATER_LEVEL + 2) return;
    for (let dx = 0; dx < size; dx++) for (let dz = 0; dz < size; dz++) {
      const ring = Math.min(dx, dz, size - 1 - dx, size - 1 - dz);
      const depth = 1 + ring * 2;
      for (let y = top; y > top - depth && y > 2; y--) {
        data[IDX(fx + dx, y, fz + dz)] = B.AIR;
        data[IDX(fx + dx, y + 1, fz + dz)] = B.AIR;
      }
      const fy = Math.max(3, top - depth);
      if (ring >= 2 && rng() < 0.5) data[IDX(fx + dx, fy, fz + dz)] = B.COAL_ORE;
    }
    for (let y = top + 1; y <= top + 3; y++) {
      data[IDX(fx, y, fz)] = B.LOG;
      data[IDX(fx + size - 1, y, fz + size - 1)] = B.LOG;
    }
    for (let dx = 0; dx < size; dx++) data[IDX(fx + dx, top + 4, fz + dx)] = B.PLANKS;
  }

  // Wake up on t' edge of Moorstead green.
  findSpawn() {
    const v = this.geo.village;
    return { x: v.x + 0.5, y: v.ground + 2.2, z: v.z - 6 + 0.5 };
  }

  // Shared moor: folk wake spread across t' villages.
  findSpawnAt(idx) {
    const vs = this.geo.villages;
    const v = vs[((idx % vs.length) + vs.length) % vs.length];
    return { x: v.x + 0.5, y: v.ground + 2.2, z: v.z - 4 + 0.5, village: v.name };
  }
}
