// Where villagers can eat: joined tables with food on, and the places around them.
// Only looks at the world, so it is the same for every table however it was built.
import { B } from '../defs.js';
import { TABLE_ID, CHAIR_ID, foodById } from './table-blocks.js';
import { seatAt } from './dining.js';
import { isStandable } from './npc-pathfind.js';

const WAYS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const MAX_CELLS = 48, STANDING = 4; // a table with few chairs still has room for this many
export const cellKey = (x, y, z) => `${x},${y},${z}`;

const onFoot = (world, x, y, z) => { for (const dy of [0, 1, -1]) if (isStandable(world, x, y + dy, z)) return { x: x + .5, y: y + dy, z: z + .5 }; return null; };

// Every table top joined to this one, or null when it is not a table.
function joined(world, x, y, z) {
  if (world.getBlock(x, y, z) !== TABLE_ID) return null;
  const cells = new Map([[cellKey(x, y, z), [x, y, z]]]);
  for (const [cx, , cz] of cells.values()) for (const [dx, dz] of WAYS) { // a Map also visits what is added on the way
    if (cells.size >= MAX_CELLS) return cells;
    const k = cellKey(cx + dx, y, cz + dz);
    if (!cells.has(k) && world.getBlock(cx + dx, y, cz + dz) === TABLE_ID) cells.set(k, [cx + dx, y, cz + dz]);
  }
  return cells;
}

// Places to eat: every chair facing this table, then standing room if there are few chairs.
// `ways` are the spots to walk to before sitting down, and to step back to afterwards.
function places(world, cells) {
  const chairs = new Map(), standing = new Map();
  for (const [x, y, z] of cells.values()) for (const [dx, dz] of WAYS) for (const far of [1, 2]) {
    const cx = x - dx * far, cz = z - dz * far;
    if (world.getBlock(cx, y, cz) !== CHAIR_ID) continue;
    const seat = seatAt(world, cx, y, cz), { face } = seat;
    if (face.x !== dx || face.z !== dz || face.tucked !== (far === 1)) continue;
    const ways = [[-dx, -dz], [-dz, dx], [dz, -dx]].map(([ax, az]) => onFoot(world, cx + ax, y, cz + az)).filter(Boolean);
    if (ways.length) chairs.set(cellKey(cx, y, cz), { key: cellKey(cx, y, cz), seat: true, x: seat.x, y, z: seat.z, face: { x: dx, z: dz }, ways });
  }
  for (const [x, y, z] of cells.values()) for (const [dx, dz] of WAYS) {
    const sx = x - dx, sz = z - dz, key = cellKey(sx, y, sz);
    if (chairs.size + standing.size >= STANDING) break;
    if (!standing.has(key) && isStandable(world, sx, y, sz)) standing.set(key, { key, seat: false, x: sx + .5 + dx * .1, y, z: sz + .5 + dz * .1, face: { x: dx, z: dz }, ways: [{ x: sx + .5, y, z: sz + .5 }] });
  }
  return new Map([...chairs, ...standing]);
}

// The tables to care about: any with food near `pos`, and any in `known` still standing.
// Each is { cells, foods: [{ x, y, z, food }], clear: [[x, y, z]], places, x, y, z }.
export function findTables(world, pos, range, known = []) {
  const seeds = [], done = new Set(), found = [];
  for (const id of [243, 244, 245, 246]) for (const [x, y, z] of world.overrides.find(id)) {
    if (Math.hypot(x - pos.x, z - pos.z) < range && Math.abs(y - pos.y) < range) seeds.push([x, y - 1, z]);
  }
  for (const table of known) seeds.push(...table.cells.values());
  for (const [x, y, z] of seeds) {
    if (done.has(cellKey(x, y, z)) || world.isLoaded && !world.isLoaded(x, z)) continue;
    const cells = joined(world, x, y, z);
    if (!cells) continue;
    const foods = [], clear = [];
    let sx = 0, sz = 0;
    for (const [k, [cx, , cz]] of cells) {
      done.add(k); sx += cx + .5; sz += cz + .5;
      const on = world.getBlock(cx, y + 1, cz), food = foodById(on);
      if (food) foods.push({ x: cx, y: y + 1, z: cz, food }); else if (on === B.AIR) clear.push([cx, y + 1, cz]);
    }
    found.push({ cells, foods, clear, places: places(world, cells), x: sx / cells.size, y, z: sz / cells.size });
  }
  return found;
}
