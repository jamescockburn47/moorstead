// Reuse Moorstead's wardrobe and animal rigs (entities.js), plus custom Free Play
// age scaling (baby/child/adult/elderly), unisex hair, random clothes colours,
// daily outfit changes, 3D facial expressions, knights, and pen spawner totems.
import * as THREE from 'three';
import { makeVillager, makeSheep, makeCow, makeDog, makePony, lookFromSpec, outfitSpecFor, HAIR_TONES } from '../entities.js';
import { mulberry32, strSeed } from '../noise.js';
import { createNameplateSprite } from '../npcSpeech.js';
import { npcRoleById } from './npc-catalogue.js';
import { AGE_GROUP_BY_ID } from './npc-profile.js';
import { applyNpcExpression } from './npc-expressions.js';
import { resetDiner, wear } from './table-props.js';
import { prepareNpcLod, disposeNpcLod } from '../npcLod.js';

const ANIMALS = { sheep: makeSheep, cow: makeCow, dog: makeDog, pony: makePony };
const SPAWNER_COLORS = { sheep: 0xe8e2d4, cow: 0x7b4c2e, pony: 0x8a5430, dog: 0x3b3530 };
const RANDOM_OUTFITS = ['villager', 'farmer', 'baker', 'blacksmith', 'innkeeper', 'constable', 'station-master', 'doctor', 'gamekeeper', 'jarl', 'skald'];

function randomVividHex(rng) {
  const h = rng();
  const s = 0.35 + rng() * 0.58;
  const l = 0.24 + rng() * 0.46;
  const c = new THREE.Color().setHSL(h, s, l);
  return c.getHex();
}

function buildPenSpawner(animalKind) {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x7a5634 });
  const hayMat = new THREE.MeshLambertMaterial({ color: 0xd9b85c });
  const badgeMat = new THREE.MeshLambertMaterial({ color: SPAWNER_COLORS[animalKind] || 0xe8e2d4 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.42, 0.92), woodMat);
  base.position.y = 0.21;
  const hay = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.26, 0.76), hayMat);
  hay.position.y = 0.52;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), woodMat);
  post.position.set(0, 0.95, 0);
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.42), badgeMat);
  badge.position.set(0, 1.56, 0);
  badge.name = 'freeplay-spawner-badge';
  group.add(base, hay, post, badge);
  return { group, legs: [], badge };
}

function buildCustomSpec(role, variant, profile, outfitSeed = 0) {
  const spec = npcRoleById(role);
  const seedKey = `freeplay:${role}:${variant}:${profile?.clothesSeed || 0}:${outfitSeed}`;
  const rng = mulberry32(strSeed(seedKey));
  const baseWardrobe = outfitSeed > 0
    ? RANDOM_OUTFITS[Math.floor(rng() * RANDOM_OUTFITS.length)]
    : (spec?.wardrobe || ['farmer', 'fishwife', 'miner', 'shepherd'][Number(variant) % 4 || 0]);

  const out = outfitSpecFor(baseWardrobe, `freeplay:${role}:${variant}`);
  const ageGroup = profile?.ageGroup || (role === 'child' ? 'child' : 'adult');
  const ageMeta = AGE_GROUP_BY_ID.get(ageGroup) || AGE_GROUP_BY_ID.get('adult');

  // Age scaling (baby/child/adult/elderly)
  out.scale = ageMeta.scale * (0.96 + rng() * 0.08);
  if (ageGroup === 'baby') out.width = 1.12;
  else if (ageGroup === 'elderly') out.width = 0.94;

  // Unisex hair: exact same hair pool & styles for boys and girls!
  const hairRng = mulberry32(strSeed(`hair:${variant}:${profile?.clothesSeed || 0}`));
  const hairStyle = Number.isInteger(profile?.hairStyle) ? profile.hairStyle : Math.floor(hairRng() * 4);
  if (ageGroup === 'elderly') {
    out.hair = hairRng() < 0.75 ? 0xd6d2ca : 0xa8a49c;
  } else {
    out.hair = HAIR_TONES[Math.floor(hairRng() * HAIR_TONES.length)];
  }
  out.curls = hairStyle === 1 || hairStyle === 2;

  // Clothes colours are absolutely random for custom villagers (or on daily outfit change)!
  if (profile || outfitSeed > 0) {
    out.jacket = randomVividHex(rng);
    out.legs = randomVividHex(rng);
    out.extras = (out.extras || []).map(e => ({ ...e, color: randomVividHex(rng) }));
    if (spec?.knight && outfitSeed === 0) {
      out.extras = [
        { kind: 'helmet', color: 0xbec6ce },
        { kind: 'waistcoat', color: randomVividHex(rng) },
        { kind: 'scarf', color: randomVividHex(rng) },
      ];
    }
    if (ageGroup === 'baby') {
      out.extras = [{ kind: 'scarf', color: randomVividHex(rng) }];
    }
  }
  return out;
}

export class PopulationModels {
  constructor(crowd = null) {
    this.crowd = crowd; this.templates = new Map(); this.pool = new Map();
    this.geometries = new Set(); this.materials = new Set();
    this.tags = new Set();
  }

  _collectOwned(node) {
    if (node.name?.startsWith('face:')) return;
    if (node.geometry) this.geometries.add(node.geometry);
    if (node.material) this.materials.add(node.material);
    node.children.forEach(child => this._collectOwned(child));
  }

