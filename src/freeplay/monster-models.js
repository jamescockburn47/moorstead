// Procedural monsters. Each kind's boxes are merged into a few vertex-coloured meshes shared
// by every monster of that kind, so a full night costs only a handful of draw calls each.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MONSTERS } from './monster-kinds.js';

const box = (c, p, s, r) => ({ shape: 'box', c, p, s, r }), ball = (c, p, s, r) => ({ shape: 'ball', c, p, s, r });
const tube = (c, p, s, r) => ({ shape: 'tube', c, p, s, r });
const pair = make => [make(-1), make(1)];
const WHITE = 0xfff8e0, BLACK = 0x15131a;
const BONE = 0xe9e1c9, MUD = 0x6d5a34, FUR = 0x24212b, CRUST = 0xc2853a, SHEET = 0xeef0fa;

// Feet at y=0, facing +z. `glow` parts shine in the dark; each leg swings about its hip.
const DESIGNS = {
  boggart: {
    body: [ball(MUD, [0, .6, 0], [.42, .42, .38]), ball(0x5b6b35, [0, .92, -.05], [.3, .16, .28]),
      ...pair(s => box(0x7c6a40, [s * .47, .55, .08], [.13, .5, .14], [0, 0, s * .35])),
      ...pair(s => box(0x7c6a40, [s * .42, 1, 0], [.3, .09, .12], [0, 0, s * .5])),
      box(BLACK, [0, .48, .36], [.36, .1, .06]), ...pair(s => box(WHITE, [s * .1, .5, .4], [.07, .1, .03])),
      ball(BLACK, [-.17, .78, .47], [.05, .05, .04]), ball(BLACK, [.2, .8, .46], [.035, .035, .03])],
    glow: [ball(0xfff2a0, [-.16, .76, .33], [.15, .15, .14]), ball(0xfff2a0, [.17, .8, .33], [.11, .11, .12])],
    legs: pair(s => ({ at: [s * .2, .26, 0], parts: [box(MUD, [0, -.12, .04], [.2, .26, .3])] })),
  },
  barghest: {
    body: [box(FUR, [0, .78, -.08], [.5, .5, 1.15]), box(FUR, [0, 1.02, .28], [.58, .5, .5]),
      box(FUR, [0, 1.12, .72], [.44, .4, .42]), box(0x34303f, [0, 1.03, 1.02], [.28, .22, .3]),
      ...pair(s => box(FUR, [s * .16, 1.4, .62], [.12, .24, .08], [0, 0, -s * .2])),
      box(BLACK, [0, 1.1, 1.18], [.12, .09, .05]), box(0xe07a8a, [.07, .87, 1.12], [.12, .05, .26], [.4, 0, 0]),
      ...pair(s => box(WHITE, [s * .09, .92, 1.12], [.05, .1, .05])),
      box(FUR, [0, 1.05, -.78], [.12, .12, .5], [.6, 0, 0]),
      ...[-.4, -.1, .2].map(z => box(0x403a4d, [0, 1.1, z - .1], [.1, .18, .18], [.5, 0, 0]))],
    glow: pair(s => ball(0xff4030, [s * .12, 1.2, .93], [.075, .075, .05])),
    legs: [[-1, .32], [1, .32], [1, -.5], [-1, -.5]].map(([s, z]) => ({ at: [s * .19, .6, z], parts: [box(FUR, [0, -.3, 0], [.15, .6, .17]), box(0x34303f, [0, -.55, .06], [.17, .1, .26])] })),
  },
  skeleton: {
    body: [box(BONE, [0, .98, 0], [.09, .6, .09]), ...[1.02, 1.14, 1.26].map((y, i) => box(BONE, [0, y, .02], [.34 + i * .05, .055, .22])),
      box(BONE, [0, .78, 0], [.32, .12, .18]), box(BONE, [0, 1.53, .02], [.34, .32, .32]), box(BONE, [0, 1.34, .06], [.24, .08, .24]),
      ...pair(s => box(BLACK, [s * .08, 1.55, .175], [.1, .11, .03])), box(BLACK, [0, 1.45, .18], [.05, .05, .02]),
      ...[-.08, 0, .08].map(x => box(BLACK, [x, 1.36, .185], [.02, .07, .02])),
      ...pair(s => box(BONE, [s * .27, 1.24, .2], [.07, .07, .46], [-.25, 0, 0])), ...pair(s => box(BONE, [s * .27, 1.33, .46], [.14, .05, .12])),
      box(0x6c5a45, [0, 1.71, 0], [.4, .08, .4]), box(0x55452f, [0, 1.68, .24], [.34, .04, .16])],
    glow: pair(s => ball(0x7ff0c0, [s * .08, 1.55, .19], [.03, .03, .02])),
    legs: pair(s => ({ at: [s * .11, .74, 0], parts: [box(BONE, [0, -.35, 0], [.08, .68, .08]), box(BONE, [0, -.7, .06], [.11, .07, .24])] })),
  },
  turnip: {
    body: [box(0x4b3b5c, [0, .62, 0], [.42, .7, .3]), ...pair(s => box(0x4b3b5c, [s * .34, .8, .1], [.32, .12, .14], [0, 0, s * .3])),
      ball(0xf1e6cf, [0, 1.22, 0], [.34, .3, .32]), ball(0xa460a8, [0, 1.34, 0], [.33, .22, .31]),
      ...[-.5, 0, .5].map(a => box(0x5da044, [Math.sin(a) * .16, 1.68, 0], [.08, .36, .05], [0, 0, -a]))],
    glow: [...pair(s => box(0xffb52e, [s * .13, 1.27, .3], [.1, .1, .05], [0, 0, s * .6])), box(0xffb52e, [0, 1.1, .3], [.28, .06, .05]),
      ...pair(s => box(0xffb52e, [s * .1, 1.14, .31], [.05, .06, .04]))],
    legs: pair(s => ({ at: [s * .12, .3, 0], parts: [box(0x332842, [0, -.14, .03], [.15, .3, .22])] })),
  },
  pudding: {
    body: [tube(CRUST, [0, .72, 0], [.62, .85, .62]), ball(0x6a3a18, [0, 1.12, 0], [.52, .1, .52]),
      ...Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2; return ball(i % 2 ? 0xd99a48 : 0xb87630, [Math.sin(a) * .58, 1.14, Math.cos(a) * .58], [.22, .17 + i % 3 * .04, .22]); }),
      box(0x6a3a18, [.3, .92, .52], [.12, .5, .1]), box(0x6a3a18, [-.42, .98, .4], [.1, .36, .1]),
      box(BLACK, [0, .6, .53], [.62, .24, .1]), ...[-.22, -.07, .08, .23].map(x => box(WHITE, [x, .68, .59], [.09, .1, .04])),
      ...[-.15, .02, .17].map(x => box(WHITE, [x, .53, .58], [.08, .08, .04])),
      ...pair(s => box(CRUST, [s * .74, .7, .12], [.22, .16, .36], [0, s * .4, 0])),
      ...pair(s => ball(BLACK, [s * .2, .95, .71], [.045, .05, .03]))],
    glow: pair(s => ball(0xfff6c8, [s * .2, .95, .6], [.12, .13, .1])),
    legs: pair(s => ({ at: [s * .25, .32, 0], parts: [box(0x9a6228, [0, -.16, .05], [.26, .32, .36])] })),
  },
  ghost: {
    body: [ball(SHEET, [0, 1.42, 0], [.36, .36, .34]), box(SHEET, [0, 1, 0], [.68, .75, .5]),
      ...[-.25, 0, .25].map((x, i) => box(i % 2 ? 0xdfe3f2 : SHEET, [x, .55, 0], [.22, .34 + i % 2 * .16, .44])),
      ...pair(s => box(SHEET, [s * .46, 1.12, .2], [.34, .22, .16], [0, -s * .5, s * .2])),
      ...pair(s => ball(BLACK, [s * .13, 1.46, .3], [.08, .12, .06])), ball(BLACK, [0, 1.22, .28], [.1, .13, .06]),
      ...pair(s => box(0xc99a5c, [s * .2, 1.78, 0], [.06, .22, .06])),
      box(0xd1495b, [-.52, .82, .24], [.12, .3, .1]), box(0xd1495b, [-.52, .7, .32], [.12, .1, .2]),
      box(0x3f8f7f, [.52, .8, .24], [.12, .34, .1]), box(0x3f8f7f, [.52, .66, .32], [.12, .1, .2])],
    glow: pair(s => ball(0x9fd8ff, [s * .13, 1.47, .355], [.03, .04, .02])),
    legs: [],
  },
};

