// 3D Voxel A* Pathfinder & Indoor/Outdoor House Sensing for Free Play NPCs.
// Routes villagers cleanly around walls, through wooden doors (226/227) & gates (B.GATE),
// up/down 1-block steps, into houses (under roofs), and back outside.
import { B, isSolid } from '../defs.js';
import { CONVEYOR_ID } from './conveyor.js';
import { isDoorBlock, isClosedDoor } from './doors.js';
import { TABLE_ID, CHAIR_ID } from './table-blocks.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function isPassableCell(world, x, y, z, { allowDoors = true, allowWater = false } = {}) {
  const id = world.getBlock(x, y, z);
  if (id === B.AIR) return true;
  if (allowDoors && (isDoorBlock(id) || id === B.GATE)) return true;
  if (allowWater && id === B.WATER) return true;
  return !isSolid(id);
}

export function isStandable(world, x, y, z, opts = {}) {
  if (y < 2 || y > 61) return false;
  if (typeof world.isLoaded === 'function' && !world.isLoaded(x, z)) return false;
  const below = world.getBlock(x, y - 1, z);
  if (below === B.WATER || below === B.BOG) {
    if (!opts.allowWater) return false;
  } else if (!isSolid(below) || isDoorBlock(below) || below === TABLE_ID || below === CHAIR_ID) { // nobody walks over the dinner table
    return false;
  }
  return isPassableCell(world, x, y, z, opts) && isPassableCell(world, x, y + 1, z, opts);
}

export function hasRoofAbove(world, x, y, z) {
  const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z);
  for (let dy = 2; dy <= 7; dy++) {
    const yy = by + dy;
    if (yy > 63) break;
    const id = world.getBlock(bx, yy, bz);
    if (isSolid(id) && id !== B.LEAVES && id !== B.LOG && !isDoorBlock(id)) return true;
  }
  return false;
}

function findStandY(world, x, refY, z, opts) {
  for (const dy of [0, 1, -1, 2, -2]) {
    if (isStandable(world, x, refY + dy, z, opts)) return refY + dy;
  }
  return null;
}

export function findVoxelPath(world, start, goal, { allowDoors = true, allowWater = false, maxNodes = 320 } = {}) {
  if (!world || !start || !goal) return null;
  const opts = { allowDoors, allowWater };
  const sx = Math.floor(start.x), sy0 = Math.floor(start.y + 0.1), sz = Math.floor(start.z);
  const gx = Math.floor(goal.x), gy0 = Math.floor(goal.y + 0.1), gz = Math.floor(goal.z);
  const sy = findStandY(world, sx, sy0, sz, opts) ?? sy0;
  const gy = findStandY(world, gx, gy0, gz, opts);
  if (gy == null) return null;
  if (sx === gx && sz === gz && Math.abs(sy - gy) <= 1) return [{ x: gx + 0.5, y: gy, z: gz + 0.5 }];

  const key = (x, y, z) => `${x},${y},${z}`;
  const h = (x, y, z) => Math.abs(x - gx) + Math.abs(z - gz) + Math.abs(y - gy) * 1.5;
  const startKey = key(sx, sy, sz);
  const gScore = new Map([[startKey, 0]]);
  const cameFrom = new Map();
  const closed = new Set();
  const open = [{ x: sx, y: sy, z: sz, k: startKey, f: h(sx, sy, sz) }];
  let bestNode = open[0], bestH = h(sx, sy, sz);

  let expanded = 0;
  while (open.length && expanded < maxNodes) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bestIdx].f) bestIdx = i;
    const cur = open.splice(bestIdx, 1)[0];
    if (closed.has(cur.k)) continue;
    closed.add(cur.k);
    expanded++;

    const ch = Math.abs(cur.x - gx) + Math.abs(cur.z - gz);
    if (ch < bestH) { bestH = ch; bestNode = cur; }
    if (cur.x === gx && cur.z === gz && Math.abs(cur.y - gy) <= 1) {
      bestNode = cur; break;
    }

    const curG = gScore.get(cur.k);
    for (const [dx, dz] of DIRS) {
      const nx = cur.x + dx, nz = cur.z + dz;
      if (Math.abs(nx - sx) > 26 || Math.abs(nz - sz) > 26) continue;
      let ny = null;
      for (const dy of [0, 1, -1, -2]) {
        if (dy === 1 && !isPassableCell(world, cur.x, cur.y + 2, cur.z, opts)) continue;
        if (dy < 0 && !isPassableCell(world, nx, cur.y + 1, nz, opts)) continue; // would bump their head stepping down
        if (isStandable(world, nx, cur.y + dy, nz, opts)) { ny = cur.y + dy; break; }
      }
      if (ny == null) continue;
      const nk = key(nx, ny, nz);
      if (closed.has(nk)) continue;
      const stepCost = 1 + (ny !== cur.y ? 0.35 : 0) + (isClosedDoor(world.getBlock(nx, ny, nz)) ? 0.25 : 0);
      const tg = curG + stepCost;
      if (tg < (gScore.get(nk) ?? Infinity)) {
        gScore.set(nk, tg);
        cameFrom.set(nk, cur);
        open.push({ x: nx, y: ny, z: nz, k: nk, f: tg + h(nx, ny, nz) });
      }
    }
  }

  // Reconstruct path if we reached the goal or got meaningfully closer
  if (bestH > 2 && bestNode.k === startKey) return null;
  const raw = [];
  let n = bestNode;
  while (n && n.k !== startKey) {
    raw.push({ x: n.x + 0.5, y: n.y, z: n.z + 0.5 });
    n = cameFrom.get(n.k);
  }
  raw.reverse();
  return raw.length ? raw : null;
}

