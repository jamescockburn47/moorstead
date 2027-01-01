// Things villagers hold and put down at a table, and how their bodies sit. All are little
// painted boxes sharing one material.
import * as THREE from 'three';
import { SEAT, foodBoxes } from './table-blocks.js';

const HIPS = .55, SHOULDER = 1.12, ARM = .56;
const geometries = new Map();
let material = null;

// Boxes are [x0, y0, z0, x1, y1, z1, colour].
function boxGeometry(boxes) {
  const position = [], normal = [], color = [], index = [], c = new THREE.Color();
  for (const [x0, y0, z0, x1, y1, z1, hex] of boxes) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), base = position.length / 3;
    c.setHex(hex); position.push(...g.attributes.position.array); normal.push(...g.attributes.normal.array);
    for (let i = 0; i < 24; i++) color.push(c.r, c.g, c.b);
    for (const i of g.index.array) index.push(base + i);
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3)); g.setIndex(index);
  return g;
}

const CREAM = 0xf3ead6, BLUE = 0x3c6fa5, TEA = 0x8a4b20, WHITE = 0xfbf8ef, RED = 0xc4283c, INK = 0x24201f;
const card = (x, z, y, hex) => [[x - .07, y, z - .1, x + .07, y + .008, z + .1, WHITE], [x - .025, y + .008, z - .03, x + .025, y + .01, z + .03, hex]];
const SHAPES = {
  mug: () => [[-.06, 0, -.06, .06, .15, .06, CREAM], [-.062, .09, -.062, .062, .115, .062, BLUE], [-.048, .15, -.048, .048, .152, .048, TEA],
    [.06, .03, -.015, .1, .05, .015, CREAM], [.06, .1, -.015, .1, .12, .015, CREAM], [.085, .03, -.015, .1, .12, .015, CREAM]],
  pot: () => [[-.13, .02, -.13, .13, .22, .13, BLUE], [-.09, 0, -.09, .09, .26, .09, BLUE], [-.025, .26, -.025, .025, .31, .025, CREAM],
    [-.025, .1, .13, .025, .15, .22, BLUE], [-.025, .15, .19, .025, .23, .24, BLUE], [-.02, .05, -.2, .02, .2, -.17, CREAM], [-.02, .17, -.18, .02, .2, -.13, CREAM]],
  hand: () => [-.1, -.035, .035, .1].flatMap((x, i) => [[x - .045, -.02 + (i % 3 ? .02 : 0), i * .006, x + .045, .14 + (i % 3 ? .02 : 0), i * .006 + .004, i % 2 ? 0xa83a3a : 0x35618f],
    [x - .03, 0, i * .006 - .001, x + .03, .12, i * .006, WHITE]]),
  // A mattress, pillow, patchwork blanket and sleep mask, for somebody who will be lying on their back.
  bed: () => [[-.38, -.06, -.24, .38, 1.66, -.15, CREAM], [-.31, 1.16, -.2, .31, 1.62, -.06, WHITE], [-.17, 1.325, .17, .17, 1.435, .222, BLUE], [-.39, 1, -.16, .39, 1.12, .27, WHITE],
    ...[0, 1, 2, 3].flatMap(row => [0, 1, 2].map(i => [-.39 + i * .26, -.04 + row * .26, -.16, -.13 + i * .26, .22 + row * .26, .255, [RED, BLUE, 0xe0b64a, 0x5c8a4c][(row + i * 2) % 4]]))],
  morsel: () => [[-.045, -.03, -.045, .045, .04, .045, 0xd99a45]],
  ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map(i => ['card' + i, () => card(0, 0, 0, i % 2 ? RED : INK)])),
  domino: () => [[-.045, 0, -.09, .045, .035, .09, INK], [-.04, .035, -.004, .04, .037, .004, WHITE],
    ...[[-.02, -.06], [.02, -.03], [0, .045], [-.022, .065], [.022, .025]].map(([x, z]) => [x - .009, .035, z - .009, x + .009, .038, z + .009, WHITE])],
};

// 'mug', 'pot', 'hand', 'morsel', 'card0'..'card7', 'domino', or a food's block id.
export function makeProp(kind) {
  if (!geometries.has(kind)) geometries.set(kind, boxGeometry(SHAPES[kind]?.() || foodBoxes(kind).map(([x0, y0, z0, x1, y1, z1, c]) => [x0 - .5, y0, z0 - .5, x1 - .5, y1, z1 - .5, c])));
  material ||= new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometries.get(kind), material);
  mesh.name = 'table-prop'; mesh.castShadow = true;
  return mesh;
}

// What is in somebody's hands, kept on their own model so it moves and scales with them.
export function hold(rig, kind) {
  if (rig.held?.kind === kind) return rig.held?.mesh;
  rig.held?.mesh.removeFromParent(); rig.held = null;
  if (kind == null) return null;
  const mesh = makeProp(kind); (rig.inner || rig.group).add(mesh);
  rig.held = { kind, mesh };
  return mesh;
}

// Arms turn about the shoulder, though each is one box that turns about its own middle.
function arm(limb, rest, swing, inward = 0) {
  limb.rotation.x = -swing; limb.rotation.z = inward;
  limb.position.set(rest.x + Math.sin(inward) * ARM / 2, SHOULDER - Math.cos(swing) * ARM / 2, Math.sin(swing) * ARM / 2);
}

