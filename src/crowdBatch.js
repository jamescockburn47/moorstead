// Draws a whole crowd of jointed people and animals in two calls: one for solid parts, one
// for their contact shadows. Each rig keeps its own joints (group, inner, limbs, head), so
// the animation code is unchanged. Every part is baked once at full detail onto one shared
// texture sheet, and only the joint positions are sent each frame.
import * as THREE from 'three';
import { softContext } from './softCanvas.js';

const SHEET = 1024, PAD = 2, START_VERTS = 40000, START_PARTS = 512;
const updateJoints = THREE.Object3D.prototype.updateMatrixWorld;
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();

// All the small painted textures (wool, fur, cloth, faces) side by side on one sheet.
class TextureSheet {
  constructor() {
    this.spots = new Map(); this.x = 0; this.y = 0; this.row = 0; this.texture = null; this.full = false;
    if (typeof document === 'undefined') return;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SHEET;
    this.ctx = softContext(this.canvas);
    if (!this.ctx || typeof this.ctx.drawImage !== 'function') { this.ctx = null; return; }
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
  }

  // Where a texture sits on the sheet, or null when there is no room for it.
  spot(map) {
    if (!this.ctx) return { u: 0, v: 0, w: 1, h: 1 };
    if (this.spots.has(map)) return this.spots.get(map);
    const image = map?.image, w = image ? image.width : 8, h = image ? image.height : 8;
    if (this.x + w + PAD * 2 > SHEET) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h + PAD * 2 > SHEET) return null;
    const x = this.x + PAD, y = this.y + PAD, c = this.ctx;
    if (image) {
      // Repeat the edge pixels outwards, so neighbours never bleed in.
      for (const [dx, dy] of [[-PAD, 0], [PAD, 0], [0, -PAD], [0, PAD]]) c.drawImage(image, x + dx, y + dy);
      c.drawImage(image, x, y);
    } else { c.fillStyle = '#fff'; c.fillRect(x - PAD, y - PAD, w + PAD * 2, h + PAD * 2); }
    this.x += w + PAD * 2; this.row = Math.max(this.row, h + PAD * 2);
    this.texture.needsUpdate = true;
    const spot = { u: x / SHEET, v: 1 - (y + h) / SHEET, w: w / SHEET, h: h / SHEET };
    this.spots.set(map, spot);
    return spot;
  }
}

// A BatchedMesh whose slots can be reused and whose buffers can grow (r166 has neither).
class Batch {
  constructor(parent, material, name, setUp) {
    this.parent = parent; this.material = material; this.name = name; this.setUp = setUp;
    this.mesh = null; this.shapes = new Map(); this.free = []; this.live = new Set();
    this.verts = 0; this.indices = 0;
  }

  build(needVerts, needIndices, needParts) {
    const old = this.mesh, used = new Set([...this.live].map(part => part.shape));
    for (const [key, shape] of this.shapes) if (!used.has(shape)) this.shapes.delete(key);
    let v = needVerts, i = needIndices;
    for (const shape of this.shapes.values()) { v += shape.geometry.attributes.position.count; i += shape.geometry.index.count; }
    this.maxVerts = Math.max(START_VERTS, v * 2); this.maxIndices = Math.max(START_VERTS * 3, i * 2);
    this.maxParts = Math.max(START_PARTS, (this.live.size + needParts) * 2);
    this.mesh = new THREE.BatchedMesh(this.maxParts, this.maxVerts, this.maxIndices, this.material);
    this.mesh.name = this.name; this.mesh.frustumCulled = false; this.mesh.sortObjects = false; this.mesh.perObjectFrustumCulled = false;
    this.setUp?.(this.mesh);
    this.mesh.matrixAutoUpdate = false;
    this.verts = this.indices = 0; this.free = [];
    for (const shape of this.shapes.values()) this.load(shape);
    for (const part of this.live) this.seat(part);
    if (old) {
      this.mesh.castShadow = old.castShadow; this.mesh.receiveShadow = old.receiveShadow;
      old.removeFromParent(); old.dispose();
    }
    this.parent.add(this.mesh);
  }

  load(shape) {
    shape.id = this.mesh.addGeometry(shape.geometry);
    this.verts += shape.geometry.attributes.position.count; this.indices += shape.geometry.index.count;
  }

  seat(part) {
    const slot = this.free.length ? this.free.pop() : this.mesh.addInstance(part.shape.id);
    part.slot = slot;
    this.mesh._drawInfo[slot].geometryIndex = part.shape.id;
    this.mesh.setVisibleAt(slot, part.shown = false);
    this.mesh._visibilityChanged = true;
  }

  add(key, bake, joint) {
    let shape = this.shapes.get(key);
    if (!shape) {
      shape = { geometry: bake(), id: -1 };
      const v = shape.geometry.attributes.position.count, i = shape.geometry.index.count;
      if (!this.mesh || this.verts + v > this.maxVerts || this.indices + i > this.maxIndices) this.build(v, i, 1);
      this.load(shape); this.shapes.set(key, shape);
    }
    if (!this.free.length && this.mesh._drawInfo.length >= this.maxParts) this.build(0, 0, 1);
    const part = { batch: this, joint, shape, slot: -1, shown: false };
    this.seat(part); this.live.add(part);
    return part;
  }

  remove(part) {
    this.mesh.setVisibleAt(part.slot, false);
    this.free.push(part.slot); this.live.delete(part);
  }

  show(part, on) { if (part.shown !== on) { part.shown = on; this.mesh.setVisibleAt(part.slot, on); } }
  dispose() { this.mesh?.removeFromParent(); this.mesh?.dispose(); this.mesh = null; this.shapes.clear(); this.live.clear(); }
}

