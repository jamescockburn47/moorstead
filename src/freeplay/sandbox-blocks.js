// Free Play expanded sandbox materials (IDs 210..246, atlas tiles 130..166; traps live in trap-blocks.js, the sign in sign-block.js,
// table, chair and food in table-blocks.js):
// Active/dynamic blocks (lava, bouncy slime, speed boost, TNT, jump geyser, ice rink, conveyor, fireworks)
// plus Viking Age (900 AD) & treasure/volcanic materials. Leaves FUTURE_BLOCKS (200..208) untouched.
import { BLOCKS } from '../defs.js';
import { ATLAS_TILES, tileUV } from '../textures.js';
import { TRAP_BLOCKS, paintTrapTile } from './trap-blocks.js';
import { SIGN_BLOCK, SIGN_ID, paintSignTile } from './sign-block.js';
import { TABLE_BLOCKS, paintTableTile } from './table-blocks.js';
import { modelQuads } from '../blockModel.js';

export const SANDBOX_BLOCKS = Object.freeze([
  { id: 210, tile: 130, name: 'Molten lava', cat: 'active', light: true, description: 'Glowing lava! Emits embers and launches you skyward with a fiery whoosh.' },
  { id: 211, tile: 131, name: 'Bouncy slime', cat: 'active', description: 'Super trampoline pad! Step or land on it to bounce high into the sky.' },
  { id: 212, tile: 132, name: 'Speed track', cat: 'active', light: true, description: 'Electric turbo pad! Launches you forward at blistering speed.' },
  { id: 213, tile: 133, name: 'TNT barrel', cat: 'active', description: 'Volatile powder keg! Punch it or blast near it for an instant chain explosion.' },
  { id: 214, tile: 134, name: 'Jump geyser', cat: 'active', description: 'Thermal updraft vent! Stand above it to ride a rising column of mist into the sky.' },
  { id: 215, tile: 135, name: 'Ice rink', cat: 'active', description: 'Gleaming glacier ice! Slide and skate at super-smooth speed.' },
  { id: 216, tile: 136, name: 'Conveyor belt', cat: 'active', description: 'Moving golden belt! Carries players, blocks, folk, animals and cars along the track.' },
  { id: 217, tile: 137, name: 'Fireworks box', cat: 'active', light: true, description: 'Festive mortar! Punch or walk past to launch colourful bursting firework rockets.' },
  { id: 218, tile: 138, name: 'Viking runestone', cat: 'viking', description: 'Carved Norse granite etched with glowing crimson Elder Futhark runes.' },
  { id: 219, tile: 139, name: 'Dragon timber', cat: 'viking', description: 'Dark tarred Norse oak carved with intertwined Viking knotwork.' },
  { id: 220, tile: 140, name: 'Viking shields', cat: 'viking', description: 'Overlapping painted Norse round shields for longhouses and ship walls.' },
  { id: 221, tile: 141, name: 'Norse thatch', cat: 'viking', description: 'Golden layered longhouse reed-and-turf roofing.' },
  { id: 222, tile: 142, name: 'Gold treasure', cat: 'treasure', light: true, description: 'Gleaming stacked Viking gold and hacksilver bullion.' },
  { id: 223, tile: 143, name: 'Magma rock', cat: 'active', light: true, description: 'Cracked volcanic basalt pulsing with bright molten veins.' },
  { id: 224, tile: 144, name: 'Obsidian', cat: 'treasure', description: 'Deep purple-black volcanic glass stone for dark fortresses.' },
  { id: 225, tile: 145, name: 'Crystal glow', cat: 'treasure', light: true, description: 'Luminous stained-crystal lantern block that bathes builds in warm light.' },
  { id: 226, tile: 146, name: 'Wooden door', cat: 'active', door: true, doorOpen: false, description: 'Real cottage door! Place in a 2-block hole for a single door, or a 4-block hole for a double door. Click to open/close!' },
  { id: 227, tile: 147, name: 'Wooden door (open)', cat: 'active', kind: 'cutout', door: true, doorOpen: true, hidden: true, description: 'Open wooden cottage door.' },
  { id: 228, tile: 148, name: 'Lift block', cat: 'active', light: true, description: 'Active vertical lift! Place up to 6 blocks (2×3). Stand on it: hold Space = UP, hold Shift = DOWN, release to hold your floor!' },
  { id: 229, tile: 149, name: 'Fuse block', cat: 'active', light: true, description: 'Detonator fuse! Aim and press E to send a glowing spark pulse along connected fuse blocks and set off TNT barrels.' },
  { id: 239, tile: 159, name: 'Glass block', cat: 'classic', clear: true, description: 'Clear glass you can see straight through! Solid to stand on. Joined blocks make one big window.' },
  SIGN_BLOCK,
  ...TRAP_BLOCKS,
  ...TABLE_BLOCKS,
].map(Object.freeze));

