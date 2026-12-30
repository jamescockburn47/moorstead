// Pure preview counterpart to the server's bounded, atomic building commands.
import { FREEPLAY } from './config.js';

export const MAX_BUILD_CELLS = 1024;
export const BRUSH_SIZES = Object.freeze([3, 5, 7]);
export const BUILD_SHAPES = Object.freeze([
  { id: 'line', name: 'Line', prefab: false },
  { id: 'wall', name: 'Wall', prefab: false },
  { id: 'floor', name: 'Floor', prefab: false },
  { id: 'box', name: 'Hollow box', prefab: false },
  { id: 'cylinder', name: 'Cylinder', prefab: false },
  { id: 'dome', name: 'Dome', prefab: false },
  { id: 'pyramid', name: 'Pyramid', prefab: false },
  { id: 'stairs', name: 'Stairs', prefab: false },
  { id: 'arch', name: 'Archway', prefab: false },
  { id: 'longhouse', name: 'Viking longhouse', prefab: true, dimensions: [7, 6, 11] },
  { id: 'castle', name: 'Castle keep', prefab: true, dimensions: [7, 9, 7] },
  { id: 'volcano', name: 'Lava volcano', prefab: true, dimensions: [9, 7, 9] },
  { id: 'trampoline', name: 'Bouncy arena', prefab: true, dimensions: [7, 4, 7] },
  { id: 'runering', name: 'Runestone ring', prefab: true, dimensions: [7, 4, 7] },
  { id: 'base', name: 'Space base', prefab: true, dimensions: [5, 5, 5] },
  { id: 'tower', name: 'Neon tower', prefab: true, dimensions: [5, 9, 5] },
  { id: 'bridge', name: 'Sky bridge', prefab: true, dimensions: [3, 3, 13] },
  { id: 'trench', name: 'Trench', prefab: true, dimensions: [5, 5, 9], offsetY: -4 },
  { id: 'bunker', name: 'Bunker', prefab: true, dimensions: [7, 5, 7] },
  { id: 'barricade', name: 'Sandbag barricade', prefab: true, dimensions: [7, 3, 2] },
  { id: 'watchpost', name: 'Watchpost', prefab: true, dimensions: [5, 7, 5] },
].map(row => Object.freeze({ ...row, ...(row.dimensions ? { dimensions: Object.freeze(row.dimensions) } : {}) })));

const STAIR = Object.freeze([[2, 1], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [1, 2], [1, 1]]);
const validBlock = id => Number.isInteger(id) && ((id >= 1 && id <= 62) || (id >= 200 && id <= 208) || (id >= 210 && id <= 225) || (id >= 230 && id <= 239));
const coordinate = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function buildDimensions(shape, size) {
  const info = BUILD_SHAPES.find(row => row.id === shape);
  if (!info) throw new Error('Choose a building shape.');
  if (info.prefab) {
    if (size !== undefined) throw new Error('Prefabs have a fixed size.');
    return [...info.dimensions];
  }
  if (!BRUSH_SIZES.includes(size)) throw new Error('Choose a brush size of 3, 5 or 7.');
  if (shape === 'line') return [size, 1, 1];
  if (shape === 'wall' || shape === 'arch') return [size, size, 1];
  if (shape === 'floor') return [size, 1, size];
  if (shape === 'dome') return [size, ((size + 1) >> 1) + 1, size];
  if (shape === 'pyramid') return [size, (size + 1) >> 1, size];
  return [size, size, size];
}

function brushBlock(shape, x, y, z, w, h, l, block) {
  if (shape === 'box') {
    const inside = x > 0 && x < w - 1 && y > 0 && y < h - 1 && z > 0 && z < l - 1;
    return inside ? 0 : block;
  }
  if (shape === 'cylinder') {
    const c = (w - 1) / 2;
    return (x - c) ** 2 + (z - c) ** 2 <= (c + 0.35) ** 2 ? block : 0;
  }
  if (shape === 'dome') {
    const c = (w - 1) / 2, r2 = (c + 0.35) ** 2, ri = Math.max(0, c - 0.85), xz2 = (x - c) ** 2 + (z - c) ** 2;
    if (y === 0) return xz2 <= r2 ? block : 0;
    if (z === 0 && x === c && (y === 1 || y === 2)) return 0;
    const d2 = xz2 + y * y;
    return d2 <= r2 && d2 > ri * ri ? block : 0;
  }
  if (shape === 'pyramid') return x >= y && x <= w - 1 - y && z >= y && z <= l - 1 - y ? block : 0;
  if (shape === 'stairs') return y <= z ? block : 0;
  if (shape === 'arch') return x === 0 || x === w - 1 || y === h - 1 || (y === h - 2 && (x === 1 || x === w - 2)) ? block : 0;
  return block;
}

