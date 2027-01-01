// Finds the room a sign belongs to, whose room it is, and where people can lie down in it.
// A room is roofed floor shut in by walls and doors. A doorway with no door in it is fine.
import { B, isSolid } from '../defs.js';
import { isDoorBlock } from './doors.js';
import { isStandable } from './npc-pathfind.js';
import { SIGN_ID } from './sign-block.js';
import { TABLE_ID } from './table-blocks.js';

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BIGGEST = 300, TALLEST = 12, MOST_GAPS = 4, MOST_BEDS = 12;
export const cellKey = (x, y, z) => `${x},${y},${z}`;
const shut = (world, x, y, z) => { const id = world.getBlock(x, y, z); return isDoorBlock(id) || id === B.GATE; };
const floorAt = (world, x, y, z) => isStandable(world, x, y, z) && !shut(world, x, y, z);

function roofed(world, x, y, z) {
  for (let up = 2; up <= TALLEST && y + up < 64; up++) { const id = world.getBlock(x, y + up, z); if (isSolid(id) && id !== B.LEAVES && id !== SIGN_ID) return true; } // a sign over the door is no roof
  return false;
}

// The room around one piece of floor. null: not a room. undefined: part of it has not loaded yet.
function explore(world, x0, y0, z0) {
  const cells = new Map([[cellKey(x0, y0, z0), [x0, y0, z0]]]), queue = [[x0, y0, z0]], doors = new Map(), gaps = new Map();
  let table = false;
  for (let i = 0; i < queue.length; i++) {
    if (queue.length > BIGGEST || gaps.size > MOST_GAPS) return { room: null, cells };
    const [x, y, z] = queue[i];
    for (const [dx, dz] of SIDES) {
      const nx = x + dx, nz = z + dz;
      if (!world.isLoaded(nx, nz)) return { room: undefined, cells };
      if (shut(world, nx, y, nz)) { doors.set(cellKey(nx, y, nz), { x: nx + .5, y, z: nz + .5 }); continue; }
      if (world.getBlock(nx, y, nz) === TABLE_ID) table = true;
      const step = [0, 1, -1].find(dy => floorAt(world, nx, y + dy, nz) && (dy < 1 || !isSolid(world.getBlock(x, y + 2, z))));
      if (step === undefined) {
        // Two blocks of wall or furniture close this side; anything less is a hole.
        if (!isSolid(world.getBlock(nx, y, nz)) && !isSolid(world.getBlock(nx, y + 1, nz))) gaps.set(cellKey(x, y, z), { x: x + .5, y, z: z + .5 });
        continue;
      }
      const ny = y + step, key = cellKey(nx, ny, nz);
      if (cells.has(key)) continue;
      if (!roofed(world, nx, ny, nz)) { gaps.set(key, { x: nx + .5, y: ny, z: nz + .5 }); continue; }
      cells.set(key, [nx, ny, nz]); queue.push([nx, ny, nz]);
    }
  }
  if (gaps.size > MOST_GAPS) return { room: null, cells };
  return { cells, room: { id: [...cells.keys()].sort()[0], cells, doors: [...doors.values(), ...gaps.values()], table } };
}

// Signs go inside, in the wall, beside or over the door, or on the roof. In a corridor the sign
// by a bedroom door means the bedroom, so the smallest room that fits wins.
export function findRoom(world, sign) {
  const seen = new Set(), found = [];
  for (let dy = 1; dy >= -5; dy--) for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    const x = sign.x + dx, y = sign.y + dy, z = sign.z + dz;
    if (!world.isLoaded(x, z)) return undefined;
    if (seen.has(cellKey(x, y, z)) || !floorAt(world, x, y, z) || !roofed(world, x, y, z)) continue;
    const { room, cells } = explore(world, x, y, z);
    if (room === undefined) return undefined;
    for (const key of cells.keys()) seen.add(key);
    if (!room) continue;
    const touches = SIDES.some(([sx, sz]) => [0, 1, 2, 3].some(down => room.cells.has(cellKey(sign.x + sx, sign.y - down, sign.z + sz))));
    const byDoor = room.doors.some(d => Math.hypot(d.x - sign.x - .5, d.z - sign.z - .5) < 2.3 && sign.y >= d.y && sign.y <= d.y + 3);
    found.push({ room, near: touches || byDoor });
  }
  const close = found.filter(f => f.near), from = close.length ? close : found;
  return from.sort((a, b) => a.room.cells.size - b.room.cells.size)[0]?.room || null;
}

