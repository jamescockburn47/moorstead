// Floating Highlighter toolbar & quick Label/Edit modal (only visible while holding the Highlighter).
import { HIGHLIGHT_COLOURS } from './highlighter-store.js';

function el(tag, className, text, parent) {
  const node = document.createElement(tag);
  node.className = className || '';
  if (text != null) node.textContent = text;
  parent?.append(node);
  return node;
}

function btn(parent, text, onClick, className = '') {
  const node = el('button', className, text, parent);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export class HighlighterBar {
  constructor(highlighter, ui) {
    this.hl = highlighter;
    this.ui = ui;
    this.root = el('div', 'fp-hl-bar', null, ui.hud);
    this.root.hidden = true;

    this.countEl = el('span', 'fp-hl-count', 'Paint blocks', this.root);

    this.swatches = el('div', 'fp-hl-colours', null, this.root);
    this.swatchBtns = new Map();
    for (const c of HIGHLIGHT_COLOURS) {
      const b = btn(this.swatches, '', () => this.hl.setColour(c.id), 'fp-hl-swatch');
      b.style.background = c.css;
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      this.swatchBtns.set(c.id, b);
    }

    this.modeBtn = btn(this.root, 'Paint', () => this.hl.setEraseMode(!this.hl.eraseMode), 'fp-hl-mode');
    this.labelBtn = btn(this.root, 'Label & Save', () => this.openDialog(), 'fp-primary fp-hl-save');
    this.clearBtn = btn(this.root, 'Clear', () => this.hl.clearDraft(), 'fp-hl-clear');
  }

  setVisible(visible) {
    this.root.hidden = !visible;
    if (visible) this.sync();
  }

  sync() {
    const n = this.hl.draftCount();
    const editing = this.hl.editingId ? this.hl.store.get(this.hl.editingId) : null;
    this.countEl.textContent = editing
      ? `Editing "${editing.label}" · ${n} block${n === 1 ? '' : 's'}`
      : n ? `${n} block${n === 1 ? '' : 's'} painted` : 'Click blocks to paint';

    for (const [id, b] of this.swatchBtns) {
      b.setAttribute('aria-pressed', String(id === this.hl.colour));
    }
    this.modeBtn.textContent = this.hl.eraseMode ? 'Erase: ON' : 'Paint';
    this.modeBtn.setAttribute('aria-pressed', String(this.hl.eraseMode));
    this.labelBtn.textContent = editing ? 'Edit / Save' : 'Label & Save';
    this.labelBtn.disabled = n === 0;
    this.clearBtn.hidden = n === 0 && !editing;
  }

  openDialog() {
    const ui = this.ui;
    const game = this.hl.game;
    const editing = this.hl.editingId ? this.hl.store.get(this.hl.editingId) : null;
    game.pause(true);
    document.exitPointerLock?.();
    ui.panelContent.replaceChildren();
    ui.panelTitle.textContent = editing ? `Edit "${editing.label}"` : 'Label highlight';

    const parent = ui.panelContent;
    el('p', 'fp-creator-hint', 'Name this painted area so villagers can find it in their routines, chat commands (e.g. "go to the sauna"), and AI choices. Only you see this highlight.', parent);

    const form = el('form', 'fp-hl-form', null, parent);
    const labelWrap = el('label', 'fp-creator-field', 'Place label', form);
    const labelIn = el('input', '', null, labelWrap);
    labelIn.type = 'text'; labelIn.maxLength = 40; labelIn.required = true;
    labelIn.placeholder = 'e.g. Sauna, Bakery, Secret Den';
    labelIn.value = this.hl.draftLabel || editing?.label || '';

    const descWrap = el('label', 'fp-creator-field', 'Short description / AI hint (optional)', form);
    const descIn = el('input', '', null, descWrap);
    descIn.type = 'text'; descIn.maxLength = 120;
    descIn.placeholder = 'e.g. warm wooden bathhouse, relax here';
    descIn.value = this.hl.draftDesc || editing?.description || '';

    let chosenColour = this.hl.colour;
    const colRow = el('div', 'fp-hl-colours fp-hl-dialog-colours', null, form);
    const dialogSwatches = new Map();
    for (const c of HIGHLIGHT_COLOURS) {
      const b = btn(colRow, '', () => {
        chosenColour = c.id;
        this.hl.setColour(c.id);
        for (const [id, sb] of dialogSwatches) sb.setAttribute('aria-pressed', String(id === chosenColour));
      }, 'fp-hl-swatch');
      b.style.background = c.css; b.title = c.name; b.setAttribute('aria-label', c.name);
      b.setAttribute('aria-pressed', String(c.id === chosenColour));
      dialogSwatches.set(c.id, b);
    }

    const actions = el('div', 'fp-creator-actions', null, form);
    const saveBtn = el('button', 'fp-primary', editing ? 'Save changes' : 'Save highlight', actions);
    saveBtn.type = 'submit';
    if (editing) {
      btn(actions, 'Delete highlight', () => {
        this.hl.deleteEditing();
        ui.panel.close();
      }, 'fp-danger');
    }

    form.addEventListener('submit', e => {
      e.preventDefault();
      if (this.hl.saveDraft(labelIn.value, descIn.value, chosenColour)) {
        ui.panel.close();
      }
    });

    ui.panel.showModal();
    requestAnimationFrame(() => labelIn.focus());
  }

  dispose() {
    this.root.remove();
  }
}