function prefabBlock(shape, x, y, z) {
  if (shape === 'longhouse') {
    if (y === 0) return x === 3 && z >= 3 && z <= 7 ? (z === 5 ? 225 : 223) : 219;
    if (y <= 2) {
      if (x === 3 && z === 0) return 0;
      if (z === 0 && (x === 2 || x === 4)) return 218;
      if (y === 2 && (x === 0 || x === 6) && z >= 1 && z <= 9) return 220;
      return x === 0 || x === 6 || z === 0 || z === 10 ? 219 : 0;
    }
    if (y === 3) return x === 0 || x === 6 ? 221 : (z === 0 || z === 10) && x >= 1 && x <= 5 ? 219 : 0;
    if (y === 4) return x === 1 || x === 5 ? 221 : (z === 0 || z === 10) && x >= 2 && x <= 4 ? 219 : 0;
    return x === 3 ? (z === 5 ? 0 : 219) : (x === 2 || x === 4 ? 221 : 0);
  }
  if (shape === 'castle') {
    const wall = x === 0 || x === 6 || z === 0 || z === 6, corner = (x === 0 || x === 6) && (z === 0 || z === 6);
    if (y === 0) return x === 3 && z === 3 ? 222 : 19;
    if (y === 8) return wall && (corner || (x + z) % 2 === 0) ? 19 : 0;
    if (y === 7) return wall ? 19 : x === 3 && z === 3 ? 225 : 19;
    if (x === 3 && z === 0 && y <= 2) return 0;
    if (y === 4 && ((x === 0 || x === 6) && z === 3 || z === 6 && x === 3)) return 0;
    if (y === 1 && corner) return 218;
    return wall ? 19 : y === 1 && x === 3 && z === 5 ? 222 : 0;
  }
  if (shape === 'volcano') {
    const d2 = (x - 4) ** 2 + (z - 4) ** 2, outer = 4.35 - y * 0.42, inner = 1.15 + y * 0.14;
    if (y === 0) return d2 <= outer * outer ? (d2 <= 2.5 ? 223 : 224) : 0;
    if (d2 <= inner * inner) return y <= 5 ? 210 : 0;
    return d2 <= outer * outer ? (y >= 4 && (x + z + y) % 3 === 0 ? 223 : 224) : 0;
  }
  if (shape === 'trampoline') {
    const corner = (x === 0 || x === 6) && (z === 0 || z === 6), edge = x === 0 || x === 6 || z === 0 || z === 6;
    if (y === 0) return corner ? 214 : edge ? 200 : 211;
    if (y === 1) return corner ? 201 : (x === 3 && (z === 0 || z === 6)) || (z === 3 && (x === 0 || x === 6)) ? 217 : 0;
    return y === 2 ? (corner ? 202 : 0) : (corner ? 225 : 0);
  }
  if (shape === 'runering') {
    const cardinal = x === 3 && (z === 0 || z === 6) || z === 3 && (x === 0 || x === 6);
    const pillar = cardinal || (x === 1 || x === 5) && (z === 1 || z === 5);
    if (y === 0) return x === 3 && z === 3 ? 222 : pillar || (x - 3) ** 2 + (z - 3) ** 2 <= 9 ? 5 : 0;
    if (y === 1) return x === 3 && z === 3 ? 225 : pillar ? 218 : 0;
    return y === 2 ? (pillar ? 218 : 0) : (cardinal ? 225 : 0);
  }
  if (shape === 'trench') {
    if (y === 0) return 208;
    if (x === 0 || x === 4) return 207;
    return z >= 6 && y <= z - 5 ? 207 : 0;
  }
  if (shape === 'bunker') {
    if (y === 0 || y === 4) return y === 4 && x === 3 && z === 3 ? 201 : 208;
    if (x === 3 && z === 0 && y <= 2) return 0;
    const wall = x === 0 || x === 6 || z === 0 || z === 6;
    const port = (x === 0 || x === 6) && (z === 2 || z === 4)
      || z === 6 && (x === 2 || x === 4) || z === 0 && (x === 1 || x === 5);
    return wall && !(y === 2 && port) ? 208 : 0;
  }
  if (shape === 'barricade') return y === 0 || z === 0 && (y === 1 || x % 3 === 0) ? 207 : 0;
  if (shape === 'watchpost') {
    if (y === 0) return 208;
    if (y <= 4 && STAIR[y - 1][0] === x && STAIR[y - 1][1] === z) return 208;
    if (y === 4) return x === 3 && (z === 1 || z === 2) ? 0 : 208;
    if (y === 5) return x === 0 || x === 4 || z === 0 || z === 4 ? 207 : 0;
    return y < 4 && (x === 0 || x === 4) && (z === 0 || z === 4) ? 208 : 0;
  }
  if (shape === 'bridge') {
    if (y === 0) return z % 6 === 0 ? 205 : 200;
    if (x !== 0 && x !== 2) return 0;
    if (y === 1) return z % 3 === 0 ? 201 : 200;
    return z % 3 === 0 ? (z === 0 || z === 12 ? 202 : 203) : 0;
  }
  const edgeX = x === 0 || x === 4, edgeZ = z === 0 || z === 4;
  const edge = edgeX || edgeZ, flatWall = edgeX !== edgeZ;
  if (y === 0) return 205;
  if (shape === 'base') {
    if (y === 4) return edge ? 201 : x === 2 && z === 2 ? 202 : 204;
    if (x === 2 && z === 0) return y <= 2 ? 0 : 201;
    return y === 2 && flatWall ? 203 : edge ? 200 : 0;
  }
  // Eight single-block steps reach the roof. Openings preserve two-block headroom
  // through the intermediate floor and the rooftop landing.
  if (y >= 1 && y <= 8 && STAIR[y - 1][0] === x && STAIR[y - 1][1] === z) return 205;
  if (y === 8) {
    if (x === 1 && (z === 2 || z === 3)) return 0;
    return edge ? 201 : x === 2 && z === 2 ? 202 : 204;
  }
  if (x === 2 && z === 0 && y <= 2) return 0;
  if (y === 4) return edge ? 201 : x === 3 && (z === 1 || z === 2) ? 0 : 204;
  return [2, 3, 6, 7].includes(y) && flatWall ? 203 : edge ? 200 : 0;
}