  acquire(kind, variant = 0, label = '', roleLabel = '', profile = null, outfitSeed = 0) {
    const spec = npcRoleById(kind);
    const isCustomFolk = !!(profile && !spec?.animal && !spec?.spawner);
    const key = isCustomFolk || outfitSeed > 0
      ? `custom:${kind}:${variant}:${outfitSeed}`
      : `${kind}:${variant}`;
    let rig;
    if (!isCustomFolk && outfitSeed === 0 && this.pool.get(key)?.length) {
      rig = this.pool.get(key).pop();
    } else {
      let model;
      if (spec?.spawner) {
        model = buildPenSpawner(spec.animalKind);
        this._collectOwned(model.group);
      } else if (spec?.mounted) {
        const group = new THREE.Group();
        const pony = makePony();
        const riderSpec = buildCustomSpec(kind, variant, profile, outfitSeed);
        const rider = makeVillager(lookFromSpec(riderSpec));
        rider.group.position.set(0, 0.92, -0.05);
        rider.group.name = 'freeplay-rider-body';
        rider.legs.forEach(l => { l.rotation.x = -0.38; });
        pony.legs.forEach((leg, i) => { leg.name = `freeplay-leg-${i}`; });
        if (rider.head) rider.head.name = 'freeplay-head';
        this._collectOwned(pony.group);
        group.add(pony.group, rider.group);
        model = { group, legs: pony.legs, mounted: true, head: rider.head, skinHex: riderSpec.skin };
      } else if (ANIMALS[kind]) {
        if (!this.templates.has(key)) {
          const animal = ANIMALS[kind]();
          animal.legs.forEach((leg, i) => { leg.name = `freeplay-leg-${i}`; });
          this._collectOwned(animal.group);
          this.templates.set(key, animal);
        }
        const tpl = this.templates.get(key);
        const group = tpl.group.clone(true);
        const legs = tpl.legs.map((_, i) => group.getObjectByName(`freeplay-leg-${i}`));
        model = { group, legs, animal: true };
      } else {
        const vSpec = buildCustomSpec(kind, variant, profile, outfitSeed);
        const built = makeVillager(lookFromSpec(vSpec));
        built.legs.forEach((leg, i) => { leg.name = `freeplay-leg-${i}`; });
        if (built.head) built.head.name = 'freeplay-head';
        model = { group: built.group, legs: built.legs, head: built.head, skinHex: vSpec.skin, coatHex: vSpec.jacket, scale: vSpec.scale || 1, inner: built.group.children[0] };
      }
      const group = model.group;
      const legs = model.legs || [];
      const riderBody = group.getObjectByName('freeplay-rider-body');
      const head = model.head || group.getObjectByName('freeplay-head');
      const badge = model.badge || group.getObjectByName('freeplay-spawner-badge');
      rig = {
        key, group, legs, riderBody, head, badge,
        inner: model.inner || group.children[0] || null,
        skinHex: model.skinHex || 0xd8ab8a,
        coatHex: model.coatHex || 0x5d6e7a,
        scale: model.scale || 1,
        expression: 'neutral',
        mounted: !!model.mounted,
        pooled: !isCustomFolk && outfitSeed === 0 && !spec?.spawner && !spec?.mounted,
        tag: null,
      };
    }
    if (rig.head) applyNpcExpression(rig, 'neutral');
    // A crowd draws everybody at full detail in one go, so nobody needs a far-off stand-in.
    if (this.crowd) this.crowd.adopt(rig);
    else if (!spec?.animal && !spec?.spawner) prepareNpcLod(rig, rig.coatHex || 0x5d6e7a, rig.scale || 1);
    if (label && (!spec?.animal || spec?.spawner)) {
      const tag = createNameplateSprite(label, roleLabel);
      if (tag) {
        const ageGroup = profile?.ageGroup;
        const tagY = rig.mounted ? 3.05 : spec?.spawner ? 2.2 : ageGroup === 'baby' ? 1.2 : ageGroup === 'child' || kind === 'child' ? 1.75 : 2.25;
        tag.spr.position.set(0, tagY, 0);
        rig.group.add(tag.spr);
        rig.tag = tag;
        this.tags.add(tag);
      }
    }
    return rig;
  }

  // New words on the same nameplate, for somebody who has started or finished a job.
  retag(rig, label, roleLabel) {
    const old = rig.tag, tag = old && createNameplateSprite(label, roleLabel);
    if (!tag) return;
    tag.spr.position.copy(old.spr.position); rig.group.add(tag.spr);
    old.spr.removeFromParent(); old.tex.dispose(); old.mat.dispose(); this.tags.delete(old);
    rig.tag = tag; this.tags.add(tag);
  }

  release(rig) {
    if (!rig) return;
    this.crowd?.drop(rig); resetDiner(rig); wear(rig, null); rig.badged = false;
    if (rig.tag) {
      rig.tag.spr.removeFromParent();
      rig.tag.tex.dispose(); rig.tag.mat.dispose();
      this.tags.delete(rig.tag); rig.tag = null;
    }
    rig.group.removeFromParent(); rig.group.rotation.set(0, 0, 0);
    if (rig.inner) { rig.inner.rotation.set(0, 0, 0); rig.inner.position.set(0, 0, 0); }
    rig.legs.forEach(leg => { if (leg) leg.rotation.x = 0; });
    if (rig.riderBody) rig.riderBody.position.y = 0.92;
    if (!rig.pooled) disposeNpcLod(rig);
    if (rig.pooled) {
      if (!this.pool.has(rig.key)) this.pool.set(rig.key, []);
      this.pool.get(rig.key).push(rig);
    }
  }

  dispose() {
    this.crowd?.dispose();
    for (const list of this.pool.values()) for (const rig of list) disposeNpcLod(rig);
    for (const tag of this.tags) { tag.spr.removeFromParent(); tag.tex.dispose(); tag.mat.dispose(); }
    this.tags.clear();
    this.geometries.forEach(geometry => geometry.dispose());
    this.materials.forEach(material => material.dispose());
    this.geometries.clear(); this.materials.clear(); this.templates.clear(); this.pool.clear();
  }
}