export const DOOR_CLOSED_ID = 226;
export const DOOR_OPEN_ID = 227;
export const LIFT_CORE_ID = 228;
export const FUSE_BLOCK_ID = 229;
export const GLASS_ID = 239;

const byId = new Map(SANDBOX_BLOCKS.map(r => [r.id, r]));
const painted = new WeakSet(), icons = new Map();
const PAYLOAD = 16;

export function registerSandboxBlocks() {
  for (const row of SANDBOX_BLOCKS) if (!BLOCKS[row.id]) {
    BLOCKS[row.id] = Object.freeze({
      name: row.name, kind: row.kind || 'solid', hard: 0.4, tool: row.door ? 'axe' : 'pick', drop: row.door ? DOOR_CLOSED_ID : row.id,
      ...(row.light ? { light: true } : {}),
      ...(row.plate ? { plate: true } : {}),
      ...(row.clear ? { clear: true } : {}),
      ...(row.model ? { model: row.model } : {}),
      ...(row.door ? { door: true, doorOpen: !!row.doorOpen } : {}),
      tex: Object.freeze({ t: row.cap ?? row.tile, s: row.tile, b: row.cap ?? row.tile }),
      freeplaySandbox: true,
    });
  }
  return SANDBOX_BLOCKS;
}

export function sandboxTilePixels(id) {
  if (!byId.has(id)) return null;
  const px = new Uint8ClampedArray(PAYLOAD * PAYLOAD * 4);
  const dot = (x, y, hex) => {
    if (x < 0 || y < 0 || x >= 16 || y >= 16) return;
    const i = (x + y * 16) * 4;
    px[i] = (hex >> 16) & 255; px[i + 1] = (hex >> 8) & 255; px[i + 2] = hex & 255; px[i + 3] = 255;
  };
  const rect = (x, y, w, h, hex) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) dot(xx, yy, hex); };
  const frame = (ins, hex) => {
    const w = 16 - ins * 2;
    rect(ins, ins, w, 1, hex); rect(ins, 15 - ins, w, 1, hex);
    rect(ins, ins, 1, w, hex); rect(15 - ins, ins, 1, w, hex);
  };
  if (paintTrapTile(id, { rect, dot, frame }) || paintSignTile(id, { rect, dot, frame }) || paintTableTile(id, { rect, dot })) return px;
  if (id === 210) { // Molten lava
    rect(0, 0, 16, 16, 0xd93a0b);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = Math.sin(x * 0.7 + Math.cos(y * 0.6) * 1.4) + Math.cos(y * 0.8 - x * 0.4);
      if (v > 0.75) dot(x, y, 0xfff08a);
      else if (v > 0.15) dot(x, y, 0xff8c1a);
      else if (v < -0.95) dot(x, y, 0x6b1407);
    }
  } else if (id === 211) { // Bouncy slime
    rect(0, 0, 16, 16, 0x38b836); frame(0, 0x207c22); frame(1, 0x65e852);
    rect(3, 3, 10, 10, 0x4cd645); rect(4, 4, 4, 3, 0xb8ff9e); rect(10, 10, 3, 2, 0x8ef772);
    dot(6, 9, 0x257a28); dot(10, 6, 0x257a28);
  } else if (id === 212) { // Speed track
    rect(0, 0, 16, 16, 0x162838); frame(0, 0x2c4b62);
    for (let i = 0; i < 6; i++) {
      rect(2 + i, 5 + i, 2, 2, 0x2df2ff); rect(12 - i, 5 + i, 2, 2, 0x2df2ff);
      rect(2 + i, 1 + i, 2, 1, 0xbefcff); rect(12 - i, 1 + i, 2, 1, 0xbefcff);
    }
  } else if (id === 213) { // TNT barrel
    rect(0, 0, 16, 16, 0xb8241c);
    for (let x = 0; x < 16; x += 4) rect(x, 0, 1, 16, 0x851610);
    rect(0, 5, 16, 6, 0xf2ebd6); rect(0, 0, 16, 2, 0x3b2c22); rect(0, 14, 16, 2, 0x3b2c22);
    // Bold T-N-T glyphs
    rect(2, 6, 3, 1, 0x1a1412); rect(3, 7, 1, 3, 0x1a1412);
    rect(6, 6, 1, 4, 0x1a1412); dot(7, 7, 0x1a1412); dot(8, 8, 0x1a1412); rect(9, 6, 1, 4, 0x1a1412);
    rect(11, 6, 3, 1, 0x1a1412); rect(12, 7, 1, 3, 0x1a1412);
  } else if (id === 214) { // Jump geyser
    rect(0, 0, 16, 16, 0x2c5666); frame(0, 0x457d90); frame(2, 0x76d6e8);
    rect(4, 4, 8, 8, 0xcffaff); rect(6, 6, 4, 4, 0xffffff);
    for (const [x, y] of [[3,3],[12,3],[3,12],[12,12]]) dot(x, y, 0x1a3844);
  } else if (id === 215) { // Ice rink
    rect(0, 0, 16, 16, 0x8ad8f0); frame(0, 0x62b7d9);
    for (let i = 0; i < 12; i++) { dot(2 + i, 2 + i, 0xe0f8ff); dot(3 + i, 1 + i, 0xb8ecfa); }
    for (let i = 0; i < 7; i++) dot(1 + i, 9 + i, 0xd8f5ff);
  } else if (id === 216) { // Conveyor belt
    rect(0, 0, 16, 16, 0x36393d); rect(0, 0, 2, 16, 0xd4a438); rect(14, 0, 2, 16, 0xd4a438);
    for (let y = 1; y < 16; y += 4) { rect(3, y, 10, 2, 0x565d66); rect(6, y, 4, 1, 0xe8c45e); }
  } else if (id === 217) { // Fireworks box
    rect(0, 0, 16, 16, 0x281c44); frame(0, 0xd8a83c); frame(1, 0xa8283e);
    rect(4, 4, 2, 2, 0xffe45c); rect(10, 4, 2, 2, 0x48f2ff);
    rect(7, 7, 2, 2, 0xff5ec4); rect(4, 10, 2, 2, 0x6cff68); rect(10, 10, 2, 2, 0xff9238);
  } else if (id === 218) { // Viking runestone
    rect(0, 0, 16, 16, 0x6e7378); frame(0, 0x4c5156); frame(1, 0x868c92);
    // Glowing crimson Norse Ansuz/Fehu rune carved in center
    rect(6, 3, 2, 10, 0xd43828); rect(8, 4, 3, 2, 0xf26444); rect(8, 8, 3, 2, 0xf26444);
    dot(10, 3, 0xffa066); dot(10, 7, 0xffa066);
  } else if (id === 219) { // Dragon timber
    rect(0, 0, 16, 16, 0x422a18);
    for (let y = 0; y < 16; y += 4) rect(0, y, 16, 1, 0x2a180c);
    // Carved golden-oak Norse knotwork band
    for (let x = 1; x < 15; x += 2) { dot(x, 6 + ((x >> 1) & 1) * 3, 0x9c6e3b); dot(x, 9 - ((x >> 1) & 1) * 3, 0xc49252); }
  } else if (id === 220) { // Viking shields
    rect(0, 0, 16, 16, 0x3b2818);
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d <= 6.1) dot(x, y, d > 5.2 ? 0x9aa2a8 : ((x < 8) === (y < 8) ? 0xb52b22 : 0xe4b842));
    }
    rect(6, 6, 4, 4, 0xc6cdd4); rect(7, 7, 2, 2, 0xf2f6fa);
  } else if (id === 221) { // Norse thatch
    rect(0, 0, 16, 16, 0x9c7b38);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const st = (x * 5 + y * 3) % 7;
      if (st === 0) dot(x, y, 0xc4a254); else if (st === 3) dot(x, y, 0x6f5422);
    }
  } else if (id === 222) { // Gold treasure
    rect(0, 0, 16, 16, 0xe8b52c); frame(0, 0x9e6e10); frame(1, 0xffe472);
    rect(2, 7, 12, 2, 0xb88014); rect(7, 2, 2, 12, 0xb88014);
    rect(3, 3, 3, 2, 0xfff7b8); rect(10, 10, 3, 2, 0xfff0a0);
  } else if (id === 223) { // Magma rock
    rect(0, 0, 16, 16, 0x2c2224);
    for (let i = 0; i < 16; i++) {
      dot(i, (i * 3 + 2) % 16, 0x453436);
      if (i % 2 === 0) { dot(i, Math.floor(7 + Math.sin(i * 0.7) * 4), 0xff6e1a); dot(i, Math.floor(8 + Math.sin(i * 0.7) * 4), 0xffd24a); }
    }
  } else if (id === 224) { // Obsidian
    rect(0, 0, 16, 16, 0x1a1224); frame(0, 0x0e0814);
    for (let i = 0; i < 10; i++) { dot(2 + i, 12 - i, 0x4b2f6e); dot(4 + i, 13 - i, 0x311d4a); }
    dot(4, 4, 0x7b52ad); dot(11, 10, 0x6a4399);
  } else if (id === 225) { // 225 Crystal glow
    rect(0, 0, 16, 16, 0xffe89e); frame(0, 0xc98a2e); frame(1, 0xfff5c8);
    rect(4, 4, 8, 8, 0xffffff);
    for (let i = 2; i < 14; i++) { dot(i, i, 0xffe07a); dot(15 - i, i, 0xffe07a); }
  } else if (id === 228) { // Lift control (brushed steel panel with glowing sky-blue UP ▲ and gold DOWN ▼ arrows)
    rect(0, 0, 16, 16, 0x263840); frame(0, 0x152026); frame(1, 0x5c7a88);
    rect(3, 2, 10, 5, 0x142228); rect(3, 9, 10, 5, 0x142228);
    // Glowing sky-blue UP arrow (top half)
    rect(7, 3, 2, 1, 0xbef5ff); rect(6, 4, 4, 1, 0x4cc9f0); rect(5, 5, 6, 1, 0x2ca8d4);
    // Glowing gold DOWN arrow (bottom half)
    rect(5, 10, 6, 1, 0xe8a020); rect(6, 11, 4, 1, 0xffc84a); rect(7, 12, 2, 1, 0xfff0a0);
    // Rivets
    dot(2, 2, 0x8ea6b2); dot(13, 2, 0x8ea6b2); dot(2, 13, 0x8ea6b2); dot(13, 13, 0x8ea6b2);
  } else if (id === 229) { // Fuse block (charcoal casing, glowing amber rim, winding spark fuse)
    rect(0, 0, 16, 16, 0x2b2422); frame(0, 0x52321e); frame(1, 0xff9a28);
    // Winding braided fuse cord across the face
    rect(2, 11, 5, 2, 0xd8a858); rect(5, 6, 2, 7, 0xd8a858);
    rect(5, 6, 6, 2, 0xd8a858); rect(9, 3, 2, 5, 0xd8a858);
    // Glowing spark tip at top right
    rect(10, 2, 3, 3, 0xff6e1a); rect(11, 3, 2, 2, 0xfff28a); dot(13, 2, 0xffffff); dot(9, 2, 0xffd24a);
    // Brass corner rivets
    dot(2, 2, 0xe8b84a); dot(13, 13, 0xe8b84a); dot(2, 13, 0xe8b84a);
  } else if (id === GLASS_ID) { // Glass block: pale rim and a few glints; everything unpainted stays see-through
    frame(0, 0xc4e6f2); dot(0, 0, 0xffffff); dot(15, 0, 0xffffff); dot(0, 15, 0xffffff); dot(15, 15, 0xffffff);
    for (let i = 0; i < 4; i++) dot(3 + i, 6 - i, 0xf4fcff);
    dot(3, 8, 0xd8f1fa); dot(4, 7, 0xd8f1fa); dot(11, 12, 0xf4fcff); dot(12, 11, 0xf4fcff);
  } else { // 226 / 227 Wooden cottage door (oak panels, iron hinges, gleaming brass knob)
    rect(0, 0, 16, 16, 0x7c502b); frame(0, 0x452a14); frame(1, 0x633d1f);
    for (let x = 2; x < 14; x += 3) rect(x, 2, 1, 12, 0x5c381b);
    // Recessed oak panels
    rect(3, 3, 4, 4, 0x916036); rect(9, 3, 4, 4, 0x916036);
    rect(3, 9, 4, 4, 0x916036); rect(9, 9, 4, 4, 0x916036);
    // Iron hinges on left edge + gleaming brass handle on right
    rect(1, 3, 2, 2, 0x2b2d30); rect(1, 11, 2, 2, 0x2b2d30);
    rect(12, 7, 2, 2, 0xf2c95c); dot(12, 7, 0xfff1a8);
  }
  return px;
}