// Origin is the local bottom/front/left corner (trench anchors at ground surface).
// Rotate around that voxel, not the
// bounding-box centre: +90° sends local +x towards world +z and +z towards -x.
export function buildShape(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid building command.');
  const { shape, origin, rotation, block, size } = value;
  const info = BUILD_SHAPES.find(row => row.id === shape);
  if (!info) throw new Error('Choose a building shape.');
  const allowed = ['shape', 'origin', 'rotation', 'block', ...(info.prefab ? [] : ['size'])];
  if (Object.keys(value).length !== allowed.length || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new Error('Unexpected or missing building fields.');
  }
  if (!Array.isArray(origin) || origin.length !== 3
    || !coordinate(origin[0], -FREEPLAY.worldLimit, FREEPLAY.worldLimit)
    || !coordinate(origin[1], 1, 63) || !coordinate(origin[2], -FREEPLAY.worldLimit, FREEPLAY.worldLimit)) {
    throw new Error('Choose a building origin inside the playable world.');
  }
  if (!coordinate(rotation, 0, 3)) throw new Error('Choose one of four building rotations.');
  if (!validBlock(block)) throw new Error('Choose a valid building block.');
  const [width, height, length] = buildDimensions(shape, size), rows = [];
  if (width * height * length > MAX_BUILD_CELLS) throw new Error('That building is too large.');
  for (let y = 0; y < height; y++) for (let z = 0; z < length; z++) for (let x = 0; x < width; x++) {
    const [rx, rz] = rotation === 0 ? [x, z] : rotation === 1 ? [-z, x] : rotation === 2 ? [-x, -z] : [z, -x];
    const px = origin[0] + rx, py = origin[1] + y + (info.offsetY || 0), pz = origin[2] + rz;
    if (!coordinate(px, -FREEPLAY.worldLimit, FREEPLAY.worldLimit) || !coordinate(py, 1, 63)
      || !coordinate(pz, -FREEPLAY.worldLimit, FREEPLAY.worldLimit)) throw new Error('The whole building must fit inside the world.');
    const id = info.prefab ? prefabBlock(shape, x, y, z) : brushBlock(shape, x, y, z, width, height, length, block);
    rows.push([px, py, pz, id]);
  }
  return rows;
}
