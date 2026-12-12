// Reuse Moorstead's wardrobe and animal rigs (including mounted horse riders & nameplates).
import * as THREE from 'three';
import { makeVillager, makeSheep, makeCow, makeDog, makePony, lookFromSpec, outfitSpecFor } from '../entities.js';
import { npcRoleById } from './npc-catalogue.js';

const ANIMALS = { sheep: makeSheep, cow: makeCow, dog: makeDog, pony: makePony };

function makeTag(name, roleLabel) {
  if (typeof document === 'undefined' || !name) return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 56;
  const ctx = c.getContext?.('2d');
  if (!ctx || !ctx.fillText) return null;
  ctx.fillStyle = 'rgba(14, 16, 13, 0.72)';
  ctx.fillRect(6, 6, c.width - 12, c.height - 12);
  ctx.fillStyle = 'rgba(223, 192, 104, 0.75)';
  ctx.fillRect(6, c.height - 9, c.width - 12, 3);
  ctx.fillStyle = '#f2ebd6';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 22), 128, 22);
  if (roleLabel) {
    ctx.fillStyle = '#dfc068';
    ctx.font = 'italic 13px Georgia, serif';
    ctx.fillText(roleLabel.slice(0, 24), 128, 41);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const spr = new THREE.Sprite(mat);
  spr.scale.set(1.55, 0.36, 1);
  spr.renderOrder = 10;
  return { spr, tex, mat };
}

export class PopulationModels {
  constructor() {
    this.templates = new Map(); this.pool = new Map();
    this.geometries = new Set(); this.materials = new Set();
    this.tags = new Set();
  }

  _collectOwned(node) {
    if (node.name?.startsWith('face:')) return;
    if (node.geometry) this.geometries.add(node.geometry);
    if (node.material) this.materials.add(node.material);
    node.children.forEach(child => this._collectOwned(child));
  }

  acquire(kind, variant = 0, label = '', roleLabel = '') {
    const spec = npcRoleById(kind);
    const key = `${kind}:${variant}`;
    let rig;
    if (this.pool.get(key)?.length) {
      rig = this.pool.get(key).pop();
    } else {
      if (!this.templates.has(key)) {
        let model;
        if (spec?.mounted) {
          const group = new THREE.Group();
          const pony = makePony();
          const rider = makeVillager(lookFromSpec(outfitSpecFor(spec.wardrobe, `freeplay:${kind}:${variant}`)));
          rider.group.position.set(0, 0.92, -0.05);
          rider.group.name = 'freeplay-rider-body';
          rider.legs.forEach(l => { l.rotation.x = -0.38; });
          pony.legs.forEach((leg, i) => { leg.name = `freeplay-leg-${i}`; });
          this._collectOwned(pony.group);
          group.add(pony.group, rider.group);
          model = { group, legs: pony.legs, mounted: true };
        } else if (ANIMALS[kind]) {
          model = ANIMALS[kind]();
          model.legs.forEach((leg, i) => { leg.name = `freeplay-leg-${i}`; });
          this._collectOwned(model.group);
        } else {
          const role = spec?.wardrobe || ['farmer', 'fishwife', 'miner', 'shepherd'][Number(variant) % 4 || 0];
          model = makeVillager(lookFromSpec(outfitSpecFor(role, `freeplay:${kind}:${variant}`)));
          model.legs.forEach((leg, i) => { leg.name = `freeplay-leg-${i}`; });
        }
        this.templates.set(key, model);
      }
      const template = this.templates.get(key), group = template.group.clone(true);
      const legs = template.legs.map((_, i) => group.getObjectByName(`freeplay-leg-${i}`));
      const riderBody = group.getObjectByName('freeplay-rider-body');
      rig = { key, group, legs, riderBody, mounted: !!template.mounted, tag: null };
    }
    if (label && !spec?.animal) {
      const tag = makeTag(label, roleLabel);
      if (tag) {
        tag.spr.position.set(0, rig.mounted ? 3.05 : kind === 'child' ? 1.75 : 2.25, 0);
        rig.group.add(tag.spr);
        rig.tag = tag;
        this.tags.add(tag);
      }
    }
    return rig;
  }

  release(rig) {
    if (rig.tag) {
      rig.tag.spr.removeFromParent();
      rig.tag.tex.dispose(); rig.tag.mat.dispose();
      this.tags.delete(rig.tag); rig.tag = null;
    }
    rig.group.removeFromParent(); rig.group.rotation.set(0, 0, 0);
    rig.legs.forEach(leg => { leg.rotation.x = 0; });
    if (rig.riderBody) rig.riderBody.position.y = 0.92;
    if (!this.pool.has(rig.key)) this.pool.set(rig.key, []);
    this.pool.get(rig.key).push(rig);
  }

  dispose() {
    for (const tag of this.tags) { tag.spr.removeFromParent(); tag.tex.dispose(); tag.mat.dispose(); }
    this.tags.clear();
    this.geometries.forEach(geometry => geometry.dispose());
    this.materials.forEach(material => material.dispose());
    this.geometries.clear(); this.materials.clear(); this.templates.clear(); this.pool.clear();
  }
}