export function paintSandboxAtlas(atlas) {
  const canvas = atlas?.image;
  if (!canvas?.getContext || painted.has(canvas)) return atlas;
  const cell = canvas.width / ATLAS_TILES, uv = tileUV(SANDBOX_BLOCKS[0].tile);
  const payload = Math.round((uv[2] - uv[0]) * canvas.width), padding = (cell - payload) / 2;
  const scale = payload / PAYLOAD;
  if (!Number.isInteger(cell) || !Number.isInteger(scale) || scale < 1 || !Number.isInteger(padding) || padding < 1) return atlas;
  const ctx = canvas.getContext('2d');
  for (const row of SANDBOX_BLOCKS) {
    const pixels = sandboxTilePixels(row.id), patch = ctx.createImageData(cell, cell);
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const sx = Math.max(0, Math.min(PAYLOAD - 1, Math.floor((x - padding) / scale)));
      const sy = Math.max(0, Math.min(PAYLOAD - 1, Math.floor((y - padding) / scale)));
      const s = (sx + sy * PAYLOAD) * 4, t = (x + y * cell) * 4;
      patch.data.set(pixels.subarray(s, s + 4), t);
    }
    ctx.putImageData(patch, (row.tile % ATLAS_TILES) * cell, Math.floor(row.tile / ATLAS_TILES) * cell);
  }
  painted.add(canvas); atlas.needsUpdate = true;
  return atlas;
}