export class MonsterModels {
  constructor() {
    this.shapes = { box: new THREE.BoxGeometry(1, 1, 1), ball: new THREE.SphereGeometry(1, 9, 7), tube: new THREE.CylinderGeometry(1, .72, 1, 12) };
    this.solid = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.glow = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.built = new Map();
  }

  merge(parts) {
    if (!parts.length) return null;
    const colour = new THREE.Color(), dummy = new THREE.Object3D();
    const pieces = parts.map(({ shape, c, p, s, r = [0, 0, 0] }) => {
      const piece = this.shapes[shape].clone(), n = piece.attributes.position.count, colours = new Float32Array(n * 3);
      dummy.position.set(...p); dummy.scale.set(...s); dummy.rotation.set(...r); dummy.updateMatrix();
      piece.applyMatrix4(dummy.matrix); colour.setHex(c);
      for (let i = 0; i < n; i++) colour.toArray(colours, i * 3);
      piece.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      return piece;
    });
    const merged = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    return merged;
  }

  acquire(kind) {
    const id = MONSTERS[kind].id, design = DESIGNS[id];
    if (!this.built.has(kind)) this.built.set(kind, {
      body: this.merge(design.body), glow: this.merge(design.glow),
      legs: design.legs.map(leg => ({ at: leg.at, geometry: this.merge(leg.parts) })),
    });
    const shared = this.built.get(kind), group = new THREE.Group(), inner = new THREE.Group();
    group.name = 'monster:' + id; group.add(inner);
    inner.add(new THREE.Mesh(shared.body, this.solid), new THREE.Mesh(shared.glow, this.glow));
    const legs = shared.legs.map(({ at, geometry }) => {
      const leg = new THREE.Mesh(geometry, this.solid); leg.position.set(...at); inner.add(leg); return leg;
    });
    return { group, inner, legs };
  }

  dispose() {
    for (const { body, glow, legs } of this.built.values()) for (const g of [body, glow, ...legs.map(l => l.geometry)]) g.dispose();
    for (const shape of Object.values(this.shapes)) shape.dispose();
    this.solid.dispose(); this.glow.dispose(); this.built.clear();
  }
}