const RESTING = 1.42;
// `seat`: on a chair. `act`: what they are doing, `t` seconds in. `carry`: food they are bringing.
export function poseDiner(rig, { seat, act, t = 0, carry = null }) {
  const [left, right, a, b] = rig.legs, scale = rig.scale || 1;
  if (!b) return;
  rig.rest ||= rig.legs.map(limb => limb.position.clone());
  if (seat) {
    for (const [i, leg] of [left, right].entries()) { leg.rotation.x = -1.45; leg.position.set(rig.rest[i].x, .6, .22); }
    rig.group.position.y += SEAT - HIPS * scale + (scale < .85 ? .2 : 0); // youngsters kneel up to reach
  }
  let swings = seat ? [RESTING, RESTING] : [1.25, 1.25], inward = 0, kind = carry, at = [0, 1.08, .6], tilt = 0;
  const lift = Math.max(0, Math.sin(Math.min(1, t / .5) * Math.PI / 2));
  if (carry) swings = [1.35, 1.35];
  else if (act === 'eat') {
    const up = Math.max(0, Math.sin(t * 3.6)); // to the mouth and back
    swings[0] = RESTING + up * .55; inward = up * .45; kind = 'morsel'; at = [-.28 + up * .2, 1.07 + up * .17, .58 - up * .22];
  } else if (act === 'drink') {
    const up = Math.max(0, Math.sin(Math.min(1, t / 2.2) * Math.PI));
    swings[0] = RESTING + up * .4; inward = up * .45; kind = 'mug'; at = [-.27 + up * .2, 1.06 + up * .12, .62 - up * .26]; tilt = -up * .7;
  } else if (act === 'cheers') {
    swings[0] = RESTING + lift * .75; kind = 'mug'; at = [-.27, 1.1 + lift * .36, .64 + Math.max(0, Math.sin(t * 5)) * .06];
  } else if (act === 'pour') {
    swings[0] = RESTING + lift * .3; kind = 'pot'; at = [-.24, 1.14 + lift * .16, .62]; tilt = lift * .6;
  } else if (act === 'cards') {
    swings = [RESTING + .12, RESTING + .12]; inward = .4; kind = 'hand'; at = [0, 1.12, .58]; tilt = -.25;
  } else if (act === 'play') {
    swings[0] = RESTING + Math.sin(Math.min(1, t) * Math.PI) * .5; // put a card or a domino down
  } else if (act === 'bang') {
    const beat = Math.abs(Math.sin(t * Math.PI * 1.6)); swings = [RESTING + beat * .5, RESTING + (1 - beat) * .5];
  } else if (act === 'wave') { swings[0] = 2.7 + Math.sin(t * 9) * .18; inward = Math.sin(t * 9) * .25; }
  else if (!seat) swings = [0, 0];
  arm(a, rig.rest[2], swings[0], inward); arm(b, rig.rest[3], swings[1], act === 'cards' ? -inward : 0);
  const held = hold(rig, kind);
  if (held) { held.position.set(...at); held.rotation.set(tilt, 0, 0); held.scale.setScalar(carry ? .8 : 1); }
}

// Back to an ordinary standing body with empty hands, for walking off or for somebody else to use.
export function resetDiner(rig) {
  if (!rig) return;
  hold(rig, null);
  if (!rig.rest) return;
  rig.legs.forEach((limb, i) => { limb.position.copy(rig.rest[i]); limb.rotation.set(0, 0, 0); });
}

// What lies on the table itself. Everything goes when the party does.
export class TableTop {
  constructor(parent) { this.group = new THREE.Group(); this.group.name = 'table-top'; parent.add(this.group); this.mugs = new Map(); this.game = []; }
  mug(guest, place, y) {
    if (this.mugs.has(guest)) return;
    const { x: fx, z: fz } = place.face, mesh = makeProp('mug');
    mesh.position.set(place.x + fx * (place.seat ? .4 : .55) - fz * .3, y, place.z + fz * (place.seat ? .4 : .55) + fx * .3);
    this.group.add(mesh); this.mugs.set(guest, mesh);
  }
  hasMug(guest) { return this.mugs.has(guest); }
  show(guest, on) { const mesh = this.mugs.get(guest); if (mesh) mesh.visible = on; }
  clearMug(guest) { this.mugs.get(guest)?.removeFromParent(); this.mugs.delete(guest); }
  // The next card or domino goes down on `cell`.
  play(kind, cell) {
    const n = this.game.length, mesh = makeProp(kind === 'cards' ? 'card' + n % 8 : 'domino'), [x, y, z] = cell;
    if (kind === 'cards') { mesh.position.set(x + .5 + Math.sin(n * 2.3) * .05, y + n * .009, z + .5 + Math.cos(n * 1.7) * .05); mesh.rotation.y = n * 1.9; }
    else { const row = Math.floor(n / 4), along = row % 2 ? 3 - n % 4 : n % 4; mesh.position.set(x + .2 + along * .2, y, z + .32 + row * .17); mesh.rotation.y = Math.PI / 2; }
    this.group.add(mesh); this.game.push(mesh);
  }
  clearGame() { for (const mesh of this.game) mesh.removeFromParent(); this.game.length = 0; }
  dispose() { this.group.removeFromParent(); this.group.clear(); this.mugs.clear(); this.game.length = 0; }
}