// A small picture of a shaped block, from the same boxes the world draws.
function modelIcon(row, tile) {
  const icon = document.createElement('canvas'); icon.width = icon.height = 40;
  const ctx = icon.getContext('2d'), faces = [], shown = { 3: 0, 0: .14, 4: .3 }, zoom = row.food ? 1.45 : 1;
  ctx.imageSmoothingEnabled = false;
  const flat = (x, y, z) => [20 + (x - z) * 15 * zoom, 27 - (y - .5) * 17 * zoom + (1 - x - z) * -7.5 * zoom - (row.food ? 7 : 0)];
  modelQuads(row.id, row.model, () => 0, (f, corners) => {
    if (!(f in shown)) return;
    const mid = [0, 1, 2].map(k => corners.reduce((n, c) => n + c[k], 0) / 4);
    faces.push({ f, corners, far: mid[1] * 1.2 - mid[0] - mid[2] });
  });
  faces.sort((a, b) => a.far - b.far);
  for (const { f, corners } of faces) {
    const at = corners.map(c => flat(1 - c[0], c[1], c[2])), [a, b, c, d] = at;
    ctx.beginPath(); for (const [x, y] of [a, b, d, c]) ctx.lineTo(x, y); ctx.closePath();
    const u = corners.reduce((n, p) => n + p[3], 0) / 4, v = corners.reduce((n, p) => n + p[4], 0) / 4;
    const [r, g, bl] = tile.getContext('2d').getImageData(Math.min(15, Math.floor(u * 16)), Math.min(15, Math.floor((1 - v) * 16)), 1, 1).data;
    ctx.fillStyle = `rgb(${[r, g, bl].map(n => Math.round(n * (1 - shown[f]))).join(',')})`; ctx.fill();
  }
  return icon.toDataURL();
}

