// Free Play Highlighter tool controller & 3D visual overlay:
// - Never places physical blocks in the world.
// - Paint block-by-block to outline any irregular room/building (e.g. a sauna).
// - Glowing painted block overlays & floating name labels are ONLY visible while
//   holding the Highlighter, keeping the world clean during normal play.
import * as THREE from 'three';
import {
  HIGHLIGHT_COLOURS, highlightColourById, HighlightStore,
  cellKey, parseCellKey, computeCenter,
} from './highlighter-store.js';
import { HighlighterBar } from './highlighter-ui.js';
import { getHighlighterIconURL, makeLabelSprite } from './highlighter-art.js';
export { getHighlighterIconURL };

const INITIAL_INSTANCES = 1024;

export class FreeplayHighlighter {
  constructor(game) {
    this.game = game;
    const playerKey = String(game.player?.name || 'player').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const roomKey = String(game.settings?.seed || game.world?.gen?.seed || 'moor');
    this.store = new HighlightStore(`fp-highlights:${roomKey}:${playerKey}`);
    this.active = false;
    this.eraseMode = false;
    this.colour = HIGHLIGHT_COLOURS[0].id;
    this.editingId = null;
    this.draftCells = new Set();
    this.draftLabel = '';
    this.draftDesc = '';
    this.dirty = true;
    this.pulse = 0;

    this.group = new THREE.Group();
    this.group.name = 'freeplay-highlighter-overlay';
    this.group.visible = false;

    this.boxGeo = new THREE.BoxGeometry(1.03, 1.03, 1.03);
    this.boxMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.30, depthWrite: false,
    });
    this.mesh = null;
    this.capacity = 0;
    this._ensureCapacity(INITIAL_INSTANCES);

    this.edgeLines = new THREE.Group();
    this.edgeLines.renderOrder = 11;
    this.group.add(this.edgeLines);

    this.edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04));
    this.edgeMats = new Map();
    for (const c of HIGHLIGHT_COLOURS) {
      this.edgeMats.set(c.id, new THREE.LineBasicMaterial({ color: c.hex, transparent: true, opacity: 0.92, depthTest: true }));
    }

    this.labels = new THREE.Group();
    this.labelEntries = [];
    this.group.add(this.labels);

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    game.scene.add(this.group);

    this.bar = new HighlighterBar(this, game.ui);
    this.rebuild();
  }

  setActive(next) {
    const flag = !!next;
    if (this.active === flag) return;
    this.active = flag;
    this.group.visible = flag;
    this.bar.setVisible(flag);
    if (flag) {
      this.dirty = true;
      this.rebuild();
      this.bar.sync();
    }
  }

  all() { return this.store.all(); }
  matchText(text) { return this.store.matchText(text); }
  findWalkableTarget(world, highlight, fromPos) { return this.store.findWalkableTarget(world, highlight, fromPos); }
  findRouteWaypoints(world, highlight, fromPos) { return this.store.findRouteWaypoints(world, highlight, fromPos); }

  setColour(colourId) {
    this.colour = highlightColourById(colourId).id;
    this.dirty = true;
    this.bar.sync();
  }

  setEraseMode(flag) {
    this.eraseMode = !!flag;
    this.bar.sync();
  }

  draftCount() { return this.draftCells.size; }

  startEdit(highlight) {
    if (!highlight) return;
    this.editingId = highlight.id;
    this.draftLabel = highlight.label;
    this.draftDesc = highlight.description || '';
    this.colour = highlightColourById(highlight.colour).id;
    this.draftCells = new Set(highlight.cells);
    this.dirty = true;
    this.bar.sync();
    this.game.ui?.message?.(`Editing "${highlight.label}" · paint to add/remove blocks, then Save.`);
  }

  clearDraft() {
    this.editingId = null;
    this.draftLabel = '';
    this.draftDesc = '';
    this.draftCells.clear();
    this.dirty = true;
    this.bar.sync();
  }

  toggleBlock(x, y, z, forceErase = false) {
    const k = cellKey(x, y, z);
    // If clicking an existing saved highlight while not drafting, open it for editing/erasing
    if (!this.editingId && !this.draftCells.size) {
      const existing = this.store.findByBlock(x, y, z);
      if (existing) {
        this.startEdit(existing);
        if (forceErase || this.eraseMode) {
          this.draftCells.delete(k);
          this.dirty = true;
          this.bar.sync();
        }
        return true;
      }
    }
    if (forceErase || this.eraseMode) {
      const removed = this.draftCells.delete(k);
      if (!removed) {
        const existing = this.store.findByBlock(x, y, z);
        if (existing) {
          this.startEdit(existing);
          this.draftCells.delete(k);
        }
      }
      this.dirty = true;
      this.bar.sync();
      this.game.audio?.breakBlock?.();
      return true;
    }
    if (this.draftCells.has(k)) {
      this.draftCells.delete(k);
      this.game.audio?.breakBlock?.();
    } else {
      this.draftCells.add(k);
      this.game.audio?.place?.();
    }
    this.dirty = true;
    this.bar.sync();
    return true;
  }

  saveDraft(label, description, colourId) {
    const cleanLabel = String(label || '').trim();
    if (!cleanLabel) {
      this.game.ui?.message?.('Give this highlight a name (e.g. Sauna) before saving.');
      return null;
    }
    if (!this.draftCells.size) {
      this.game.ui?.message?.('Paint at least one block first.');
      return null;
    }
    const saved = this.store.upsert({
      id: this.editingId || undefined,
      label: cleanLabel,
      description: String(description || '').trim(),
      colour: colourId || this.colour,
      cells: [...this.draftCells],
    });
    if (saved) {
      this.clearDraft();
      this.dirty = true;
      this.rebuild();
      this.game.ui?.message?.(`Saved highlight "${saved.label}" (${saved.cells.length} blocks).`);
    }
    return saved;
  }

  deleteEditing() {
    if (!this.editingId) return false;
    const old = this.store.get(this.editingId);
    const ok = this.store.remove(this.editingId);
    this.clearDraft();
    this.dirty = true;
    this.rebuild();
    if (ok && old) this.game.ui?.message?.(`Deleted highlight "${old.label}".`);
    return ok;
  }

  _clearLabels() {
    for (const entry of this.labelEntries) {
      entry.sprite.removeFromParent();
      entry.tex.dispose();
      entry.mat.dispose();
    }
    this.labelEntries.length = 0;
  }

  _ensureCapacity(needed) {
    if (needed <= this.capacity && this.mesh) return;
    let next = this.capacity || INITIAL_INSTANCES;
    while (next < needed) next *= 2;
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.dispose(); }
    this.mesh = new THREE.InstancedMesh(this.boxGeo, this.boxMat, next);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 10;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.capacity = next;
    this.group.add(this.mesh);
  }

  rebuild() {
    this.dirty = false;
    this._clearLabels();
    while (this.edgeLines.children.length) this.edgeLines.remove(this.edgeLines.children[0]);

    let totalNeeded = this.draftCells.size;
    for (const h of this.store.all()) if (h.id !== this.editingId) totalNeeded += h.cells.length;
    this._ensureCapacity(totalNeeded);

    let idx = 0;
    const pushCell = (k, colourId) => {
      const p = parseCellKey(k);
      if (!p) return;
      const spec = highlightColourById(colourId);
      this._dummy.position.set(p[0] + 0.5, p[1] + 0.5, p[2] + 0.5);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(idx, this._dummy.matrix);
      this._color.setHex(spec.hex);
      this.mesh.setColorAt(idx, this._color);

      const line = new THREE.LineSegments(this.edgeGeo, this.edgeMats.get(spec.id));
      line.position.set(p[0] + 0.5, p[1] + 0.5, p[2] + 0.5);
      this.edgeLines.add(line);
      idx++;
    };

    for (const h of this.store.all()) {
      if (h.id === this.editingId) continue;
      for (const k of h.cells) pushCell(k, h.colour);
      const center = computeCenter(h.cells);
      if (center) {
        const spec = highlightColourById(h.colour);
        const entry = makeLabelSprite(h.label, spec.css);
        entry.sprite.position.set(center.x, center.topY + 1.35, center.z);
        this.labels.add(entry.sprite);
        this.labelEntries.push(entry);
      }
    }

    for (const k of this.draftCells) pushCell(k, this.colour);
    if (this.draftCells.size && (this.draftLabel || this.editingId)) {
      const center = computeCenter([...this.draftCells]);
      if (center) {
        const spec = highlightColourById(this.colour);
        const entry = makeLabelSprite(this.draftLabel || 'Draft', spec.css);
        entry.sprite.position.set(center.x, center.topY + 1.35, center.z);
        this.labels.add(entry.sprite);
        this.labelEntries.push(entry);
      }
    }

    this.mesh.count = idx;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    if (!this.active) return;
    if (this.dirty) this.rebuild();
    this.pulse += dt * 2.4;
    this.boxMat.opacity = 0.25 + Math.sin(this.pulse) * 0.08;
  }

  dispose() {
    this._clearLabels();
    this.bar?.dispose?.();
    this.group.removeFromParent();
    this.boxGeo.dispose();
    this.boxMat.dispose();
    this.edgeGeo.dispose();
    for (const mat of this.edgeMats.values()) mat.dispose();
  }
}