// Places to lie down: two bits of floor each, by the walls first and in the doorway last.
// Cells in `taken` already have somebody in them. A cupboard too small to lie in is slept in standing up.
export function findBeds(world, room, taken = new Set()) {
  const wall = ([x, y, z]) => SIDES.filter(([dx, dz]) => isSolid(world.getBlock(x + dx, y, z + dz)) && !shut(world, x + dx, y, z + dz)).length;
  const inWay = ([x, y, z]) => room.doors.some(d => Math.abs(d.x - x - .5) + Math.abs(d.z - z - .5) < 1.1 && Math.abs(d.y - y) < 2);
  const at = ([x, y, z]) => ({ x: x + .5, y, z: z + .5 }), pairs = [], used = new Set(taken), beds = [];
  for (const cell of room.cells.values()) for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const other = room.cells.get(cellKey(cell[0] + dx, cell[1], cell[2] + dz));
    if (!other) continue;
    const a = wall(cell), b = wall(other), [head, foot] = b > a ? [other, cell] : [cell, other];
    pairs.push({ head, foot, score: a + b + Math.max(a, b) - (inWay(cell) || inWay(other) ? 20 : 0) });
  }
  pairs.sort((p, q) => q.score - p.score || p.head[0] - q.head[0] || p.head[2] - q.head[2] || p.foot[0] - q.foot[0]);
  for (const { head, foot } of pairs) {
    const keys = [cellKey(...head), cellKey(...foot)];
    if (beds.length >= MOST_BEDS || keys.some(k => used.has(k))) continue;
    keys.forEach(k => used.add(k));
    const h = at(head), f = at(foot);
    beds.push({ keys, x: (h.x + f.x) / 2, y: h.y, z: (h.z + f.z) / 2, yaw: Math.atan2(f.x - h.x, f.z - h.z), way: f, lie: true });
  }
  if (!pairs.length) for (const cell of room.cells.values()) if (!used.has(cellKey(...cell))) beds.push({ keys: [cellKey(...cell)], ...at(cell), yaw: 0, way: at(cell), lie: false });
  return beds;
}

const TITLES = new Set(['pc', 'dr', 'sir', 'mr', 'mrs', 'miss', 'ms', 'jarl', 'volva', 'skald', 'lady', 'lord', 'old', 'young', 'little', 'big', 'the', 'king', 'queen', 'captain', 'my', 'a']);
const wordsOf = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`]s\b/g, '').match(/[\p{L}\p{N}]+/gu) || [];

// Which of these villagers a sign names: "Ada's room", "ADA RAW", "Ned and Bess". With two Adas,
// a sign giving a full name means only that one.
export function namedOn(text, folk) {
  const words = wordsOf(text), said = new Set(words), line = ` ${words.join(' ')} `, hits = [];
  if (!words.length) return hits;
  for (const m of folk) {
    const all = wordsOf(m.name), name = all.filter(w => !TITLES.has(w)), first = name[0];
    if (!first || !said.has(first) && !said.has(first + 's')) continue; // "Adas room" counts too
    hits.push({ m, first, full: name.length > 1 && (line.includes(` ${name.join(' ')} `) || line.includes(` ${name.join(' ')}s `)) });
  }
  return hits.filter(h => h.full || !hits.some(o => o.full && o.first === h.first)).map(h => h.m);
}
const KEEP_OUT = /\b(keep out|stay out|no entry|do not enter|don['’]?t (come in|enter|sleep)|no (sleeping|villagers)|go away)\b/i;
export const keepsOut = text => KEEP_OUT.test(text || '');