export function getSandboxIconURL(id) {
  if (!byId.has(id) || typeof document === 'undefined') return null;
  if (icons.has(id)) return icons.get(id);
  const tile = document.createElement('canvas'); tile.width = tile.height = PAYLOAD;
  const tc = tile.getContext('2d'), patch = tc.createImageData(PAYLOAD, PAYLOAD);
  patch.data.set(sandboxTilePixels(id)); tc.putImageData(patch, 0, 0);
  if (byId.get(id).model) { const url = modelIcon(byId.get(id), tile); icons.set(id, url); return url; }
  if (byId.get(id).clear) { tc.globalCompositeOperation = 'destination-over'; tc.fillStyle = 'rgba(96,176,206,.45)'; tc.fillRect(0, 0, PAYLOAD, PAYLOAD); }
  if (id === SIGN_ID) { tc.fillStyle = '#2a1a0e'; for (const [y, w] of [[4, 8], [7, 6], [10, 8]]) tc.fillRect(8 - w / 2, y, w, 1); } // a hint of writing
  const icon = document.createElement('canvas'); icon.width = icon.height = 40;
  const ctx = icon.getContext('2d'); ctx.imageSmoothingEnabled = false;
  for (const [tr, a] of [[[1, -.5, 1, .5, 4, 14], 1], [[1, .5, 0, 1, 4, 14], .86], [[1, -.5, 0, 1, 20, 22], .65]]) {
    ctx.save(); ctx.setTransform(...tr); ctx.globalAlpha = a; ctx.drawImage(tile, 0, 0, 16, 16); ctx.restore();
  }
  const url = icon.toDataURL(); icons.set(id, url); return url;
}
