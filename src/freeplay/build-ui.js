// Rich categorised Build Catalogue panel for Free Play (brushes, 1900+Viking+Active prefabs, materials).
import { BLOCK_CATALOGUE } from './catalogue.js';
import { getIconURL } from '../textures.js';
import { FUTURE_BLOCKS, getFutureIconURL } from './future-blocks.js';
import { SANDBOX_BLOCKS, getSandboxIconURL } from './sandbox-blocks.js';
import { TRAP_PARTS } from './trap-blocks.js';
import { getHighlighterIconURL } from './highlighter.js';
import { BUILD_SHAPES, BRUSH_SIZES } from './build-shapes.js';

function el(tag, className, text, parent) {
  const node = document.createElement(tag);
  node.className = className || '';
  if (text != null) node.textContent = text;
  parent?.append(node);
  return node;
}

function btn(parent, text, action, className = '') {
  const node = el('button', className, text, parent);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

const CATS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active & Lava' },
  { id: 'traps', label: 'Traps' },
  { id: 'viking', label: 'Viking & Treasure' },
  { id: 'future', label: 'Sci-Fi & War' },
  { id: 'table', label: 'Table & Food' },
  { id: 'classic', label: '1900 Classic' },
];

export function renderBuildCatalogue(ui, parent) {
  let shape = 'single', size = 5, cat = 'all';
  el('p', '', 'Pick a brush, then tap any material — including Molten Lava, Bouncy Slime, TNT Barrels, Jump Geysers, Viking Runestones and Sci-Fi plating! R rotates a build, writes on a Sign block, or sits you on a Chair; Undo removes the whole build.', parent);

  const brushes = el('div', 'fp-build-choices', null, parent);
  const options = [{ id: 'single', name: 'One block' }, ...BUILD_SHAPES.filter(row => !row.prefab)];
  for (const row of options) {
    const b = btn(brushes, row.name, () => {
      shape = row.id;
      for (const child of brushes.children) child.setAttribute('aria-pressed', String(child === b));
    });
    b.setAttribute('aria-pressed', String(row.id === shape));
  }

  const sizeLabel = el('label', 'fp-build-size', 'Brush size ', parent);
  const sizes = el('select', '', null, sizeLabel);
  sizes.setAttribute('aria-label', 'Brush size');
  for (const n of BRUSH_SIZES) {
    const option = el('option', '', String(n) + ' blocks', sizes);
    option.value = n; option.selected = n === size;
  }
  sizes.onchange = () => { size = Number(sizes.value); };

  el('h3', '', 'Ready-made builds (Viking · Active · Sci-Fi · Battle)', parent);
  if (ui.actions.inBattle?.()) {
    el('p', 'fp-build-strategy', 'Trenches and sandbags block bullets. Bunkers protect your flag; watchposts shoot over low cover. Leave doors and steps for your soldiers.', parent);
  }
  const prefabs = el('div', 'fp-build-choices', null, parent);
  for (const row of BUILD_SHAPES.filter(r => r.prefab)) {
    btn(prefabs, row.name, () => ui.select({ type: 'build', shape: row.id, block: 200, rotation: 0 }));
  }

  el('h3', '', 'Materials · unlimited', parent);
  const catBar = el('div', 'fp-build-choices', null, parent);
  const label = el('label', '', 'Find a block', parent);
  const search = el('input', '', null, label);
  search.type = 'search';
  const trapHelp = el('p', 'fp-trap-help', 'TNT trap: dig a hole, put in a TNT barrel, a Pressure plate on top, then any block to hide it. It goes off when a player, villager or animal stands on that block, not while you build it. The plate also sets off a Fuse, Fireworks or any trap it touches.', parent);
  const grid = el('div', 'fp-catalogue', null, parent);

  const allBlocks = [
    { id: 'highlighter', name: 'Highlighter', cat: 'active', group: 'active', highlighter: true, description: 'Highlight & label areas (like a sauna) block-by-block so villagers can find them. Never places a block!' },
    ...SANDBOX_BLOCKS.filter(b => !b.hidden).map(b => ({ ...b, group: b.cat === 'trap' ? 'traps' : ['active', 'classic', 'table'].includes(b.cat) ? b.cat : 'viking' })),
    ...FUTURE_BLOCKS.filter(b => b.id !== 206).map(b => ({ ...b, group: 'future' })),
    ...BLOCK_CATALOGUE.map(b => ({ ...b, group: 'classic' })),
  ];

  const draw = () => {
    grid.replaceChildren();
    trapHelp.hidden = cat !== 'traps';
    const q = search.value.trim().toLowerCase();
    for (const block of allBlocks) {
      if (cat !== 'all' && block.group !== cat && !(cat === 'traps' && TRAP_PARTS.includes(block.id))) continue;
      if (q && !block.name.toLowerCase().includes(q) && !(block.description || '').toLowerCase().includes(q)) continue;
      const b = btn(grid, '', () => ui.select(
        block.highlighter ? { type: 'highlighter', id: 'highlighter' }
          : shape === 'single' ? { type: 'block', id: block.id } : { type: 'build', shape, block: block.id, size, rotation: 0 }
      ), block.cat === 'active' ? 'fp-active-block' : '');
      const image = el('img', '', null, b);
      image.src = block.highlighter ? getHighlighterIconURL() : (getSandboxIconURL(block.id) || getFutureIconURL(block.id) || getIconURL(block.id));
      image.alt = ''; image.width = image.height = 40;
      if (block.description) b.title = block.description;
      el('span', '', block.name, b);
    }
  };

  for (const c of CATS) {
    const b = btn(catBar, c.label, () => {
      cat = c.id;
      for (const child of catBar.children) child.setAttribute('aria-pressed', String(child === b));
      draw();
    });
    b.setAttribute('aria-pressed', String(c.id === cat));
  }

  search.addEventListener('input', draw);
  draw();
}
