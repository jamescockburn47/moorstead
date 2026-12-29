// Fire cages: the bars burn, and anybody touching them catches fire until a few seconds after
// they get away. The bars are ordinary shared blocks, so every browser works out for itself
// who is alight and nothing extra is sent. Being on fire looks alarming but never hurts.
import * as THREE from 'three';
import { B, isSolid } from '../defs.js';
import { isWithinMeshedView } from '../environmentFrame.js';
import { FIRE_BARS_ID } from './trap-blocks.js';

export const BURN_SECONDS = 3;
const RANGE = 28, MAX_FLAMES = 90, CHECK = .15, SCAN = .5;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const OUTER = new THREE.Color(0xff6a14), INNER = new THREE.Color(0xffe27a);

export function touchesFire(world, pos) {
  const x = Math.floor(pos.x), y = Math.floor(pos.y + .05), z = Math.floor(pos.z), hot = (...at) => world.getBlock(...at) === FIRE_BARS_ID;
  return hot(x, y - 1, z) || SIDES.some(([dx, dz]) => hot(x + dx, y, z + dz));
}

export class TrapFire {
  constructor(game) {
    this.game = game; this.alight = new Map(); this.bars = []; this.time = 0; this.checkIn = 0; this.scanIn = 0; this.crackle = 0;
    const shape = new THREE.LatheGeometry([[0, 0], [.13, .06], [.18, .17], [.14, .32], [.06, .48], [0, .66]].map(at => new THREE.Vector2(...at)), 7);
    this.mesh = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({ transparent: true, opacity: .85, depthWrite: false }), MAX_FLAMES * 2);
    this.mesh.name = 'freeplay-trap-fire'; this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false;
    for (let i = 0; i < MAX_FLAMES * 2; i++) this.mesh.setColorAt(i, i % 2 ? INNER : OUTER);
    this.spot = new THREE.Object3D(); game.scene.add(this.mesh);
  }

  get playerAlight() { return this.alight.has('me'); }

  // Everyone who could catch fire: a steady key each, where they are and how big.
  *bodies() {
    const g = this.game, p = g.player;
    yield ['me', p.pos, .9, .34]; // low flames, so they do not fill the player's own view
    for (const o of g.peers?.locations?.() || []) yield [o.pid, o, 1.8, .3];
    for (const m of g.population?.allMembers?.() || []) if (m.rig && m.pos && !m.spawner) yield [m, m.pos, m.h || 1.7, m.hw || .3];
    for (const m of g.monsters?.list || []) if (m.rig) yield [m, m.pos, m.h || 1.4, m.hw || .32];
  }

  check() {
    const g = this.game, p = g.player.pos, seen = new Set();
    for (const [key, pos, h, hw] of this.bodies()) {
      if (Math.hypot(pos.x - p.x, pos.z - p.z) > RANGE) continue;
      const wet = g.world.getBlock(Math.floor(pos.x), Math.floor(pos.y + .3), Math.floor(pos.z)) === B.WATER;
      if (wet || (key === 'me' && g.vehicles?.driving)) continue;
      const known = this.alight.get(key), until = touchesFire(g.world, pos) ? this.time + BURN_SECONDS : known?.until ?? 0;
      if (until <= this.time) continue;
      seen.add(key); this.alight.set(key, { pos, h, hw, until });
      if (!known && key === 'me') { g.ui.message('🔥 Whoosh! Thou’rt on fire! Get away from the bars, or jump in some water.'); this.whoosh(); }
    }
    const was = this.playerAlight;
    for (const key of this.alight.keys()) if (!seen.has(key)) this.alight.delete(key);
    if (was && !this.playerAlight) g.ui.message('💨 Phew! The fire has gone out.');
    g.ui.hud?.classList?.toggle('fp-burning', this.playerAlight);
  }

  whoosh() { this.game.activeBlocks?._beep(140, 620, .45, .11, 'sawtooth'); }

  // The nearest burning bars, as the open faces where flames can show.
  scan() {
    const { world, player: { pos: p } } = this.game, near = [];
    this.bars = [];
    if (!world.overrides?.size) return;
    for (const [x, y, z, id] of world.overrides.cells()) {
      if (id !== FIRE_BARS_ID) continue;
      const far = Math.hypot(x + .5 - p.x, y - p.y, z + .5 - p.z);
      if (far < RANGE && isWithinMeshedView(world, x, z, p, 0)) near.push([far, x, y, z]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, x, y, z] of near) {
      if (this.bars.length >= MAX_FLAMES) return;
      if (!isSolid(world.getBlock(x, y + 1, z))) this.bars.push([x + .5, y + 1, z + .5]);
      for (const [dx, dz] of SIDES) if (!isSolid(world.getBlock(x + dx, y, z + dz))) this.bars.push([x + .5 + dx * .56, y + .1, z + .5 + dz * .56]);
    }
  }

  update(dt) {
    const g = this.game; this.time += dt;
    if ((this.scanIn -= dt) <= 0) { this.scanIn = SCAN; this.scan(); }
    if ((this.checkIn -= dt) <= 0) { this.checkIn = CHECK; this.check(); }
    if (this.playerAlight && (this.crackle -= dt) <= 0) { this.crackle = .12 + Math.random() * .25; g.activeBlocks?._beep(900 + Math.random() * 900, 200, .04, .035, 'square'); }
    let n = 0;
    const speed = g.settings?.reducedMotion ? 2 : 11, limit = g.settings?.plain ? MAX_FLAMES / 2 : MAX_FLAMES;
    const flame = (x, y, z, size) => {
      if (n >= limit) return;
      const beat = this.time * speed + n * 2.4, tall = size * (1 + Math.sin(beat) * .28);
      for (const inner of [0, 1]) {
        this.spot.position.set(x, y, z); this.spot.rotation.set(Math.sin(beat * .7) * .14, n, Math.cos(beat * .6) * .14);
        this.spot.scale.set(size * (inner ? .55 : 1), tall * (inner ? .62 : 1), size * (inner ? .55 : 1)); this.spot.updateMatrix();
        this.mesh.setMatrixAt(n * 2 + inner, this.spot.matrix);
      }
      n++;
    };
    // People first, so a big blaze never leaves somebody out.
    for (const { pos, h, hw } of this.alight.values()) for (let i = 0; i < 7; i++) {
      const a = i * 2.4, r = i === 6 ? 0 : hw + .12;
      flame(pos.x + Math.cos(a) * r, pos.y + (i === 6 ? h : h * (i % 3) * .27), pos.z + Math.sin(a) * r, .8 + hw * .6);
    }
    for (const [x, y, z] of this.bars) flame(x, y, z, 1);
    this.mesh.count = n * 2; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = n > 0;
  }

  clear() {
    this.alight.clear(); this.bars = []; this.scanIn = this.checkIn = 0; this.mesh.count = 0; this.mesh.visible = false;
    this.game.ui?.hud?.classList?.remove('fp-burning');
  }
  dispose() { this.clear(); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