const plainLambert = m => m?.isMeshLambertMaterial && !m.transparent && !m.vertexColors
  && !(m.emissiveIntensity && (m.emissive.r || m.emissive.g || m.emissive.b));

export class CrowdBatch {
  constructor(parent) {
    this.sheet = new TextureSheet();
    this.solidMaterial = new THREE.MeshLambertMaterial({ map: this.sheet.texture, vertexColors: true });
    this.solid = new Batch(parent, this.solidMaterial, 'crowd-solid');
    this.parent = parent; this.soft = null; this.rigs = new Set();
  }

  // Sort a rig's meshes under the joints that move them, then hand them to the batches.
  prepare(rig) {
    const joints = new Set([rig.group, rig.inner, rig.riderBody, rig.badge, rig.head, ...rig.legs].filter(Boolean));
    rig.group.updateMatrixWorld(true);
    const byJoint = new Map(), soft = [];
    rig.group.traverse(node => {
      if (!node.isMesh) return;
      let joint = node; while (!joints.has(joint)) joint = joint.parent;
      const matrix = new THREE.Matrix4().copy(joint.matrixWorld).invert().multiply(node.matrixWorld);
      if (node.material?.isMeshBasicMaterial && node.material.transparent) soft.push({ node, joint, matrix });
      else if (plainLambert(node.material) && this.sheet.spot(node.material.map || null)) {
        if (!byJoint.has(joint)) byJoint.set(joint, []);
        byJoint.get(joint).push({ node, matrix });
      }
    });
    rig.crowd = { byJoint, soft, parts: [], face: rig.head?.material || null };
    // Baked meshes leave the scene graph. Joints stay for the animation, but draw nothing.
    for (const { node, joint } of [...soft, ...[...byJoint].flatMap(([joint, list]) => list.map(item => ({ ...item, joint })))]) {
      if (node === joint) node.layers.disableAll();
      else node.removeFromParent();
    }
    rig.group.updateMatrixWorld = () => {}; // sync() does this once a frame, so the renderer need not
  }

  key(rig, joint) {
    const list = rig.crowd.byJoint.get(joint);
    return list.map(({ node, matrix }) => `${node.geometry.uuid}/${node.material.uuid}/${matrix.elements.map(e => e.toFixed(3)).join()}`).join('|');
  }

  bake(list) {
    const position = [], normal = [], uv = [], color = [], index = [];
    for (const { node, matrix } of list) {
      const { position: p, normal: n, uv: t } = node.geometry.attributes, c = node.material.color, base = position.length / 3;
      const at = this.sheet.spot(node.material.map || null);
      _nm.getNormalMatrix(matrix);
      for (let i = 0; i < p.count; i++) {
        _v.fromBufferAttribute(p, i).applyMatrix4(matrix); position.push(_v.x, _v.y, _v.z);
        _n.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize(); normal.push(_n.x, _n.y, _n.z);
        uv.push(at.u + (t ? t.getX(i) : 0.5) * at.w, at.v + (t ? t.getY(i) : 0.5) * at.h);
        color.push(c.r, c.g, c.b);
      }
      const source = node.geometry.index;
      if (source) for (let i = 0; i < source.count; i++) index.push(base + source.getX(i));
      else for (let i = 0; i < p.count; i++) index.push(base + i);
    }
    return shapeOf(position, normal, uv, color, index);
  }

  adopt(rig) {
    if (!rig?.group || this.rigs.has(rig)) return;
    if (!rig.crowd) this.prepare(rig);
    for (const joint of rig.crowd.byJoint.keys()) rig.crowd.parts.push(this.solidPart(rig, joint));
    for (const item of rig.crowd.soft) {
      const { node, joint, matrix } = item;
      if (!this.soft) {
        this.soft = new Batch(this.parent, node.material, 'crowd-contact-shadows', mesh => { mesh.renderOrder = node.renderOrder; });
      }
      const key = `${node.geometry.uuid}/${matrix.elements.map(e => e.toFixed(3)).join()}`;
      rig.crowd.parts.push(this.soft.add(key, () => {
        const g = node.geometry.clone().applyMatrix4(matrix);
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        return g;
      }, joint));
    }
    rig.crowd.face = rig.head?.material || null;
    this.rigs.add(rig);
  }

  solidPart(rig, joint) {
    return this.solid.add(this.key(rig, joint), () => this.bake(rig.crowd.byJoint.get(joint)), joint);
  }

  drop(rig) {
    if (!this.rigs.delete(rig)) return;
    for (const part of rig.crowd.parts) part.batch.remove(part);
    rig.crowd.parts.length = 0;
  }

  // Once a frame, after everybody has moved.
  sync() {
    for (const rig of this.rigs) {
      const { group, crowd } = rig, shown = group.visible && !!group.parent;
      if (rig.head && rig.head.material !== crowd.face) { // a new expression: swap the head
        crowd.face = rig.head.material;
        const at = crowd.parts.findIndex(part => part.joint === rig.head);
        if (at >= 0 && this.sheet.spot(crowd.face.map || null)) {
          crowd.parts[at].batch.remove(crowd.parts[at]);
          crowd.parts[at] = this.solidPart(rig, rig.head);
        }
      }
      if (shown) updateJoints.call(group, true);
      for (const part of crowd.parts) {
        part.batch.show(part, shown);
        if (shown) part.batch.mesh.setMatrixAt(part.slot, part.joint.matrixWorld);
      }
    }
  }

  stats() { return { rigs: this.rigs.size, parts: this.solid.live.size + (this.soft?.live.size || 0), shapes: this.solid.shapes.size }; }
  dispose() {
    this.solid.dispose(); this.soft?.dispose(); this.solidMaterial.dispose(); this.sheet.texture?.dispose(); this.rigs.clear();
  }
}

function shapeOf(position, normal, uv, color, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}
