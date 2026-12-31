// Words on sign blocks: which signs say what, drawing the nearby ones, and the writing panel (R).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isOpaque } from '../defs.js';
import { raycast } from '../physics.js';
import { softContext } from '../softCanvas.js';
import { SIGN_ID, MAX_WORDS, tidyWords, drawWords, vehicleWords } from './sign-block.js';
import { element } from './ui.js';

const PIXELS = 256, NEAR = 36, MOST = 48, REACH = 8, BESIDE = 3;
const SIDES = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]]; // each a quarter turn from the last

export class FreeplaySigns {
  constructor(game) {
    this.game = game; this.words = new Map(); this.shown = new Map();
    this.papers = new Map(); // text -> { material, uses }: signs that say the same share one picture
    this.shapes = new Map(); // which sides are open -> geometry
    this.root = new THREE.Group(); this.root.name = 'freeplay-signs'; game.scene.add(this.root);
    this.wait = 0;
  }

  apply(transfer) {
    if (transfer.snapshot || transfer.replace) this.words.clear();
    for (const [x, y, z, text] of transfer.signs || []) {
      if (text === null) this.words.delete(`${x},${y},${z}`); else this.words.set(`${x},${y},${z}`, { x, y, z, text });
    }
    this.wait = 0;
  }

  // Only the nearest signs are drawn, one small mesh each. A change of view costs nothing new.
  update(dt) {
    if ((this.wait -= dt) > 0) return;
    this.wait = .3;
    const g = this.game, p = g.player.pos, wanted = [];
    const consider = (key, text, x, y, z, more) => {
      const away = Math.hypot(x - p.x, y - p.y, z - p.z);
      if (away <= NEAR) wanted.push({ key, text, away, ...more });
    };
    for (const [key, { x, y, z, text }] of this.words) {
      if (Math.abs(x - p.x) > NEAR || Math.abs(z - p.z) > NEAR) continue;
      if (g.world.getBlock(x, y, z) !== SIGN_ID || !g.world.chunkAt(x >> 4, z >> 4)?.meshes) continue;
      consider(key, text, x, y, z, { parent: this.root, at: [x + .5, y + .5, z + .5],
        closed: ([dx, dy, dz]) => isOpaque(g.world.getBlock(x + dx, y + dy, z + dz)) });
    }
    for (const vehicle of g.vehicles?.vehicles.values() || []) {
      const parent = vehicle.signs && g.vehicles.renderer.vehicles.get(vehicle.id)?.group;
      if (parent) for (const [[x, y, z], text] of vehicleWords(vehicle)) {
        consider(`${vehicle.id}:${x},${y},${z}`, text, vehicle.pose.x, vehicle.pose.y, vehicle.pose.z, { parent, at: [x, y + .5, z],
          closed: ([dx, dy, dz]) => vehicle.cells.some(c => c[0] === x + dx && c[1] === y + dy && c[2] === z + dz && isOpaque(c[3])) });
      }
    }
    if (wanted.length > MOST) { wanted.sort((a, b) => a.away - b.away); wanted.length = MOST; }
    const keep = new Set(wanted.map(sign => sign.key));
    for (const key of [...this.shown.keys()]) if (!keep.has(key)) this.hide(key);
    for (const sign of wanted) this.show(sign);
  }

  show({ key, text, parent, at, closed }) {
    const open = SIDES.reduce((mask, side, i) => mask | (closed(side) ? 0 : 1 << i), 0), before = this.shown.get(key);
    if (before && before.text === text && before.open === open && before.mesh.parent === parent) return;
    if (before) this.hide(key);
    const mesh = new THREE.Mesh(this.shape(open), this.paper(text)); // no open side: an empty shape
    mesh.position.set(...at); mesh.renderOrder = 1; parent.add(mesh);
    this.shown.set(key, { text, open, mesh });
  }
  hide(key) {
    const { text, mesh } = this.shown.get(key), paper = this.papers.get(text);
    mesh.removeFromParent(); this.shown.delete(key);
    if (--paper.uses) return;
    paper.material.map.dispose(); paper.material.dispose(); this.papers.delete(text);
  }

