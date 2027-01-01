// Table, chair and food (IDs 241..246, atlas tiles 161..166): data rows, shapes and art.
// Sitting down and eating live in dining.js. Shapes are drawn by the shared src/blockModel.js.
import { isOpaque } from '../defs.js';

export const TABLE_ID = 241;
export const CHAIR_ID = 242;
const WAYS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

// Where a chair faces: the table beside it, a table across a one-block gap, away from a wall, or south.
// `tucked` is true when the table is right beside it, so the chair slides partly underneath.
export function chairPose(at) {
  for (const [x, z] of WAYS) if (at(x, z) === TABLE_ID) return { x, z, tucked: true };
  for (const [x, z] of WAYS) if (at(x * 2, z * 2) === TABLE_ID && !isOpaque(at(x, z))) return { x, z, tucked: false };
  for (const [x, z] of WAYS) if (isOpaque(at(-x, -z)) && !isOpaque(at(x, z))) return { x, z, tucked: false };
  return { x: 0, z: 1, tucked: false };
}

const LEG = .12, TOP = .88;
// Tables side by side share one top. A leg stands only at a corner where the joined table ends.
export function tableBoxes(at) {
  const boxes = [[0, TOP, 0, 1, 1, 1]];
  const joined = (x, z) => at(x, z) === TABLE_ID;
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    if (joined(x, 0) || joined(0, z)) continue;
    const x0 = x < 0 ? 0 : 1 - LEG, z0 = z < 0 ? 0 : 1 - LEG;
    boxes.push([x0, 0, z0, x0 + LEG, TOP, z0 + LEG]);
  }
  return boxes;
}

// Drawn facing south (+z). Tucking slides the seat .19 under the table top: clear of the table's
// legs, of its top (the back stays outside), and of chairs on the table's other sides.
export const TUCK = .39, SEAT = .5;
const CHAIR = [
  [.22, SEAT - .08, .16, .78, SEAT, .8], // seat
  [.22, SEAT, .16, .29, 1.2, .24], [.71, SEAT, .16, .78, 1.2, .24], // back posts
  [.29, 1.02, .17, .71, 1.16, .23], [.29, .74, .17, .71, .86, .23], // back rails
  ...[[.22, .16], [.7, .16], [.22, .72], [.7, .72]].map(([x, z]) => [x, 0, z, x + .08, SEAT - .08, z + .08]),
];
export function chairBoxes(at) {
  const pose = chairPose(at), slide = pose.tucked ? TUCK : 0;
  return CHAIR.map(([x0, y0, a, x1, y1, b]) => {
    let z0 = a + slide, z1 = b + slide;
    if (pose.x + pose.z < 0) [z0, z1] = [1 - z1, 1 - z0];
    return pose.x ? [z0, y0, x0, z1, y1, x1] : [x0, y0, z0, x1, y1, z1];
  });
}

const PLATE = [[.22, 0, .22, .78, .04, .78, 0]];
const PIE = [...PLATE, [.27, .04, .27, .73, .2, .73, 1], [.24, .17, .24, .76, .23, .76, 2], [.31, .23, .31, .69, .28, .69, 3],
  [.47, .28, .38, .53, .29, .62, 4], [.38, .28, .47, .62, .285, .53, 4]];
const BREAD = [[.16, 0, .26, .84, .04, .74, 0], [.22, .04, .34, .78, .24, .66, 1], [.25, .24, .37, .75, .3, .63, 2],
  ...[.33, .47, .61].map(x => [x, .3, .4, x + .06, .31, .6, 3])];
const CAKE = [...PLATE, [.29, .04, .29, .71, .15, .71, 1], [.29, .15, .29, .71, .19, .71, 2], [.29, .19, .29, .71, .3, .71, 1],
  [.27, .3, .27, .73, .36, .73, 3], ...[[.33, .33], [.6, .33], [.33, .6], [.6, .6]].map(([x, z]) => [x, .36, z, x + .07, .42, z + .07, 4]),
  [.46, .36, .46, .54, .45, .54, 4]];
const APPLES = [[.24, 0, .24, .76, .05, .76, 0], [.2, .05, .2, .8, .14, .26, 0], [.2, .05, .74, .8, .14, .8, 0],
  [.2, .05, .26, .26, .14, .74, 0], [.74, .05, .26, .8, .14, .74, 0],
  ...[[.28, .05, .3, 1], [.52, .05, .28, 2], [.3, .05, .53, 2], [.53, .05, .53, 1], [.41, .22, .41, 1]].flatMap(([x, y, z, c]) =>
    [[x, y, z, x + .19, y + .18, z + .19, c], [x + .08, y + .18, z + .08, x + .11, y + .23, z + .11, 3]])];

const food = (id, tile, name, model, crumbs, description) => ({ id, tile, name, cat: 'table', kind: 'cutout', food: true, crumbs, model: () => model,
  description: description + ' Aim at a table and press Place, then press R to eat it.' });
export const TABLE_BLOCKS = Object.freeze([
  { id: TABLE_ID, tile: 161, name: 'Table', cat: 'table', clear: true, model: tableBoxes, description: 'Put tables side by side and they join into one long table. Food goes on top.' },
  { id: CHAIR_ID, tile: 162, name: 'Chair', cat: 'table', clear: true, model: chairBoxes, description: 'Put it next to a table and it tucks itself under. Press R to sit down facing the table.' },
  food(243, 163, 'Pie', PIE, 0xd99a45, 'A hot meat pie with a golden crust.'),
  food(244, 164, 'Bread', BREAD, 0xc98a45, 'A crusty loaf on a board.'),
  food(245, 165, 'Cake', CAKE, 0xf7c6d4, 'Sponge cake with jam, icing and cherries.'),
  food(246, 166, 'Apples', APPLES, 0xd23b2e, 'A bowl of red and green apples.'),
]);
const foods = new Map(TABLE_BLOCKS.filter(row => row.food).map(row => [row.id, row]));
export const foodById = id => foods.get(id) || null;

// Each food's colours, in the order its boxes ask for them.
const COLOURS = {
  243: [0xe9ecef, 0xb9742c, 0xe0a24a, 0xeeb960, 0x7a4216],
  244: [0x8a5a30, 0xb06a2a, 0xd08d44, 0xf0cf93],
  245: [0xe9ecef, 0xf0cd7c, 0xc4283c, 0xf9d3df, 0xd81f35],
  246: [0x8f6236, 0xd23b2e, 0x86b83a, 0x4d3218],
};
// A food's boxes with their colours, for carrying one about.
export const foodBoxes = id => foods.get(id).model().map(box => [...box.slice(0, 6), COLOURS[id][box[6]]]);
export function paintTableTile(id, { rect, dot }) {
  if (COLOURS[id]) {
    for (let i = 0; i < 16; i++) rect(i % 4 * 4, (i >> 2) * 4, 4, 4, COLOURS[id][i] ?? COLOURS[id][0]);
    return true;
  }
  if (id !== TABLE_ID && id !== CHAIR_ID) return false;
  const [wood, grain, light] = id === TABLE_ID ? [0x9a6536, 0x84532a, 0xae7743] : [0xb98247, 0xa06c38, 0xcb9659];
  rect(0, 0, 16, 16, wood);
  // Fine grain with no border, so joined tops show no seam.
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = Math.sin(y * 2.4 + Math.sin(x * Math.PI / 8) * .9);
    if (v > .75) dot(x, y, grain); else if (v < -.85) dot(x, y, light);
  }
  return true;
}