export function senseNpcEnvironment(world, member, allMembers, playerPos, highlights = []) {
  const pos = member.pos || member.home;
  const bx = Math.floor(pos.x), by = Math.floor(pos.y), bz = Math.floor(pos.z);
  const hx = Math.floor(member.home.x), hz = Math.floor(member.home.z);

  const doors = [];
  let outdoorSpot = null, outdoorDist = 999;
  let conveyor = null, river = null;

  // Scan around home & current position for wooden front doors, conveyors, rivers & outdoor spots.
  // Strict rule: NO wooden door = NO house!
  const scanCenterX = Math.round((bx + hx) / 2), scanCenterZ = Math.round((bz + hz) / 2);
  for (let dx = -14; dx <= 14; dx++) {
    for (let dz = -14; dz <= 14; dz++) {
      const x = scanCenterX + dx, z = scanCenterZ + dz;
      for (let dy = -3; dy <= 3; dy++) {
        const y = Math.max(2, Math.min(60, by + dy));
        const id = world.getBlock(x, y, z);
        if (isDoorBlock(id) && !isDoorBlock(world.getBlock(x, y - 1, z))) {
          doors.push({ x: x + 0.5, y, z: z + 0.5, bx: x, by: y, bz: z, d: Math.hypot(x - bx, z - bz) });
        } else if (!conveyor && id === CONVEYOR_ID) {
          conveyor = { x: x + 0.5, y: y + 1, z: z + 0.5 };
        } else if (!river && id === B.WATER && (dx % 2 === 0 && dz % 2 === 0)) {
          river = { x: x + 0.5, y: y + 1, z: z + 0.5 };
        }
        if ((dx % 2 === 0 && dz % 2 === 0) && isStandable(world, x, y, z, { allowDoors: true })
          && !hasRoofAbove(world, x, y, z) && !isDoorBlock(id)) {
          const doDist = Math.hypot(x - bx, z - bz);
          if (doDist > 3.5 && doDist < outdoorDist) {
            outdoorDist = doDist; outdoorSpot = { x: x + 0.5, y, z: z + 0.5 };
          }
        }
      }
    }
  }

  doors.sort((a, b) => a.d - b.d);
  const door = doors[0] || null;
  const doorDist = door ? door.d : 999;

  // Only recognize a house if there is an actual wooden front door — find a roofed room spot right behind it!
  let indoorSpot = null, indoorDist = 999;
  if (door) {
    for (const d of doors.slice(0, 4)) {
      for (let rx = -6; rx <= 6; rx++) {
        for (let rz = -6; rz <= 6; rz++) {
          const x = d.bx + rx, z = d.bz + rz, y = d.by;
          if ((rx === 0 && rz === 0) || isDoorBlock(world.getBlock(x, y, z))) continue;
          if (!isStandable(world, x, y, z, { allowDoors: true }) || !hasRoofAbove(world, x, y, z)) continue;
          const distFromDoor = Math.hypot(rx, rz);
          if (distFromDoor >= 1.2 && distFromDoor < indoorDist && Math.hypot(x - bx, z - bz) > 1.2) {
            indoorDist = distFromDoor;
            indoorSpot = { x: x + 0.5, y, z: z + 0.5 };
          }
        }
      }
      if (indoorSpot) break;
    }
  }
  const indoors = !!door && doorDist <= 12 && hasRoofAbove(world, bx, by, bz);

  const friendNames = (member.profile?.friends || []).map(f => f.toLowerCase());
  const friend = allMembers.find(m => m !== member && m.rig && m.pos && !m.animal && !m.spawner
    && friendNames.some(fn => String(m.name || '').toLowerCase().includes(fn))) || null;
  const neighbour = allMembers.find(m => m !== member && m.rig && m.pos && !m.animal && !m.spawner
    && Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z) < 26) || null;
  const sheep = allMembers.find(m => m.rig && m.pos && m.role === 'sheep'
    && Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z) < 24) || null;
  const playerNear = playerPos && Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z) < 20
    ? { x: playerPos.x, y: playerPos.y, z: playerPos.z } : null;

  const places = [];
  for (const h of (Array.isArray(highlights) ? highlights : [])) {
    if (!h?.id || !h?.label || !h?.cells?.length) continue;
    const sample = String(h.cells[0]).split(',').map(Number);
    if (sample.length !== 3) continue;
    const dist = Math.hypot(sample[0] - pos.x, sample[2] - pos.z);
    if (dist <= 48) places.push({ id: h.id, label: h.label, description: h.description || '', dist, raw: h });
  }
  places.sort((a, b) => a.dist - b.dist);

  const options = [];
  if (door && !indoors && indoorSpot) options.push('go_inside_home');
  if (indoors && outdoorSpot) options.push('go_outside');
  for (const pl of places.slice(0, 3)) options.push(`visit_place:${pl.id}`);
  if (friend) options.push(`visit_friend:${friend.name}`);
  else if (neighbour) options.push(`chat_neighbour:${neighbour.name}`);
  if (member.profile?.hobby) options.push('do_hobby');
  options.push('follow_routine', 'explore_village', 'rest_here');
  if (playerNear && member.mood !== 'grumpy') options.push('greet_player');
  if (river) options.push('check_river');
  if (sheep) options.push('chase_sheep');
  if (conveyor) options.push('ride_conveyor');

  const notes = [
    indoors ? 'currently inside a house with a front door' : 'currently outside',
    door ? `house front door is ${Math.round(doorDist)}m away` : 'no house with a front door nearby',
    ...places.slice(0, 3).map(pl => `labeled place "${pl.label}" is ${Math.round(pl.dist)}m away${pl.description ? ` (${pl.description})` : ''}`),
    friend ? `friend ${friend.name} is ${Math.round(Math.hypot(friend.pos.x - pos.x, friend.pos.z - pos.z))}m away` : '',
    sheep ? 'a sheep is nearby' : '',
    conveyor ? 'a conveyor belt is nearby' : '',
    river ? 'water/river is nearby' : '',
    playerNear ? 'the village builder is nearby' : '',
  ].filter(Boolean).join('; ');

  return { indoors, door, indoorSpot, outdoorSpot, conveyor, river, friend, neighbour, sheep, playerNear, places, options, notes };
}