  shape(open) {
    if (!this.shapes.has(open)) {
      const planes = SIDES.map((_, i) => i).filter(i => open >> i & 1)
        .map(i => new THREE.PlaneGeometry(1, 1).translate(0, 0, .506).rotateY(i * Math.PI / 2));
      this.shapes.set(open, planes.length ? mergeGeometries(planes) : new THREE.BufferGeometry());
      planes.forEach(plane => plane.dispose());
    }
    return this.shapes.get(open);
  }
  paper(text) {
    let paper = this.papers.get(text);
    if (!paper) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = PIXELS;
      const ctx = softContext(canvas); if (ctx) drawWords(ctx, PIXELS, text);
      const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      paper = { uses: 0, material: new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }) };
      this.papers.set(text, paper);
    }
    paper.uses++; return paper.material;
  }

  // The sign being looked at, or else one the player is standing in front of.
  near() {
    const g = this.game, p = g.player, eye = [p.pos.x, p.pos.y + p.eye, p.pos.z];
    if (!g.ready || g.vehicles?.driving) return null;
    const distance = (x, y, z) => Math.hypot(x + .5 - eye[0], y + .5 - eye[1], z + .5 - eye[2]);
    const isSign = (x, y, z) => g.world.getBlock(x, y, z) === SIGN_ID;
    const hit = g.actions.target();
    if (hit && isSign(hit.x, hit.y, hit.z) && distance(hit.x, hit.y, hit.z) <= REACH) return { x: hit.x, y: hit.y, z: hit.z };
    if (g.actions.selected.type === 'build') return null; // R turns the build unless aimed right at a sign
    const px = Math.floor(p.pos.x), py = Math.floor(p.pos.y), pz = Math.floor(p.pos.z), ahead = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
    let best = null;
    for (let y = py - 1; y <= py + 2; y++) for (let x = px - BESIDE; x <= px + BESIDE; x++) for (let z = pz - BESIDE; z <= pz + BESIDE; z++) {
      if (!isSign(x, y, z)) continue;
      const away = distance(x, y, z), d = [x + .5 - eye[0], y + .5 - eye[1], z + .5 - eye[2]];
      if (away > BESIDE + 1 || (best && best.away <= away) || d[0] * ahead[0] + d[2] * ahead[1] < .5 * Math.hypot(d[0], d[2])) continue;
      const seen = raycast(g.world, ...eye, ...d.map(n => n / away), away + 1, id => isOpaque(id)); // not through a wall
      if (seen && seen.x === x && seen.y === y && seen.z === z) best = { x, y, z, away };
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }
  openNear() { const at = this.near(); if (at) this.game.ui.open('sign', at); return !!at; }

  panel(parent, at) {
    if (!at) return;
    const g = this.game, form = element('form', 'fp-sign-form', null, parent);
    const label = element('label', '', 'What should it say?', form), box = element('textarea', 'fp-textarea', null, label);
    box.maxLength = MAX_WORDS; box.rows = 3; box.value = this.words.get(`${at.x},${at.y},${at.z}`)?.text || '';
    const row = element('div', 'fp-build-choices', null, form);
    element('button', 'fp-primary', 'Put it on the sign', row).type = 'submit';
    const rub = element('button', '', 'Rub it out', row); rub.type = 'button';
    const board = element('canvas', 'fp-sign-preview', null, form); board.width = board.height = PIXELS;
    board.setAttribute('aria-hidden', 'true');
    const ctx = softContext(board), redraw = () => { if (ctx) drawWords(ctx, PIXELS, tidyWords(box.value)); };
    const note = element('p', 'fp-sign-note', 'Everyone in this world can read it. Press Enter when done.', form); note.setAttribute('role', 'status');
    const save = text => {
      // Keep the panel and the typed words if the world is busy, rather than losing them.
      if (text === (this.words.get(`${at.x},${at.y},${at.z}`)?.text || '')) { g.ui.panel.close(); return; }
      if (g.world.getBlock(at.x, at.y, at.z) !== SIGN_ID) { note.textContent = 'This sign has gone.'; return; }
      if (g.send('sign', { pos: [at.x, at.y, at.z], text })) g.ui.panel.close();
      else note.textContent = 'The world is still saving. Try again in a moment.';
    };
    box.addEventListener('input', redraw);
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(tidyWords(box.value)); } });
    form.addEventListener('submit', e => { e.preventDefault(); save(tidyWords(box.value)); });
    rub.addEventListener('click', () => save(''));
    redraw(); requestAnimationFrame(() => { box.focus(); box.select(); });
  }

  stats() { return { written: this.words.size, shown: this.shown.size, pictures: this.papers.size }; }
  dispose() {
    for (const key of [...this.shown.keys()]) this.hide(key);
    for (const shape of this.shapes.values()) shape.dispose();
    this.root.removeFromParent(); this.words.clear();
  }
}
