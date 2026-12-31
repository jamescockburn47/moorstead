// Blocks built from small boxes instead of one full cube (tables, chairs, food on a plate).
// A block's `model(at)` returns boxes; `at(dx, dz)` is the block beside it, so shapes can join up.
// Shared by the terrain mesher, vehicles and the Build menu icons, so all three always match.
//
// A box is [x0, y0, z0, x1, y1, z1, swatch?]. A swatch (0..15) picks one flat colour out of the
// block's tile, painted as a 4×4 grid; without one the box is cut from the tile as if from a full cube.

export const MODEL_FACES = [
  { dir: [-1, 0, 0], corners: [[0, 1, 0], [0, 0, 0], [0, 1, 1], [0, 0, 1]], uv: (x, y, z) => [z, y] },
  { dir: [1, 0, 0], corners: [[1, 1, 1], [1, 0, 1], [1, 1, 0], [1, 0, 0]], uv: (x, y, z) => [1 - z, y] },
  { dir: [0, -1, 0], corners: [[1, 0, 1], [0, 0, 1], [1, 0, 0], [0, 0, 0]], uv: (x, y, z) => [x, 1 - z] },
  { dir: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [0, 1, 0], [1, 1, 0]], uv: (x, y, z) => [1 - x, z] },
  { dir: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [1, 1, 0], [0, 1, 0]], uv: (x, y, z) => [1 - x, y] },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], uv: (x, y, z) => [x, y] },
];

const wrap = n => n < 0 || n > 1 ? n - Math.floor(n) : n; // a box may reach past its own cell

// Calls emit(faceIndex, corners, box) with corners as [x, y, z, u, v] inside the cell.
// Faces nobody can see are left out: on the floor, or where two joined blocks meet.
export function modelQuads(id, model, at, emit) {
  for (const box of model(at)) {
    for (let f = 0; f < 6; f++) {
      const { dir, corners, uv } = MODEL_FACES[f];
      if (f === 2 && box[1] === 0) continue;
      if ((dir[0] || dir[2]) && box[dir[0] > 0 ? 3 : dir[0] < 0 ? 0 : dir[2] > 0 ? 5 : 2] === (dir[0] + dir[2] > 0 ? 1 : 0)
        && at(dir[0], dir[2]) === id) continue;
      const swatch = box[6];
      emit(f, corners.map(c => {
        const x = box[c[0] * 3], y = box[1 + c[1] * 3], z = box[2 + c[2] * 3];
        const [u, v] = swatch == null ? uv(x, y, z).map(wrap) : [(swatch % 4 + .5) / 4, 1 - ((swatch >> 2) + .5) / 4];
        return [x, y, z, u, v];
      }), box);
    }
  }
}
