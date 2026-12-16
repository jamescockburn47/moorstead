import { homeNews } from './neighbours.js';
import { mountCompactTitle } from './compactTitle.js';
import { homeMessage, homeSurvey } from './homestead.js';
// All DOM UI: title, HUD, inventory/crafting/smelting, chat, quests, pause, death, minimap, toasts.
import { B, I, RECIPES, SMELTS, FUELS, FOODS, TOOLS, itemName, maxStack, CREATIVE_ITEMS, CHUNK, WATER_LEVEL } from './defs.js';
import { containerClick, transferBrass } from './save.js';
import { FARM_THRESHOLD, CHARTER_FEE, farmRegisterCheck, droveValue, spreadHint } from './economy.js';
import { deedFee, weeklyUpkeep } from './deeds.js';
import { getIconURL } from './textures.js';
import { CASTLE } from './geography.js';
import { TitleFlyover } from './titlescene.js';
import { escHtml } from './escape.js';
import { parishQuarries, drawMinimapMarker } from './mining-guide.js';
import { gazette } from './npc.js';
import { canCraft, skillFor, teacherFor, SKILLS, WAGER_MAX } from './ledgers.js';
import { ENGINES, gameLabel, renderBoard } from './gameTable.js';
import { NOTE_CAP_PER_PLAYER, NOTE_CAP_BOARD } from './parlour.js';
import {
  PLAYER_OUTFITS, PLAYER_JACKETS, PLAYER_HATS, PLAYER_SKINS, PLAYER_HAIRS,
  validatePlayerLook,
} from './entities.js';
import { ERA_VIKING, formatCurrency, eraItemLabel } from './era.js';

// pretty labels for the "Dress thissen" outfit list (period trades)
const OUTFIT_LABELS = {
  villager: 'Parishioner', farmer: 'Farmer', shepherd: 'Shepherd', miner: 'Miner',
  fishwife: 'Fishwife', herbwife: 'Herb-wife', fisherman: 'Fisherman',
  railway: 'Railwayman', craftsman: 'Craftsman', trader: 'Market trader', publican: 'Publican',
};
const HAT_LABELS = ['Bare-headed', 'Flat cap (dark)', 'Flat cap (brown)', 'Bonnet', 'Wide-brim', 'Tall hat'];
const hex = c => '#' + (c >>> 0).toString(16).padStart(6, '0');

const PIX = {
  heart: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
  // a proper raised pork pie — crust, pale collar, nowt else will do
  food: ['..BBB..', '.XXXXX.', 'XXXXXXX', 'XXXXXXX', 'XBBBBBX', '.XXXXX.'],
};

// ---- pure HUD-text helpers (exported so verify-uxflow can run 'em headless) ----

// quest tracker lines -> the HUD chips' HTML. Pure: lines come from quests.trackerLines().
export function trackerHTML(lines) {
  let html = '';
  for (const line of (lines || []).slice(0, 4)) {
    const mark = line.dracArc ? '† ' : line.arc ? '★ ' : '';
    html += `<div class="tq"><b>${mark}${line.title}</b><br>${line.text}</div>`;
  }
  return html;
}

// The station departure chip: the next timetabled calls at a platform -> one chip's HTML,
// in the quest-tracker idiom (rendered into the same HUD column by updateTracker). Pure —
// verify-econrobust feeds it cooked departures headless.
//   name: the station's name
//   deps: [{ dest, eta }] soonest first, eta in SECONDS (<= 2 reads as "stood in now");
//         empty/nowt finite = nothing timetabled in the scan window
//   fare: null omits the fare line; 0 = free (creative); else lumps o' coal to the first dest
export function stationChipHTML(name, deps, fare = null) {
  const fmt = s => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`);
  const good = (deps || []).filter(d => d && d.dest && isFinite(d.eta));
  let body;
  if (!good.length) body = 'no train due for a good while';
  else if (good[0].eta <= 2) body = `next: <b>${good[0].dest}</b> — she’s stood in NOW`;
  else body = `next: <b>${good[0].dest}</b> in <b>${fmt(good[0].eta)}</b>`;
  if (good[1]) body += `, then ${good[1].dest} in ${fmt(good[1].eta)}`;
  const fareBit = (fare == null || !good.length) ? ''
    : fare > 0 ? ` Fare: ${fare}× coal.` : ' Fare: free (creative).';
  return `<div class="tq station">⏱ <b>${name}</b> — ${body}.${fareBit}</div>`;
}

// Before the times are learned the chip nudges the player to ASK — the information
// economy's first tooth: a local tells you the times, then the chip carries them.
export function stationChipUnknownHTML(name) {
  return `<div class="tq station">⏱ <b>${name}</b> — tha'll want to ask a body for t' train times.</div>`;
}

// compass bearing + distance from (px,pz) to (x,z), e.g. "NW · 120m".
// Convention matches the minimap an' quests.compassDir: north is +x, east is +z.
export function bearingLabel(px, pz, x, z) {
  const d = Math.hypot(x - px, z - pz) | 0;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const ang = Math.atan2(z - pz, x - px) * 180 / Math.PI;
  return `${dirs[Math.round(((ang + 360) % 360) / 45) % 8]} · ${d}m`;
}

// the "find shelter" (L) toast text. Pure — the caller feeds pre-computed labels:
//   fog: true during the Great Fog map-blackout (bearings are lost, same as t' map)
//   shelter: null | { at: bool, label } — nearest stone moor shelter, if this world has 'em
//   village: null | { name, label }    — nearest village, the fallback roof when it hasn't
//   moorstead: { label }               — always: the way home
export function shelterToast({ fog, shelter, village, moorstead }) {
  if (fog) return 'T’ fog’s too thick to take a bearing — find a <b>wall or waymark stone</b> an’ follow it, or hunker down till it lifts.';
  const parts = [];
  if (shelter) parts.push(shelter.at ? '<b>Moor shelter</b> — tha’s stood at it' : `<b>Nearest shelter</b> — ${shelter.label}`);
  else if (village) parts.push(`<b>${village.name}</b> (nearest village) — ${village.label}`);
  if (moorstead) parts.push(`<b>Moorstead</b> — ${moorstead.label}`);
  return parts.join('<br>');
}

// ---- T' Rambler's Sketchbook (P) — pure caption/filename/frame maths, exported so
// verify-sketchbook can run 'em headless. Only composeSketch (below) touches the DOM. ----

// the caption strip: "<place> · Day <n> · MOORSTEAD" — place falls back to t' High Moor,
// day is floored at 1 (owd saves an' garbage read as Day 1, never Day 0 or NaN)
export function sketchCaption(place, day) {
  const p = (place && String(place).trim()) || 'T’ High Moor';
  const d = Math.max(1, Math.round(Number(day) || 1));
  return `${p} · Day ${d} · MOORSTEAD`;
}

// download filename: moorstead-<place-slug>-day<n>.png — ascii-safe (apostrophes
// straight an' curly drop clean, owt else non-alphanumeric collapses to a dash)
export function sketchFilename(place, day) {
  const p = (place && String(place).trim()) || 'T’ High Moor';
  const slug = p.toLowerCase().replace(/[‘’']/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'moor';
  const d = Math.max(1, Math.round(Number(day) || 1));
  return `moorstead-${slug}-day${d}.png`;
}

// frame geometry for a w×h scene shot: a warm mount border all round, a deeper strip
// below for the caption, and a thin double rule floating in the mount around the plate.
// Pure numbers only — the verify script checks the nesting (photo inside inner rule
// inside outer rule inside mount) without a canvas in sight.
export function sketchFrameGeom(w, h) {
  const border = Math.max(24, Math.round(Math.min(w, h) * 0.05)); // the sepia-cream mount
  const capH = Math.max(34, Math.round(border * 1.4));            // caption strip below t' plate
  const W = w + border * 2, H = h + border * 2 + capH;
  const photo = { x: border, y: border, w, h };
  const gapIn = Math.max(5, Math.round(border * 0.3));            // plate edge -> inner rule
  const gapOut = gapIn + 4;                                       // ...and t' outer rule, 4px beyond
  const ruleInner = { x: photo.x - gapIn, y: photo.y - gapIn, w: w + gapIn * 2, h: h + gapIn * 2 };
  const ruleOuter = { x: photo.x - gapOut, y: photo.y - gapOut, w: w + gapOut * 2, h: h + gapOut * 2 };
  const ruleBottom = photo.y + photo.h + gapOut;
  const caption = { x: Math.round(W / 2), y: Math.round(ruleBottom + (H - ruleBottom) * 0.55) };
  const fontPx = Math.max(13, Math.round(capH * 0.42));
  return { W, H, border, capH, photo, ruleInner, ruleOuter, caption, fontPx };
}

// Composite the scene canvas into a period sketchbook plate: warm mount, gentle sepia
// wash, vignette, thin double rule, serif small-caps caption. Returns a PNG data-URL.
// DOM-only (needs a 2D canvas) — its maths live in sketchFrameGeom, verified headless.
export function composeSketch(src, place, day, era = '1900') {
  const g = sketchFrameGeom(src.width, src.height);
  const c = document.createElement('canvas');
  c.width = g.W; c.height = g.H;
  const x = c.getContext('2d');
  const vk = era === 'viking';
  x.fillStyle = vk ? '#1d150f' : '#ece0c4';                       // charred oak (900 AD) vs sepia-cream (1900)
  x.fillRect(0, 0, g.W, g.H);
  x.drawImage(src, g.photo.x, g.photo.y);
  x.fillStyle = vk ? 'rgba(22,30,44,0.10)' : 'rgba(90,62,24,0.12)';
  x.fillRect(g.photo.x, g.photo.y, g.photo.w, g.photo.h);
  const cx = g.W / 2, cy = g.photo.y + g.photo.h / 2;             // tasteful vignette
  const v = x.createRadialGradient(cx, cy, Math.min(g.photo.w, g.photo.h) * 0.45,
    cx, cy, Math.hypot(g.photo.w, g.photo.h) / 2);
  v.addColorStop(0, vk ? 'rgba(10,14,22,0)' : 'rgba(30,18,6,0)');
  v.addColorStop(1, vk ? 'rgba(10,14,22,0.42)' : 'rgba(30,18,6,0.34)');
  x.fillStyle = v;
  x.fillRect(g.photo.x, g.photo.y, g.photo.w, g.photo.h);
  x.strokeStyle = vk ? '#c99b42' : '#6b5233';                     // rune-gold vs sepia double rule
  x.lineWidth = vk ? 2 : 1.5;
  x.strokeRect(g.ruleOuter.x + 0.5, g.ruleOuter.y + 0.5, g.ruleOuter.w - 1, g.ruleOuter.h - 1);
  x.lineWidth = 1;
  x.strokeRect(g.ruleInner.x + 0.5, g.ruleInner.y + 0.5, g.ruleInner.w - 1, g.ruleInner.h - 1);
  if (vk) {
    // Carved geometric Norse diamond knot accents on the 4 frame corners
    x.fillStyle = '#d4a94e';
    const ro = g.ruleOuter;
    for (const [kx, ky] of [[ro.x, ro.y], [ro.x + ro.w, ro.y], [ro.x, ro.y + ro.h], [ro.x + ro.w, ro.y + ro.h]]) {
      x.beginPath();
      x.moveTo(kx, ky - 5); x.lineTo(kx + 5, ky); x.lineTo(kx, ky + 5); x.lineTo(kx - 5, ky);
      x.closePath(); x.fill();
    }
  }
  x.fillStyle = vk ? '#e5c67a' : '#5a4632';
  x.textAlign = 'center';
  x.font = `small-caps 600 ${g.fontPx}px Georgia, 'Times New Roman', serif`;
  const cap = vk
    ? `${(place && String(place).trim()) || 'Hvítrbýr'} · c. 900 AD · Day ${Math.max(1, Math.round(Number(day) || 1))} · MOORSTEAD`
    : sketchCaption(place, day);
  x.fillText(cap, g.caption.x, g.caption.y);
  return c.toDataURL('image/png');
}

// ---- T' Roll of Honour (notice board) — pure row builder, exported for verify-sketchbook.
// Other ramblers' worn titles don't travel t' wire (remotes carry a name only), so the
// roll lists t' local player alone — no protocol invented here. ----
export const HONOURS_EMPTY = 'No honours yet — t’ moor’s waiting.';

// From a quests-shaped object -> the rows the board renders. Each earned title becomes
// { label: '★ <title>', value, worn }; a final '— none —' row lets t' player go plain.
// No titles at all -> { rows: [], empty: HONOURS_EMPTY }. standing rides along for t' header.
export function buildHonoursRows(q) {
  const titles = (typeof q.earnedTitleList === 'function'
    ? q.earnedTitleList() : (q.earnedTitles || [])).filter(Boolean);
  const standing = typeof q.standingLabel === 'function' ? q.standingLabel() : '';
  if (!titles.length) return { rows: [], empty: HONOURS_EMPTY, standing };
  const rows = titles.map(t => ({ label: `★ ${t}`, value: t, worn: q.wornTitle === t }));
  rows.push({ label: '— none —', value: null, worn: q.wornTitle == null });
  return { rows, empty: null, standing };
}

// ---- T' Moorstead Gazette — pure sheet builder, exported for verify-gazette-stalls.
// Every string in t' payload is BRAIN-BORNE prose: escaped to a fault (escHtml on
// t' lot). Tolerates a missing/empty stories or notices list without complaint. ----
export function buildGazetteHTML(gz) {
  const stories = Array.isArray(gz && gz.stories) ? gz.stories : [];
  const notices = Array.isArray(gz && gz.notices) ? gz.notices : [];
  let html = '<div class="gazette-masthead">THE MOORSTEAD GAZETTE</div>';
  const issueBit = gz && gz.issue != null ? `No. ${escHtml(String(gz.issue))}` : '';
  const dateBit = gz && gz.date ? escHtml(String(gz.date)) : '';
  html += `<div class="gazette-issue">${[issueBit, dateBit].filter(Boolean).join(' &mdash; ')}</div>`;
  if (gz && gz.headline) html += `<div class="gazette-headline">${escHtml(String(gz.headline))}</div>`;
  html += '<div class="gazette-cols"><div class="gazette-stories">';
  if (!stories.length) {
    html += '<div class="gazette-body"><i>Nowt to report this week &mdash; t&rsquo; moor keeps its own counsel.</i></div>';
  }
  for (const s of stories) {
    html += '<div class="gazette-story">' +
      `<div class="gazette-story-title">${escHtml(String((s && s.title) || ''))}</div>` +
      `<div class="gazette-body">${escHtml(String((s && s.body) || ''))}</div></div>`;
  }
  html += '</div><div class="gazette-notices"><div class="gazette-notices-head">NOTICES</div>';
  if (!notices.length) html += '<div class="gazette-body"><i>No notices posted.</i></div>';
  for (const nt of notices) html += `<div class="gazette-notice">${escHtml(String(nt || ''))}</div>`;
  html += '</div></div>';
  return html;
}

// ---- T' Tradin' Post (market stalls v1) — pure offer maths + row builder, exported
// for verify-gazette-stalls. An OFFER is {id, pid, name, give:[[id,n]…], want:[[id,n]…]}:
// items only, no brass, ≤3 stacks a side. Posting escrows the give-goods out of the
// poster's pockets at once (they ride in the offer, held server-side); withdrawing
// brings them home; a taker pays the want-goods over the EXISTING gift mechanism.
// The caps are enforced server-side too (worldsvc/server.py) — these mirror them. ----
export const STALL_MAX_STACKS = 3;   // stacks per side of an offer
export const STALL_MAX_QTY = 999;    // per stack
export const STALL_MAX_MINE = 2;     // open offers one body may keep pinned
export const STALL_MAX_ROOM = 12;    // open offers a room's board holds

// one side of an offer: 1..3 stacks of [id, n], whole numbers, 0 < n <= 999
export function offerStacksOk(stacks) {
  return Array.isArray(stacks) && stacks.length >= 1 && stacks.length <= STALL_MAX_STACKS &&
    stacks.every(s => Array.isArray(s) && s.length === 2 &&
      Number.isInteger(s[0]) && s[0] >= 0 && s[0] < 4096 &&
      Number.isInteger(s[1]) && s[1] > 0 && s[1] <= STALL_MAX_QTY);
}
export function offerShapeOk(offer) {
  return !!offer && offerStacksOk(offer.give) && offerStacksOk(offer.want);
}

// plain {id: n} counts frae inventory slots — pure, no Player needed
export function countsFromSlots(slots) {
  const c = {};
  for (const s of slots || []) if (s && s.n > 0) c[s.id] = (c[s.id] || 0) + s.n;
  return c;
}

// do these counts cover every stack (duplicated ids summed)?
export function hasStacks(counts, stacks) {
  const need = {};
  for (const [id, n] of stacks || []) need[id] = (need[id] || 0) + n;
  return Object.keys(need).every(id => (counts[id] || 0) >= need[id]);
}

// counts ± stacks -> NEW counts object, or null if owt would go negative.
// sign -1 = escrow out (post) / pay (take); sign +1 = return (withdraw) / receive.
export function applyStacks(counts, stacks, sign = -1) {
  const c = { ...counts };
  for (const [id, n] of stacks || []) {
    c[id] = (c[id] || 0) + sign * n;
    if (c[id] < 0) return null;
    if (c[id] === 0) delete c[id];
  }
  return c;
}

// "12× Wool, 4× Iron Ingot" — plain text (escaped by t' row builder below)
export function describeStacks(stacks) {
  return (stacks || []).map(([id, n]) => `${n}× ${itemName(id)}`).join(', ');
}

// one offer row's inner HTML. The name (an' owt else) is RELAY-BORNE — escHtml, always.
export function stallRowHTML(offer) {
  return `<div class="r-name"><b>${escHtml(String((offer && offer.name) || 'A soul'))}</b> offers ` +
    `<b>${escHtml(describeStacks(offer && offer.give))}</b> for <b>${escHtml(describeStacks(offer && offer.want))}</b></div>`;
}

// [warden] Pure: inverts buildBigMap()'s own world->screen projection (w2x/w2y, stored on
// the UI instance as `_mapXf` after every buildBigMap() call). Exported standalone so both
// the admin-panel map click handler AND this headless test can use the exact same maths
// without needing a real UI instance or canvas.
export function bigMapScreenToWorld(mapXf, sx, sy) {
  const { s, offH, offV, minZ, maxX } = mapXf;
  return {
    x: Math.round(maxX - (sy - offV) / s),
    z: Math.round((sx - offH) / s + minZ),
  };
}

function pixURL(pattern, fullColor, dim) {
  const rows = pattern.length, cols = pattern[0].length;
  const c = document.createElement('canvas');
  c.width = cols; c.height = rows;
  const x = c.getContext('2d');
  for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
    const ch = pattern[r][col];
    if (ch === '.') continue;
    x.fillStyle = ch === 'B' ? (dim ? '#5a5248' : '#e8e0d0') : fullColor;
    x.fillRect(col, r, 1, 1);
  }
  return c.toDataURL();
}

export class UI {
  constructor(game) {
    this.game = game;
    this.drag = null;          // item stack on t' cursor
    this.invDirty = true;
    this.minimapTimer = 0;
    this.miningHighlights = [];
    this.miningHighlightUntil = 0;
    this.toastEls = [];
    this.buildPips();
    this.buildDOM();
  }

  buildPips() {
    this.heartFull = pixURL(PIX.heart, '#e02818');
    this.heartHalf = pixURL(PIX.heart, '#7a1810');
    this.heartEmpty = pixURL(PIX.heart, '#3a3530');
    this.foodFull = pixURL(PIX.food, '#c87838');
    this.foodEmpty = pixURL(PIX.food, '#3a3530', true);
    this.tempFull = pixURL(PIX.heart, '#e0962a');
    this.tempHalf = pixURL(PIX.heart, '#7a6030');
    this.tempEmpty = pixURL(PIX.heart, '#5a86b0');
  }

  el(tag, cls, parent, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }

  buildDOM() {
    const body = document.body;

    // ---------- HUD ----------
    this.hud = this.el('div', 'hidden', body); this.hud.id = 'hud';
    this.el('div', '', this.hud).id = 'crosshair';
    this.lockHint = this.el('div', '', this.hud); this.lockHint.id = 'lock-hint'; this.lockHint.textContent = 'Click to look around';
    this.breakCanvas = this.el('canvas', '', this.hud);
    this.breakCanvas.id = 'break-progress';
    this.breakCanvas.width = 46; this.breakCanvas.height = 46;
    this.interactHint = this.el('div', '', this.hud);
    this.interactHint.id = 'interact-hint';
    this.dreadOverlay = this.el('div', '', this.hud);
    this.dreadOverlay.id = 'dread-overlay';
    this.uwOverlay = this.el('div', '', body);
    this.uwOverlay.id = 'underwater-overlay';
    this.eraBanner = this.el('div', 'hidden', body);
    this.eraBanner.id = 'era-banner';
    const dismissArrival=()=>this.eraBanner.classList.add('hidden');
    window.addEventListener('pointerdown',dismissArrival,{passive:true});
    window.addEventListener('keydown',dismissArrival);
    this.stormFlash = this.el('div', '', this.hud);   // white lightning-flash blip (storm controller)
    this.stormFlash.id = 'storm-flash';

    const stats = this.el('div', '', this.hud); stats.id = 'stats';
    this.brassEl = this.el('div', '', stats); this.brassEl.id = 'brass';
    this.heartsEl = this.el('div', '', stats); this.heartsEl.id = 'hearts';
    this.hungerEl = this.el('div', '', stats); this.hungerEl.id = 'hunger';
    this.heartImgs = []; this.foodImgs = [];
    for (let i = 0; i < 10; i++) {
      const h = this.el('img', 'pip', this.heartsEl); h.src = this.heartFull; this.heartImgs.push(h);
      const f = this.el('img', 'pip', this.hungerEl); f.src = this.foodFull; this.foodImgs.push(f);
    }
    this.tempEl = this.el('div', '', stats); this.tempEl.id = 'temperature';
    this.tempImgs = [];
    for (let i = 0; i < 10; i++) {
      const t = this.el('img', 'pip', this.tempEl); t.src = this.tempFull; this.tempImgs.push(t);
    }
    // D5 Task 2: fatigue glyph — one small moon next to the temp bar. Opacity tracks
    // fatigue/20; shown in bairns/free worlds too (penalties are off there, but the
    // plan's call: kids like seeing it), hidden below fatigue 1 and in creative.
    this.fatigueEl = this.el('div', '', stats, '\u{1F319}'); this.fatigueEl.id = 'fatigue';
    this.fatigueEl.title = 'Weariness';

    this.airRow = this.el('div', '', this.hud); this.airRow.id = 'air-row';
    this.bubbles = [];
    for (let i = 0; i < 10; i++) this.bubbles.push(this.el('div', 'bubble', this.airRow));

    this.hotbarEl = this.el('div', '', this.hud); this.hotbarEl.id = 'hotbar';

    const mapBox = this.el('div', '', this.hud); mapBox.id = 'minimap-box';
    this.minimap = this.el('canvas', '', mapBox); this.minimap.id = 'minimap';
    this.minimap.width = 160; this.minimap.height = 160;
    // expanded "peek" map (hold Tab) — a whole-moor overview
    this.mapOverlay = this.el('div', 'hidden', document.body); this.mapOverlay.id = 'big-map';
    const mapInner = this.el('div', '', this.mapOverlay); mapInner.id = 'big-map-inner';
    this.el('div', '', mapInner, 'T&rsquo; Moors &mdash; <span class="dim">hold Tab to peek</span>').id = 'big-map-title';
    this.bigMap = this.el('canvas', '', mapInner); this.bigMap.id = 'big-map-canvas';
    this.bigMap.width = 900; this.bigMap.height = 760;
    this.mapBase = document.createElement('canvas'); // cached static layer
    this.mapBaseKey = null;
    // [warden] a big, interactive travel map: click to drop in, hover for names,
    // live player/train dots. Replaces the cramped 320px admin-panel thumbnail
    // whose blind click was hard to aim (James 2026-07-04: "map too small, click
    // lands wrong"). Built once, shown on demand via openWardenMap().
    this.wardenScreen = this.el('div', 'hidden', document.body); this.wardenScreen.id = 'warden-map';
    this.wardenScreen.style.cssText = 'position:fixed;inset:0;z-index:120;background:rgba(6,8,12,0.88);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;';
    const wmHead = this.el('div', '', this.wardenScreen);
    wmHead.style.cssText = 'display:flex;align-items:center;gap:16px;color:#e8d8a0;font:600 15px system-ui,sans-serif;';
    this.el('span', '', wmHead, '🗺 Warden’s Travel Map');
    this.wardenReadout = this.el('span', '', wmHead, 'move over the map — click to travel');
    this.wardenReadout.style.cssText = 'color:#9fb6c8;font-weight:400;min-width:320px;';
    const wmClose = this.el('button', 'mc', wmHead, 'Close (Esc)');
    wmClose.style.cssText = 'width:auto;min-height:0;padding:4px 12px;margin:0;';
    wmClose.addEventListener('click', () => this.closeWardenMap());
    const wmWrap = this.el('div', '', this.wardenScreen);
    wmWrap.style.cssText = 'position:relative;box-shadow:0 8px 40px rgba(0,0,0,0.6);border-radius:6px;overflow:hidden;';
    this.wardenCanvas = this.el('canvas', '', wmWrap);
    this.wardenCanvas.width = 900; this.wardenCanvas.height = 760;
    this.wardenCanvas.style.cssText = 'display:block;cursor:crosshair;height:min(82vh,760px);width:auto;max-width:95vw;';
    this.el('div', '', this.wardenScreen,
      'Click anywhere to travel · <span style="color:#5ad0ff">●</span> live players · <span style="color:#ffd98a">▮</span> trains · <span style="color:#caa84a">●</span> towns · <span style="color:#fff">▲</span> you')
      .style.cssText = 'color:#8a97a5;font:400 12px system-ui,sans-serif;';
    this.wardenCanvas.addEventListener('mousemove', (e) => this._wardenHover(e));
    this.wardenCanvas.addEventListener('click', (e) => this._wardenClick(e));
    this._wardenOpen = false; this._wardenHoverFeat = null; this._wardenCursor = null; this._wardenMarker = null; this._wardenRaf = null;
    this._wardenKey = (e) => { if (e.key === 'Escape' && this._wardenOpen) { e.stopPropagation(); e.preventDefault(); this.closeWardenMap(); } };
    // ride-camera switcher — shown while riding the train; keys 1/2/3 pick the view
    this.rideViewMenu = this.el('div', '', document.body); this.rideViewMenu.id = 'ride-view-menu';
    this.rideViewMenu.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);display:none;gap:7px;z-index:60;pointer-events:none;font:600 13px system-ui,sans-serif';
    this._rideChips = {};
    for (const [k, lbl] of [['seat', '1 · On board'], ['driver', '2 · Driver'], ['overhead', '3 · Overhead']]) {
      const c = this.el('div', '', this.rideViewMenu, lbl);
      c.style.cssText = 'padding:5px 12px;border-radius:7px;background:rgba(22,17,12,0.7);color:#cdbf9a;border:1px solid rgba(0,0,0,0.5);box-shadow:0 1px 4px rgba(0,0,0,0.45);white-space:nowrap';
      this._rideChips[k] = c;
    }
    this.mapInfo = this.el('div', '', mapBox); this.mapInfo.id = 'map-info';

    this.toastBox = this.el('div', '', this.hud); this.toastBox.id = 'toasts';
    this.keyHints = this.el('div', '', this.hud); this.keyHints.id = 'key-hints';
    this._keyHintsEra = null;

    // shared-moor chat line (T to talk)
    this.netChatRow = this.el('div', 'hidden', this.hud); this.netChatRow.id = 'net-chat';
    this.netChatInput = this.el('input', 'chat-input', this.netChatRow);
    this.netChatInput.placeholder = 'Say summat to t\u2019 moor... (Enter sends, Esc shuts up)';
    this.netChatInput.maxLength = 200;
    this.vignette = this.el('div', '', body); this.vignette.id = 'hurt-vignette';
    this.coldVignette = this.el('div', '', body); this.coldVignette.id = 'cold-vignette';

    this.tooltip = this.el('div', 'hidden', body); this.tooltip.id = 'tooltip';
    document.addEventListener('mousemove', e => {
      this.tooltip.style.left = (e.clientX + 14) + 'px';
      this.tooltip.style.top = (e.clientY + 10) + 'px';
      if (this.dragEl) {
        this.dragEl.style.left = (e.clientX - 20) + 'px';
        this.dragEl.style.top = (e.clientY - 20) + 'px';
      }
    });

    // ---------- title (Split-Screen Dual-Era Portal: c. 900 AD Viking Age <-> 1900 Victorian Moors) ----------
    this.titleScreen = this.el('div', 'overlay', body); this.titleScreen.id = 'title-screen';
    const scene = this.el('div', 'title-scene', this.titleScreen);
    this.flyoverCanvas = this.el('canvas', 'title-flyover', scene);
    this.el('div', 'title-scrim', scene);

    // Top compact masthead + links
    const titleTop = this.el('div', 'title-top', this.titleScreen);
    const titleBrand = this.el('div', 'title-brand', titleTop);
    this.el('div', 'title-crest', titleBrand, 'THE REAL NORTH YORK MOORS &middot; TWO AGES &middot; ONE LANDSCAPE');
    const brandRow = this.el('div', 'title-brand-row', titleBrand);
    this.el('h1', 'title', brandRow, 'Moorstead');
    const freeplayEntry = this.el('a', 'freeplay-entry', brandRow, 'Family Free Play');
    freeplayEntry.href = '/freeplay';
    this.el('div', 'title-credit', titleBrand, '&#x1F6E0;&#xFE0F; Built &amp; playtested by the family');

    const titleLinks = this.el('div', 'title-links', this.titleScreen);
    this.whatsNewBtn = this.el('button', 'about-btn whatsnew-btn', titleLinks, '&#x2726; What&rsquo;s New');
    this.aboutBtn = this.el('a', 'about-btn', titleLinks, 'About');
    this.aboutBtn.href = '/about.html'; this.aboutBtn.rel = 'noopener';
    this.feedbackBtn = this.el('button', 'about-btn feedback-btn', titleLinks, 'Feedback &amp; bugs');
    this.btnAdminLink = this.el('button', 'about-btn', titleLinks, 'Admin');

    // "What's New" showcase modal (highlights Viking Age relaunch + Graphics + Free Play NPCs)
    this.whatsNewOverlay = this.el('div', 'overlay hidden', body);
    const wnPanel = this.el('div', 'panel whatsnew-panel', this.whatsNewOverlay);
    this.el('div', 'inv-title', wnPanel, '&#x2726; What&rsquo;s New in Moorstead');
    this.el('div', 'muted-note', wnPanel, 'Now spanning two ages on the exact same North York Moors &mdash; 100% procedural:');
    const wnGrid = this.el('div', 'whatsnew-grid', wnPanel);
    for (const [tag, heading, bodyTxt] of [
      ['NEW · c. 900 AD', 'Peak Viking Age (Danelaw & Kingdom of Jórvík)',
        'Play the entire North York Moors a thousand years earlier: zero railways, denser oak forests, timber longhouses, mead halls with heraldic shields, bog-iron bloomeries, runestones, Hacksilver (⚖ øre), and a coastal timber signal beacon.'],
      ['NEW · Longships', 'Coastal Viking Drakkars & Viking Multiplayer',
        'Dragon-prowed longships with striped wool sails, 12 shields, dipping oars, stern braziers, and Lur horns sail between Stǫð, Hvítrbýr & Fylingavíkr — plus dedicated Viking Multiplayer rooms!'],
      ['Sky & Light', 'Golden Hour, Volumetric Clouds & Valley Mist',
        'Self-shadowing cumulus clouds, copper golden-hour sun shafts, valley mist pooling in low dales, baked amber lantern light pools, and 4-pane mullioned candlelight windows.'],
      ['Living Water', 'Weirs, North Sea Surf, Rain-Rings & Wakes',
        'Shoreward North Sea swell and breaking surf foam off Whitby/Hvítrbýr, foaming river weirs, rain-spate darkening, concentric raindrop rings, and boat/longship stern wakes.'],
      ['Living Travel', 'Mounted Riders & Calm Stations',
        'Villagers ride moorland ponies across multi-village lanes (even more in 900 AD!) while 1900 train stations stay natural with strict platform caps.'],
      ['Free Play Towns', '20 Spawnable Town Folk (inc. Vikings!) & Local 4B AI',
        'Press P in Free Play to populate your builds with Victorian & Viking folk (Jarl, Huscarl, Shieldmaiden, Skald, Völva Seeress, Horse Rider & animals), then press T to talk via the local 4B AI.'],
    ]) {
      const card = this.el('div', 'wn-card', wnGrid);
      this.el('div', 'wn-tag', card, tag);
      this.el('div', 'wn-head', card, heading);
      this.el('p', 'wn-body', card, bodyTxt);
    }
    const wnClose = this.el('button', 'mc', wnPanel, 'Back to Moorstead');
    wnClose.addEventListener('click', () => this.whatsNewOverlay.classList.add('hidden'));
    this.whatsNewBtn.addEventListener('click', () => this.whatsNewOverlay.classList.remove('hidden'));
    this.whatsNewOverlay.addEventListener('click', (e) => { if (e.target === this.whatsNewOverlay) this.whatsNewOverlay.classList.add('hidden'); });

    // Split-Screen Dual-Era Stage: Left = c. 900 AD Viking Age | Open 3D Window | Right = 1900 Victorian Moors
    const splitStage = this.el('div', 'era-split-stage', this.titleScreen);

    // ---- LEFT PORTAL: c. 900 AD VIKING AGE ----
    this.eraCardViking = this.el('div', 'era-card era-viking', splitStage);
    this.el('div', 'era-badge era-badge-viking', this.eraCardViking, '&#x2694;&#xFE0F; c. 900 AD &middot; DANELAW');
    this.el('h2', 'era-title', this.eraCardViking, 'Viking Age');
    this.el('div', 'era-sub', this.eraCardViking, 'Kingdom of J&oacute;rv&iacute;k &middot; Hvítrbýr &amp; Danabýr');
    this.el('p', 'era-desc', this.eraCardViking,
      'Wilder oak dales, timber longhouses, mead halls, dragon longships sailing the North Sea, bog-iron bloomeries, runestones, Hacksilver (&oslash;re), and Norse 4B AI folk.');
    this.btnPreviewViking = this.el('button', 'era-preview-btn', this.eraCardViking, '&#x1F441; Preview 900 AD Live');
    this.vikingPlayBox = this.el('div', 'era-actions hidden', this.eraCardViking);
    this.btnSharedViking = this.el('button', 'mc mc-viking', this.vikingPlayBox, '&#x2694;&#xFE0F; Multiplayer &mdash; Viking Moor');
    this.btnContinueViking = this.el('button', 'mc mc-viking-sec', this.vikingPlayBox, '&#x1F6E1;&#xFE0F; Continue Viking Solo');
    this.btnNewViking = this.el('button', 'mc mc-viking-sec', this.vikingPlayBox, '&#x26F5; New Viking World');

    // ---- CENTER AUTH / ACCOUNT OVERLAY (between the two portals, unlocked once for BOTH eras) ----
    const centerCol = this.el('div', 'era-center-col', splitStage);
    this.adminLoginBox = this.el('div', 'admin-login-box era-auth-card hidden', centerCol);
    this.adminLoginKey = this.el('input', 'seed', this.adminLoginBox);
    this.adminLoginKey.placeholder = 'Warden key';
    this.adminLoginKey.type = 'password';
    this.btnAdminGo = this.el('button', 'mc', this.adminLoginBox, 'Enter as Warden');
    this.adminLoginErr = this.el('div', 'login-err', this.adminLoginBox, '');

    this.loginBox = this.el('div', 'login-box era-auth-card', centerCol);
    this.el('div', 'login-title', this.loginBox, 'Choose thy name to enter 900 AD or 1900');
    this.loginCode = this.el('input', 'seed', this.loginBox);
    this.loginCode.placeholder = 'Invite code (like heather-yow-42)';
    this.loginName = this.el('input', 'seed', this.loginBox);
    this.loginName.placeholder = 'Thi name';
    this.loginName.maxLength = 24;
    this.btnLogin = this.el('button', 'mc', this.loginBox, 'Come On In');
    this.loginErr = this.el('div', 'login-err', this.loginBox, '');
    this.loginGuest = this.el('button', 'mc login-guest', this.loginBox, 'Play solo without an invite');
    this.loginBox.prepend(this.loginGuest);
    this.wardenKey = this.el('input', 'seed hidden', this.loginBox);
    this.wardenKey.placeholder = 'Warden key';
    this.btnWarden = this.el('button', 'mc hidden', this.loginBox, 'Enter as Warden');
    this.requestToggle = this.el('div', 'muted-note login-request-toggle', this.loginBox,
      'want a proper invite? <u>request one</u>');
    this.requestBox = this.el('div', 'request-box hidden', this.loginBox);
    this.el('div', 'login-title', this.requestBox, 'Ask for an adult invite');
    this.el('div', 'muted-note', this.requestBox,
      'Children&rsquo;s worlds aren&rsquo;t requested here. I&rsquo;ll email thee a code if there&rsquo;s a spot.');
    this.requestEmail = this.el('input', 'seed', this.requestBox);
    this.requestEmail.type = 'email';
    this.requestEmail.placeholder = 'Thi email address';
    this.requestEmail.maxLength = 120;
    this.requestName = this.el('input', 'seed', this.requestBox);
    this.requestName.placeholder = 'Thi name (optional)';
    this.requestName.maxLength = 24;
    this.requestNote = this.el('input', 'seed', this.requestBox);
    this.requestNote.placeholder = 'Short note (optional)';
    this.requestNote.maxLength = 200;
    this.btnRequest = this.el('button', 'mc', this.requestBox, 'Send Request');
    this.requestErr = this.el('div', 'login-err', this.requestBox, '');
    this.requestOk = this.el('div', 'request-ok hidden', this.loginBox, '');

    const accountPill = this.el('div', 'era-account-pill', centerCol);
    this.whoBox = this.el('div', 'login-who hidden', accountPill, '');
    this.btnHow = this.el('button', 'era-how-btn', accountPill, 'Ow Ter Play');
    const steadsStrip = this.el('div', 'steads-strip', accountPill);
    steadsStrip.innerHTML = 'THE STEADS &mdash; '
      + '<a href="https://www.saltstead.app" rel="noopener">saltstead</a> &middot; '
      + '<a href="https://www.marsstead.app" rel="noopener">marsstead</a> &middot; '
      + '<a href="https://www.steadgames.com" rel="noopener">steadgames</a>';

    // ---- RIGHT PORTAL: c. 1900 VICTORIAN MOORS ----
    this.eraCard1900 = this.el('div', 'era-card era-1900', splitStage);
    this.el('div', 'era-badge era-badge-1900', this.eraCard1900, '&#x1F682; c. 1900 &middot; VICTORIAN MOORS');
    this.el('h2', 'era-title', this.eraCard1900, '1900 Moors');
    this.el('div', 'era-sub', this.eraCard1900, 'North Eastern Railway &middot; Whitby &amp; Eskdale');
    this.el('p', 'era-desc', this.eraCard1900,
      'Steam trains on OS-surveyed lines, stone cottages, cosy pubs, moorland ponies, shillings (&#x00A4;), quarries, and a hundred Victorian 4B AI villagers.');
    this.btnPreview1900 = this.el('button', 'era-preview-btn', this.eraCard1900, '&#x1F441; Preview 1900 Live');
    this.vicPlayBox = this.el('div', 'era-actions hidden', this.eraCard1900);
    this.btnShared = this.el('button', 'mc mc-1900', this.vicPlayBox, '&#x1F310; Multiplayer &mdash; 1900 Moor');
    this.btnContinue = this.el('button', 'mc mc-1900-sec', this.vicPlayBox, '&#x1F3E1; Continue 1900 Solo');
    this.btnNew = this.el('button', 'mc mc-1900-sec', this.vicPlayBox, '&#x2728; New 1900 World');

    // Bottom Dual-Era Interactive Vista Switcher + Engraved Plate Caption
    const plateDock = this.el('div', 'title-plate-dock', this.titleScreen);
    this.titlePlateCaption = this.el('div', 'title-plate-caption', plateDock, '');
    this.titlePlateBar = this.el('div', 'title-plate-bar', plateDock);
    this._plateBtns = [];
    this.setTitlePlates = (scenes, onPick) => {
      this.titlePlateBar.innerHTML = '';
      this._plateBtns = scenes.map((sc, i) => {
        const eraCls = sc.era === 'viking' ? ' plate-viking' : ' plate-1900';
        const b = this.el('button', 'title-plate-btn' + eraCls + (i === 0 ? ' active' : ''), this.titlePlateBar, sc.label || sc.caption);
        b.type = 'button';
        b.addEventListener('click', () => onPick(i));
        return b;
      });
    };
    this.setActiveTitlePlate = (idx, activeEra) => {
      this._plateBtns.forEach((b, i) => b.classList.toggle('active', i === idx));
      if (this.eraCardViking && this.eraCard1900 && activeEra) {
        this.eraCardViking.classList.toggle('previewing', activeEra === 'viking');
        this.eraCard1900.classList.toggle('previewing', activeEra !== 'viking');
      }
    };
    this.el('div', 'title-foot', this.titleScreen, 'Procedurally generated &middot; zero external asset files &middot; local 4B AI &middot; <a href="/about.html?tab=security" style="color:#d8b95a">Security &amp; privacy</a>');

    this.compactTitle = mountCompactTitle(this);

    // ---------- pause ----------
    this.pauseScreen = this.el('div', 'overlay hidden', body);
    const pp = this.el('div', 'panel', this.pauseScreen);
    pp.style.cssText='max-height:90dvh;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y';
    this.el('div', 'inv-title', pp, 'Hod On a Minute (Paused)');
    this.btnResume = this.el('button', 'mc', pp, 'Back to t&rsquo; Moor');
    this.homeNote = this.el('div','r-needs home-note',pp);
    this.btnProjects = this.el('button','mc mc-base-btn',pp,'Home projects');
    this.btnSetBase = this.el('button', 'mc mc-base-btn', pp, '&#x1F6A9; Set Base Flag Here (B)');
    this.btnGoBase = this.el('button', 'mc hidden', pp, '&#x1F3E0; Return to Flagged Base');
    this.btnSave = this.el('button', 'mc', pp, 'Save T&rsquo; World');
    this.btnCreative = this.el('button', 'mc', pp, 'Toggle Creative Mode');
    this.btnWardrobe = this.el('button', 'mc', pp, 'Dress Thissen'); // player customisation
    this.btnTouch = this.el('button', 'mc', pp, 'Touch controls: Auto');
    // Fine (shadows, tone mapping, bloom) / Plain (today's fast pipeline) — wired in
    // main.bindEvents, persisted in localStorage ('moorcraft-gfx'), label set by applyQuality
    this.btnGfx = this.el('button', 'mc', pp, 'Graphics: Fine');
    this.adminPanel = this.el('div', 'admin-panel hidden', pp); // filled by t' game for parish wardens
    this.btnHow2 = this.el('button', 'mc', pp, 'Ow Ter Play');
    this.btnQuit = this.el('button', 'mc', pp, 'Give Up &amp; Go Home (Save &amp; Quit)');

    // ---------- dress thissen (player customisation) ----------
    this.buildWardrobe(body);

    // ---------- Field Guide / Ow Ter Play (era-aware tabbed guide) ----------
    this.howScreen = this.el('div', 'overlay hidden', body);
    const hp = this.el('div', 'panel how-panel', this.howScreen);
    this.howTitle = this.el('div', 'inv-title', hp, 'Moorstead Field Guide');
    this.howTabs = this.el('div', 'how-tabs', hp);
    this.howContent = this.el('div', 'how-content', hp);
    this._howEraBuilt = null;
    this.buildHowSections('1900');
    this.btnHowClose = this.el('button', 'mc', hp, 'Begin Exploring');

    // ---------- feedback & bugs ----------
    this.feedbackScreen = this.el('div', 'overlay hidden', body);
    const fp = this.el('div', 'panel feedback-panel', this.feedbackScreen);
    this.el('div', 'inv-title', fp, 'Feedback &amp; bugs');
    this.el('div', 'muted-note', fp,
      'Tell me what went wrong or what tha&rsquo;d like improved. I&rsquo;ll save the page, browser, and any game details with it.');
    const fbKind = this.el('div', 'feedback-kind', fp);
    fbKind.innerHTML =
      '<label><input type="radio" name="fb-kind" value="bug" checked> Bug</label>' +
      '<label><input type="radio" name="fb-kind" value="feedback"> Feedback</label>';
    this.feedbackEmail = this.el('input', 'seed', fp);
    this.feedbackEmail.type = 'email';
    this.feedbackEmail.placeholder = 'Email (optional, if tha wants a reply)';
    this.feedbackEmail.maxLength = 120;
    this.feedbackMessage = this.el('textarea', 'seed feedback-msg', fp);
    this.feedbackMessage.placeholder = 'What happened? Steps to reproduce help for bugs.';
    this.feedbackMessage.maxLength = 2000;
    this.feedbackMessage.rows = 6;
    this.feedbackErr = this.el('div', 'login-err', fp, '');
    this.feedbackOk = this.el('div', 'request-ok hidden', fp, '');
    this.btnFeedbackSend = this.el('button', 'mc', fp, 'Send to t&rsquo; parish ledger');
    this.btnFeedbackClose = this.el('button', 'mc', fp, 'Cancel');

    // ---------- death ----------
    this.deathScreen = this.el('div', 'overlay hidden', body); this.deathScreen.id = 'death-screen';
    this.deathTitle = this.el('h1', '', this.deathScreen, 'Tha&rsquo;s Deead!');
    this.deathCause = this.el('div', '', this.deathScreen); this.deathCause.id = 'death-cause';
    this.deathLossNote = this.el('div', 'muted-note death-loss hidden', this.deathScreen);
    this.deathBaseTip = this.el('div', 'muted-note death-base-tip', this.deathScreen,
      'Tip: Press <b>B</b> on open ground (or place a <b>Base Flag</b>) to mark your own base &mdash; you&rsquo;ll always respawn right beside your flag.');
    this.btnRespawn = this.el('button', 'mc', this.deathScreen, 'Wake on the Moor (Respawn)');
    this.btnDeathQuit = this.el('button', 'mc', this.deathScreen, 'Quit to Title');

    // ---------- inventory ----------
    this.invScreen = this.el('div', 'overlay hidden', body);
    this.invPanel = this.el('div', 'panel', this.invScreen);

    // ---------- range (smelting) ----------
    this.rangeScreen = this.el('div', 'overlay hidden', body);
    this.rangePanel = this.el('div', 'panel', this.rangeScreen);

    // ---------- villager chat ----------
    this.chatScreen = this.el('div', 'overlay hidden', body);
    const cp = this.el('div', 'panel chat-panel', this.chatScreen);
    const ch = this.el('div', 'chat-head', cp);
    this.chatName = this.el('div', 'inv-title', ch, 'Villager');
    this.chatTier = this.el('div', 'chat-tier', ch, '');
    this.chatMsgs = this.el('div', 'chat-msgs', cp);
    this.chatQuestRow = this.el('div', 'chat-quest-row', cp);
    this.chatNameRow = this.el('div', 'chat-input-row hidden', cp);
    this.chatNameInput = this.el('input', 'chat-input', this.chatNameRow);
    this.chatNameInput.placeholder = 'What do they call thee?';
    this.chatNameInput.maxLength = 24;
    this.btnSetName = this.el('button', 'mc chat-btn', this.chatNameRow, 'That&rsquo;s me');
    this.chatInputRow = this.el('div', 'chat-input-row', cp);
    this.chatInput = this.el('input', 'chat-input', this.chatInputRow);
    this.chatInput.placeholder = 'Say summat...';
    this.chatInput.maxLength = 240;
    this.btnChatSend = this.el('button', 'mc chat-btn', this.chatInputRow, 'Say');
    this.btnChatGive = this.el('button', 'mc chat-btn', this.chatInputRow, 'Give');
    this.btnChatClose = this.el('button', 'mc chat-btn', this.chatInputRow, 'Ta-ra');
    this.el('div', 'chat-hint', cp,
      'Chats an&rsquo; gifts build friendship: Stranger &rarr; Acquaintance &rarr; Friendly &rarr; Friend &rarr; Close friend. ' +
      'Friends remember thee, gossip travels, an&rsquo; they&rsquo;ll press presents on thee as tha rises. <b>Give</b> hands ower whatever&rsquo;s in thi hand.');

    // drag icon follows cursor
    this.dragEl = this.el('div', 'drag-icon hidden', body);

    // ---------- parish notice board / quest journal ----------
    this.boardScreen = this.el('div', 'overlay hidden', body);
    this.boardPanel = this.el('div', 'panel board-panel', this.boardScreen);

    this.museumScreen = this.el('div', 'overlay hidden', body);
    this.museumPanel = this.el('div', 'panel museum-panel', this.museumScreen);

    // ---------- pub games (D4): challenge prompt + the board panel ----------
    this.gameScreen = this.el('div', 'overlay hidden', body);
    this.gamePanel = this.el('div', 'panel game-panel', this.gameScreen);

    // ---------- inn notes board (D6) ----------
    this.notesScreen = this.el('div', 'overlay hidden', body);
    this.notesPanel = this.el('div', 'panel board-panel', this.notesScreen);

    // ---------- HUD quest tracker ----------
    this.tracker = this.el('div', '', this.hud);
    this.tracker.id = 'quest-tracker';

    // ---------- sleeping ----------
    this.sleepScreen = this.el('div', 'overlay sleep-overlay hidden', body);
    const slp = this.el('div', '', this.sleepScreen);
    slp.className = 'sleep-inner';
    this.sleepTitle = this.el('div', 'sleep-title', slp, 'Tha sleeps...');
    this.sleepText = this.el('div', 'sleep-sub', slp, '');
    const wake = this.el('button', 'mc sleep-wake', slp, 'Get up');   // keyboard-free exit (touch can't press N/Esc)
    wake.addEventListener('click', () => this.game.cancelSleep('Up an’ about again, then.'));

    // ---------- loading ----------
    this.loadingScreen = this.el('div', 'overlay hidden', body);
    this.el('div', 'panel', this.loadingScreen, '<div class="inv-title">Walkin&rsquo; up onto t&rsquo; moor...</div>');
  }

  // ============ Field Guide sections (era-aware) ============
  buildHowSections(era = '1900') {
    const vk = era === ERA_VIKING;
    this._howEraBuilt = era;
    const benchName = vk ? 'Timber Workbench' : 'Joiner’s Bench';
    const quickStart = `
<div class="guide-grid">
  <div class="guide-card">
    <h4>Move, Swim &amp; Dive</h4>
    <div class="guide-row"><div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div><span>Walk &amp; swim</span></div>
    <div class="guide-row"><div><kbd>Z</kbd></div><span>Sprint</span></div>
    <div class="guide-row"><div><kbd>Space</kbd></div><span>Jump / Swim up</span></div>
    <div class="guide-row"><div><kbd>Shift</kbd></div><span>Sneak / Dive underwater</span></div>
    <div class="guide-row"><div><kbd>B</kbd></div><span>Plant / move Base Flag (Respawn)</span></div>
    <div class="guide-row"><div><kbd>Tab</kbd></div><span>Hold for full map &amp; Base Flag</span></div>
    <div class="guide-row"><div><kbd>1</kbd>&ndash;<kbd>9</kbd></div><span>Select hotbar item</span></div>
  </div>
  <div class="guide-card">
    <h4>How to Craft Tools</h4>
    <ol class="guide-steps">
      <li>Hold <b>Left-Click</b> on any tree trunk to fell timber.</li>
      <li>Press <kbd>E</kbd> to open your <b>Pack</b> &rarr; craft <b>Planks</b>, <b>Sticks</b> &amp; a <b>${benchName}</b>.</li>
      <li><b>Right-Click</b> to place the ${benchName}, stand beside it, and press <kbd>E</kbd> (<b>Tools</b> tab) to craft your <b>Pickaxe, Axe &amp; Sword</b>.</li>
      <li>Mine <b>Gritstone</b> &amp; <b>Ironstone</b> to upgrade to stronger tools.</li>
    </ol>
  </div>
  <div class="guide-card">
    <h4>${vk ? 'Danelaw c. 900 AD' : 'Yorkshire Moors c. 1900'}</h4>
    <ol class="guide-steps">
      <li>Walk up to any ${vk ? 'Norse settler' : 'villager'} and press <kbd>T</kbd> (or <b>Right-Click</b>) to talk.</li>
      ${vk
        ? `<li>Head to coastal <b>Hvítrbýr</b> and press <kbd>F</kbd> near a <b>Viking Longship</b> to sail the North Sea.</li>
      <li>Trade in <b>&#9878; øre</b> &amp; explore wild dales, coastal kelp beds, and rivers.</li>`
        : `<li>Check a <b>Parish Notice Board</b> (or press <kbd>Q</kbd> empty-handed) for jobs &amp; deeds.</li>
      <li>Catch the <b>NYMR Steam Train</b> at any station along the dale.</li>`}
      <li>Press <kbd>B</kbd> anywhere (or place your <b>Base Flag</b>) to set your personal <b>respawn point</b> &amp; light up a golden home beacon!</li>
      <li>Press <kbd>H</kbd> or <kbd>?</kbd> anytime to reopen this Field Guide; <kbd>&#96;</kbd> / <kbd>Esc</kbd> for Pause &amp; Settings.</li>
    </ol>
  </div>
</div>`;

    const S = {
      'Quick Start': quickStart,
      'First Day': `
<h3>${vk ? 'Your first day in Danelaw Northumbria (c. 900 AD):' : 'You have just moved to Moorstead. Here is your first day, sorted:'}</h3>
<ol>
<li><b>Click the screen</b> to look around. Walk up to a ${vk ? 'Norse settler' : 'villager'} (their name floats overhead) and press <b>T</b> or <b>right-click</b> to speak.</li>
<li><b>Fell a tree</b> (hold left-click on the trunk) to gather timber. Press <b>E</b> to open your pack, craft <b>Planks</b>, then <b>Sticks</b>, and then a <b>${benchName}</b>. Place it (right-click) and stand beside it to unlock tools and advanced gear.</li>
<li>Hew stone with a <b>wooden pickaxe</b>, then forge a <b>gritstone sword and pickaxe</b> (use the <b>Tools</b> tab in your pack).</li>
<li>Gather food for your pack: pick glinting <b>bilberry bushes</b> in summer, fish in rivers or the sea, or cook meat at a ${vk ? 'hearth firepit' : 'range'}.</li>
${vk
  ? '<li>Sail from <b>Hvítrbýr</b> aboard a coastal <b>longship</b> (press <b>F</b> nearby), or explore the sunken kelp forests and flowing River Esk underwater (hold <b>Shift</b> to dive).</li>'
  : '<li>Check the <b>parish notice board</b> by the village cross (or press <b>Q</b> with empty hands) and take a job or two.</li>'}
<li>When twilight falls, <b>return to a settlement</b> or kindle a torch — night creatures keep clear of village bounds and live flame.</li>
</ol>
<p class="how-note"><b>If you fall:</b> your tools and tamed animals are always safe. On the open moor you lose half your carried materials and coins (on Free Moor you keep everything).</p>`,

      'Controls': `
<div class="controls-list">
<b>Mouse</b> Look around<br>
<b>Left click</b> Dig / fell timber (hold) · Attack<br>
<b>Right click</b> Place block · Eat food · Talk · Use workbench, hearth &amp; board<br>
<b>W A S D</b> Walk &amp; swim<br>
<b>Z</b> Sprint<br>
<b>Space</b> Jump / Swim up (double-tap to fly in Creative)<br>
<b>Shift</b> Sneak (edge-safe) / Dive underwater<br>
<b>1&ndash;9 / wheel</b> Select hotbar slot<br>
<b>E</b> Open Pack &amp; Crafting (filter by Tools, Building, Camp &amp; Gear)<br>
<b>B</b> Plant or move your Base Flag right where you stand (sets Respawn Point &amp; golden sky beacon)<br>
<b>T</b> Talk to villager in view / Village chat<br>
<b>Tab</b> Hold to view full map of the Moors &amp; coast<br>
<b>F</b> ${vk ? 'Board / disembark Viking Longship · Mount / dismount pony' : 'Mount / dismount pony · Shovel coal on train'}<br>
<b>Q</b> Journal / Notice Board · <b>Shift + Q</b> drops one ordinary item<br>
<b>N</b> Sleep at night (under a roof near light)<br>
<b>L</b> Find nearest shelter bearing &amp; distance<br>
<b>H / ?</b> Open or close this Field Guide (when no sheepdog is active)<br>
<b>M</b> Mute / unmute sound · <b>P</b> Save framed sketch<br>
<b>&#96; / Esc</b> Pause menu &amp; Graphics/Creative settings
</div>
<p class="how-note">Creative mode can be toggled in the pause menu for flight, instant building, and categorized access to all blocks and tools.</p>`,

      'Staying Alive': `
<h3>Health, hunger, and hazards</h3>
<ul>
<li><b>Hunger</b> drains as you walk, sprint, jump, and dig. Below 6 hunger bars you cannot sprint; at zero hunger, your health drains down to half a heart. Eat food by right-clicking it: bilberries (+3), raw mutton (+3), <b>roast mutton (+8)</b>, or grouse. Cook food on a range.</li>
<li><b>Health</b> regenerates automatically when you are well fed (16+ hunger). Otherwise, eat, wait, or stay out of danger.</li>
<li><b>Falling</b> from heights past 3 blocks causes damage. In <b>water</b>, you can swim (Space), but your air bubbles will deplete—surface before they do.</li>
<li><b>Keep dry.</b> Getting caught in the rain or wading through deep streams will cause you to become <b>soaked through</b>. While soaked, you cannot rest or heal, and you burn food faster to stay warm. Stand <b>under a roof or near a fire</b> to dry off quickly.</li>
<li><b>Bogs</b> on the high moor are dark, dangerous pools of peat. They will trap and sink you. Skirt around them or sprint-jump across if you must.</li>
<li><b>Nighttime</b> belongs to the <b>barghest</b> (a giant black hound with eyes like burning coals) and <b>boggarts</b> (mud creatures from the mires). They roam from dusk till dawn on the open moor. <b>Moorstead's ground is hallowed and safe; night monsters will not set foot on it.</b> You can sprint faster than a barghest, but only just.</li>
<li><b>Monsters fear flame.</b> Craft <b>torches</b> (1 stick + 1 coal = 4, no bench needed). A <b>placed</b> torch or lantern wards off all but the strongest monsters within a 9-block radius and prevents them from spawning nearby. A torch <b>in your hand</b> lights your way and scares off boggarts, but a barghest is bolder.</li>
<li><b>The storm lantern.</b> Craft one at a bench (2 iron ingots + 1 coal): a paraffin <b>hurricane lamp</b>, its flame safe behind a glass globe. Held in hand it throws a wide, warm light, and it counts as a <b>burning light</b>, not a mere torch &mdash; <b>boggarts AND the barghest</b> keep their distance, and nothing dark will rise near its flame. Wind and rain cannot blow it out; that is the whole point of a storm lantern.</li>
<li><b>Caught out at night?</b> Stone <b>moor shelters</b> are scattered across the tops, lantern-lit and safe. <b>Right-click any waymark signpost</b> to find the direction and distance to the nearest shelter or back to Moorstead. You can craft signposts (3 planks + 1 stick) to mark your own routes.</li>
<li><b>THE GREAT FOG.</b> Every few days, a thick fog descends on the <b>high tops</b> for half a day. Visibility drops to five yards, and <b>your map and bearings are disabled</b> (no minimap, no coordinates). Valleys and the coast remain clear. If caught on the tops: <b>stop</b>. Find a waymark stone or wall and follow it; signposts still show the way to shelters. Alternatively, place torches as breadcrumbs and wait it out.</li>
<li><b>Sleep the night away.</b> Find a <b>roof and a light</b> (a villager's house, the pub, a shelter, or your own cottage with a torch inside) and press <b>N</b> to sleep until morning. You will wake up with <b>full health</b> and a small appetite. In multiplayer, the night only passes when <b>everyone</b> sleeps.</li>
<li><b>Dying:</b> you wake at your base flag (or somewhere fresh) with your <b>tools, pets and animals safe</b>. On the <b>Free Moor</b> that is the whole of it — nothing else is lost. Everywhere else, <b>half your materials and half your brass</b> go with you — so spend spare brass before a risky venture, and plant a <b>Base Flag</b> so you wake at home.</li>
<li><b>Oak Strongbox:</b> craft one at a bench (6 planks + 1 iron ingot), place it at home, and right-click to stash goods and bank brass. <b>Whatever is boxed does not fall with you</b> — the death penalty only takes what you carry. There are no locks: anyone can open or break a box (breaking spills the contents, they are never lost). On the shared moor a box's contents are kept in <b>your own browser's memory</b>, so open your stash from the same device you filled it on.</li>
</ul>
<h3>Claims and build decay</h3>
<ul>
<li><b>Land Claims:</b> Stake a claim deed at the parish notice board to hold a circular plot (8m round) for a charter fee. Use a Base Flag for your first home. A deed covers additional land.</li>
<li><b>Decay Durations:</b> If a claim's weekly upkeep lapses, its builds crumble gradually over 14 days after a 7-day grace period. Inside active claims, builds never decay.</li>
<li><b>Building:</b> A flag keeps a 10-block radius, growing to 14 after 24 occupied squares and 18 after 64. Dig a cellar to three below ground. Further down, mining rules apply. Outside, the shared moor keeps builds for at least 72 hours, or one week for children. Solo gives you 144 game days. On Free Moor, builds stay.</li>
<li><b>Breeding:</b> Keeping two or more animals of the same species inside an active claim allows them to breed tamed baby offspring.</li>
</ul>`,

      'T\u2019 Village': `
<h3>The people of the moors</h3>
<ul>
<li><b>Every settlement is inhabited</b>: the farming family at Moorstead, the stationmaster and shepherdess at Goathland, the innkeeper and retired miner at Rosedale Abbey, fisherfolk at Staithes, the vicar and market trader at Pickering, the engine crew at Grosmont, and the fishwife and jet carver at Whitby. Each knows their own area best.</li>
<li><b>At dusk, villagers head indoors.</b> You can follow them inside and <b>right-click to talk by the lantern</b>; they stay home all night and go back out in the morning.</li>
<li><b>Right-click a villager</b> to talk. They remember you between visits, and gossip travels through families. Talk to them and ask questions; they know the moors better than anyone.</li>
<li><b>Friendship</b> grows with every chat: Stranger &rarr; Acquaintance &rarr; Friendly &rarr; Friend &rarr; Close Friend. As people warm to you, they will <b>give you gifts</b>—the closer the friendship, the better the gifts.</li>
<li><b>Give items</b> to villagers by holding the item and talking to them. People have favorites—Granny Glinda loves heather, while the kids love bilberries. A good gift builds trust quickly.</li>
<li><b>Bartering</b>: Trade buttons appear under the chat window. Swap wool for ingots, heather for wool, or jet for an iron pickaxe. Better trades unlock as your standing rises.</li>
<li><b>Standing</b> (shown under the minimap) is your reputation across the parish: Newcomer &rarr; Known &rarr; Welcomed &rarr; Respected &rarr; Treasured. High standing is required for advanced trades and ventures.</li>
<li><b>Mind your behavior</b>: Destroying houses or killing the village flock will damage your reputation. Standing will fall, villagers will turn cold, and jobs will dry up. Good deeds and time will mend it.</li>
</ul>
<p class="how-note">If villagers are quiet, the village brain may be sleeping. They will walk around but won't talk until it wakes up.</p>`,

      'Ventures': `
<h3>Finding work and adventure</h3>
<ul>
<li><b>Villagers offer jobs in conversation.</b> Ask about work, news, or things to do. A green button appears when a job is available: <i>Take the job</i>.</li>
<li>The <b>parish notice board</b> by the village cross (or press <b>Q</b> anywhere) lists pinned notices: deliveries, monster bounties, and ancient treasure riddles.</li>
<li>Active ventures show in the <b>top-left corner</b> with a compass bearing and distance (e.g., "NW &middot; 290m"). Riddles show no indicators; you must read the landmarks.</li>
<li><b>Stuck? Ask the villagers.</b> They hold clues: the kids might tell you plainly, while Granny Glinda speaks in riddles worth untangling. Different people know different pieces.</li>
<li>Some jobs must be <b>turned in</b>—go see the quest giver and press <i>Hand over</i>. Others (deliveries, bounties, digs) pay out immediately.</li>
<li>Completing jobs rewards you with items, tools, trust with the giver, and boosts your village standing.</li>
</ul>
<h3>The Hound of the Mires &#9733;</h3>
<p>Something has been taking sheep in the night. <b>The Hound of the Mires</b> is a five-chapter storyline set across real landmarks, marked with a star &#9733; in your journal. It starts with Farmer James and ends on a crooked hill at night. Higher chapters require higher standing—the village does not hand its secrets to strangers.</p>
<h3>Count Dracula on the Moors &#8224;</h3>
<p>A <b>separate</b> storyline, marked with a dagger &#8224; in your journal. Start at the <b>Dracula Museum in Whitby</b> (on the north coast, below the abbey cliffs). Learn how Bram Stoker's 1890 visit inspired his famous vampire, then draw <b>holy water</b> from the abbey font and craft a <b>wooden stake</b> at a bench. At night, Count Dracula walks the open moor—you will <b>feel his presence before you see him</b>. Use the holy stake to strike him down. Slaying him makes the moors <b>far safer after dark</b>, ensuring nothing worse than barghests will roam.</p>`,

      'T\u2019 Railway': `
<h3>The Moors Railway</h3>
<ul>
<li><b>A steam train</b> works the entire line on a shared clock—you can watch it steam past from the moor, trailing a plume of smoke.</li>
<li>The line follows the real route: <b>Pickering</b> (south end) &rarr; <b>Levisham</b> (a halt under the Hole of Horcum) &rarr; <b>Moorstead</b> &rarr; <b>Goathland</b> &rarr; <b>Grosmont</b> &rarr; <b>Whitby</b> by the sea.</li>
<li><b>To ride</b>: Find a station platform (marked by a lantern, departures board, and signpost), <b>right-click the board</b>, choose your destination, and pay the fare in <b>coal lumps</b> (free in creative mode). Stand on the platform when the train arrives; it stops for 30 seconds.</li>
<li>Enjoy a window seat as the valleys and embankments roll by. The train will set you down at your stop with a whistle.</li>
<li>If you miss the train, your fare is refunded. Stations are safe, well-lit ground at night.</li>
<li><b>Ride with passengers.</b> Locals board at platforms and take seats in your carriage—<b>right-click them to chat</b>. They will share news, tips, and sometimes offer <b>cargo parcels</b> to deliver for extra coal.</li>
</ul>
<h3>Drive the train yourself &#128642;</h3>
<ul>
<li>When the train is stopped at your platform, select <b>"Take the regulator"</b> from the board to climb on the footplate and drive.</li>
<li>Use <b>W</b> to open the regulator (accelerate), <b>S</b> or <b>space</b> to brake, and <b>R</b> to throw the reverser (reverse). Press <b>E</b> to stop the train and step down.</li>
<li><b>Fire the boiler.</b> Watch the steam gauge—<b>press F to shovel coal</b> into the firebox to keep steam pressure up. If the fire dies, the train will lose power.</li>
<li><b>Goods runs</b>: Load cargo wagons at a station platform, drive to the destination stop, and step down to collect your payment in coal.</li>
</ul>`,

      'Brass & Trade': `
<h3>Currency & trade &#128176;</h3>
<p>Your money is shown at the top of the screen, counted in historical currency: **pence** (d), **shillings** (s—12 pence to a shilling), and **pounds** (£—20 shillings/240 pence to a pound). You start with **five shillings** (5s) in your pocket.</p>
<h3>Buying and selling</h3>
<ul>
<li>Press <b>T</b> to talk to a villager, and use the <b>Buy</b> and <b>Sell</b> buttons under the chat window. Different villagers deal in different goods.</li>
<li><b>Prices vary by location.</b> Goods are cheap where they are harvested and expensive where they are in demand: <b>coal</b> is cheap at pit villages like Rosedale and expensive on the coast, <b>sea fish</b> fetches the highest price far inland, and <b>wool</b> is sought after in Whitby and Pickering. Transporting goods to take advantage of these spreads is key to trading.</li>
<li><b>Spot selling to villagers carries a penalty.</b> If you sell directly to a villager, you receive a <b>drop-in price</b> (60% of the local market value), and each vendor has a shallow brass purse (up to 120d, refilling daily).</li>
<li><b>High-Reputation Spot Trades</b>: If you reach <b>Respected</b> or <b>Treasured</b> standing (standing index 3+), you can bypass the 60% penalty and vendor purse limits when selling rare goods (Whitby Jet, fossils, and iron ingots). A special <b>"Sell (Trust)"</b> button will appear, paying you full market value.</li>
<li><b>Do not buy and sell to the same person</b> hoping to turn a profit; you will always lose money. The profit lies in carrying goods between different towns.</li>
</ul>
<h3>Shipping by rail &mdash; the Goods Market &#128642;</h3>
<ul>
<li><b>Right-click a station notice board</b> and open the <b>Goods Market</b> tab.</li>
<li>It lists what you are carrying, which town down the line pays best, and the payout you will receive—paying the <b>full market price</b> with no drop-in penalty.</li>
<li><b>Book the shipment</b>, and your goods will be sent on the next train. Your <b>money arrives when the shipment is delivered</b> (about half a game-day), and a notification will confirm the sale. A wagon holds up to <b>96</b> units.</li>
</ul>`,

      'Ponies': `
<h3>Moorland ponies &#128052;</h3>
<p>Half-wild ponies graze the open moor. They are shaggy, dark, sure-footed creatures that can be tamed and ridden.</p>
<ul>
<li><b>Find a wild pony</b> out on the heather, walk up to her, and <b>right-click to mount</b>.</li>
<li>Use <b>W A S D</b> to ride. Ponies move at twice your walking speed and will <b>automatically jump low walls</b> without needing to jump manually. They are excellent for crossing the tops.</li>
<li>Press <b>F</b> to dismount. The pony will stay and graze where you left her until you return.</li>
</ul>`,

      'Pets': `
<h3>Taming and companions &#128054;</h3>
<p>Almost any creature you meet can be tamed with patience and their favorite food, then kept at your side or set to graze in a pasture.</p>
<ul>
<li><b>To tame a creature</b>: Hold their favorite food in your hand and <b>right-click the creature</b> to feed them. Repeat this until they warm to you, accept a name, and throw their lot in with you. <b>Ponies, sheep, cattle, and llamas</b> can be tamed with <b>bilberries</b>.</li>
<li><b>Shy creatures</b> (cats, hares) will run away if you approach—but if you <b>hold their favorite food</b>, they will stand still for you.</li>
<li><b>Dogs, cats, pigs, and rats</b> become <b>companions</b> that follow you everywhere.</li>
<li><b>Ponies, cattle, sheep, and llamas</b> become <b>farm stock</b>. Once tamed, they <b>stay where you won them over and graze</b>, never wandering away or despawning.</li>
</ul>
<h3>Companion Utilities</h3>
<ul>
<li>&#128021; <b>Sheepdog</b> (tamed with <b>meat</b>): Guards you at night, keeping night monsters away while at heel, and herds droveable stock to your whistle.</li>
<li>&#128008; <b>Cat</b> (tamed with <b>fish</b>): Right-click to send her scouting; she will return with useful items.</li>
<li>&#128055; <b>Pig</b> (tamed with <b>bilberries or meat</b>): Right-click to make her snuffle up buried treasures like jet, fossils, or coal.</li>
<li>&#128000; <b>Rat</b> (tamed with <b>scraps</b>): Forages for extra resources in the dark while you mine underground.</li>
</ul>`,

      'Farming': `
<h3>Building a fold &#127806;</h3>
<ul>
<li>Craft <b>Sheep Hurdles</b> (1 plank + 2 sticks makes 3) and a <b>Field Gate</b> (2 planks + 2 sticks). No bench is needed.</li>
<li>Enclose a pen with hurdles and set a gate in the ring. The gate is a special one-way barrier: animals can walk <b>in</b> from the outside, but <b>never back out</b>. You, however, can pass through freely.</li>
</ul>
<h3>Penning your stock</h3>
<ul>
<li>Drive wild animals through the gate into your fold. Any droveable species (sheep, cow, pony, llama) that steps inside becomes <b>your kept stock</b>. They receive a name, stay in the fold, and are saved with your world.</li>
<li>If you do not have a dog yet, you can tame a wild beast with bilberries where you stand and build a fence around it.</li>
</ul>
<h3>Registering your farm</h3>
<ul>
<li>Once you keep <b>5 head of penned stock</b>, visit the <b>parish notice board at Moorstead</b> and <b>register your farm</b> for a <b>£1 charter fee</b> (240d). This registers your farm on the parish books and unlocks droving.</li>
</ul>
<h3>Droving to market</h3>
<ul>
<li>Stand by your fold and press <b>G</b> to <b>muster</b> your penned animals into a drove. Use your working dog and whistle commands to drive them to the Moorstead mart.</li>
<li><b>Whistle controls</b> (using the arrow keys):
  <div class="controls-list">
  <b>&larr; Come-bye</b> Send the dog flanking to the left around the flock<br>
  <b>&rarr; Away</b> Send the dog flanking to the right around the flock<br>
  <b>&uarr; Walk on</b> Press the dog straight in to push the flock forward<br>
  <b>&darr; Lie down</b> Settle the dog where she stands<br>
  <b>H</b> Heel (call the dog back to your side)
  </div>
</li>
<li><b>Keep them bunched and move by day.</b> Animals that stray too far from you on the open moor will wander off, and after dark the <b>barghest</b> will attack them. You are paid for what arrives safely in the yard.</li>
</ul>
<h3>Livestock Market Value</h3>
<ul>
<li>Sell your droved flock at the Moorstead notice board. Payouts are species-specific:
  <ul>
  <li>🐑 <b>Sheep</b>: 120d (10s) per head</li>
  <li>🦙 <b>Pack Llama</b>: 110d (9s 2d) per head</li>
  <li>🐄 <b>Dale Cow</b>: 340d (£1 8s 4d) per head</li>
  <li>🐎 <b>Moorland Pony</b>: 540d (£2 5s) per head</li>
  </ul>
</li>
<li><b>Sty Stock (Pigs)</b>: Saddleback Pigs are kept as companions and cannot be herded. However, you can sell them individually at the Moorstead notice board for 150d (12s 6d) apiece.</li>
<li>⚠️ <b>Bull Hazard</b>: Cattle bulls are aggressive and cannot be herded or droved. Avoid herding them to prevent goring.</li>
</ul>`,

      'Mining': `
<h3>Mining rights and techniques</h3>
<ul>
<li><b>The Dig Limit:</b> Digging in open ground is restricted to a depth of 1 block below the surface level. Deep excavation requires a public quarry, an old working, or a registered mine.</li>
<li><b>Old Workings:</b> Natural cave drifts and the log-framed quarry pits scattered on the moor are free to mine — no licence — but ore there is sparse (worked out). Dig the pit floor or cave walls with a pick to explore or climb out.</li>
<li><b>Public Quarries:</b> Designated public quarries (in Moorstead, Goathland, and Pickering) allow deep digging for all players. Dug stone in public quarries regenerates over time.</li>
<li><b>Start Your Own Mine:</b> Place a crafted <b>Mine Entrance</b> (6 planks + 4 dressed stone) anywhere away from town boundaries to define your shaft.</li>
<li><b>Licensing:</b> Purchase a mining license deed at the Moorstead notice board. The initial fee is 120d plus 8d per block of licensed depth. Weekly upkeep is 1d per block of depth. Unpaid upkeep causes the mine to lapse.</li>
<li><b>Upkeeps & Upgrades:</b> Pay upkeep or increase your mine's licensed depth envelope at the notice board. If a mine lapses, its digs will gradually backfill over 24 days.</li>
</ul>
<h3>Pick Tiers & Safety Fixtures</h3>
<p>Deeper digging requires stronger picks and safety equipment placed inside the mine bounds:</p>
<ul>
<li><b>Band 1 (0 to 10 blocks below grade):</b> Wooden Pick or better. No fixtures needed.</li>
<li><b>Band 2 (11 to 20 blocks below grade):</b> Gritstone Pick or better. Must install <b>Pit Props</b> (2 oak logs + 2 sticks) to support the shaft.</li>
<li><b>Band 3 (21 to 30 blocks below grade):</b> Iron Pick or better. Must install a <b>Safety Lamp</b> (2 iron ingots + 1 torch) to ward off damp gases.</li>
<li><b>Band 4 (31+ blocks below grade):</b> Iron Pick or better. Must install a <b>Winch</b> (3 planks + 2 sticks + 1 iron ingot) to haul loads from the deeps.</li>
</ul>
<h3>Ores & Pricing</h3>
<ul>
<li><b>Coal:</b> Shallow fuel. Smelts ironstone and cooks food.</li>
<li><b>Cleveland Ironstone:</b> Found at mid depths. Smelt it on a range into iron ingots.</li>
<li><b>Alum Shale:</b> Base price 8d. Sells cheaper on the coast (Staithes and Whitby: 0.6x) and dearer inland (Rosedale and Pickering: 1.5x).</li>
<li><b>Rock Salt:</b> Base price 10d. Sells cheaper on the NE coast (Staithes: 0.6x) and dearer inland (Rosedale and Pickering: 1.6x).</li>
<li><b>Whitby Jet:</b> Base price 120d. Highly valuable gemstone. Requires Prospecting Level 3 to harvest.</li>
<li><b>Polyhalite (Potash):</b> Base price 60d. Excellent fertilizer. Sells cheaper at Staithes (0.6x) and dearer inland (Rosedale, Pickering, and Moorstead: 1.6x). Requires Prospecting Level 6 to harvest.</li>
</ul>
<h3>Prospecting Skill</h3>
<ul>
<li>Mining ores awards Prospecting XP: Coal (+1 XP), Ironstone and Alum (+2 XP), Rock Salt (+3 XP), Jet (+5 XP), and Polyhalite (+10 XP).</li>
<li>Your level is calculated as the square root of your XP divided by 10.</li>
<li><b>Harvest Gates:</b> If you try to harvest Whitby Jet (requires Level 3, 90+ XP) or Polyhalite (requires Level 6, 360+ XP) before reaching the required level, you will only receive bare stone. A notification will tell you: "Tha's too green to read t' seam: got bare stone."</li>
</ul>`,

      'Coast & Sea': `
<h3>The coast and the open sea &#9973;</h3>
<p>Follow the railway or the cliff path east to the sea—<b>Whitby</b> under the abbey, and the fishing village of <b>Staithes</b>. A <b>coble</b> (a traditional fishing boat) is moored at the harbour.</p>
<ul>
<li><b>To sail</b>: <b>Right-click the coble</b> to board. Use <b>W</b> to row forward, <b>S</b> to reverse, and <b>steer by looking in the direction</b> you want to go. Press <b>F</b> to step ashore; she will moor where you leave her.</li>
<li>The coble only sails in water—open sea, wide streams, or tarns. Pull up to a beach or pier to dismount.</li>
<li><b>Sea fishing</b>: Hold a fishing rod and cast your line from the boat into deep water for <b>larger catches</b>. You may also hook valuable treasures from the sea bed: sea-washed jet, snakestones, or sea-coal.</li>
<li>Sell your catch to the villagers at Whitby for coal or purchase a hot fish supper.</li>
</ul>`,

      'Craft & Cook': `
<h3>Crafting</h3>
<ul>
<li>Press <b>E</b> to open your pockets. Basic recipes (planks, sticks, bench, thatch) can be crafted anywhere. Advanced recipes require you to be <b>stood near a joiner's bench</b>.</li>
<li>Key recipes: pickaxes, axes, spades, and swords (wood, gritstone, and iron), <b>ranges</b> (8 cobble), <b>lanterns</b> (ingot + coal), dressed stone, thatch, and windows for your cottage.</li>
<li><b>Oak Strongbox</b> (6 planks + 1 iron ingot, at a bench): home storage — right-click it to stash goods and bank brass. Stashed goods and banked brass <b>survive death</b>; see <i>Staying Alive</i>.</li>
<li>A free bench and range are available in the pub (The Black Sheep, on the west side of the village green).</li>
</ul>
<h3>The Range (cooking & smelting)</h3>
<ul>
<li>Right-click a range. <b>Stoke the firebox first</b>: coal provides 4 cooking operations, while a peat block provides 1.</li>
<li>Smelting: ironstone &rarr; <b>iron ingots</b> &middot; raw mutton &rarr; <b>roast mutton</b> &middot; raw grouse &rarr; <b>roast grouse</b> &middot; raw beef &rarr; <b>roast beef</b> &middot; raw pork &rarr; <b>roast pork</b>. Cobble can also be fired back into gritstone.</li>
</ul>`,

      'T\u2019 Land': `
<h3>Reading the map</h3>
<ul>
<li>The HUD names your current location: high moors, dales (Rosedale, Farndale, Bilsdale...), May Moss, and the coast. The minimap shows the terrain, with north at the top.</li>
<li><b>The high moor</b> is a sea of heather, blanket bogs, waymark crosses, and ancient stone circles. <b>The dales</b> feature becks, woodlands, and walled pastures. To the <b>north</b>, the land ends in high cliffs overlooking the North Sea.</li>
</ul>
<h3>Landmarks worth the trek</h3>
<ul>
<li><b>Roseberry Topping</b> (far SW): The crooked peak. Rumor has it something mysterious lives at the summit.</li>
<li><b>The Wainstones</b> (SW): A crag of tumbled stones on the ridge.</li>
<li><b>The Hole of Horcum</b> (NE): A massive natural amphitheater scooped out of the moor.</li>
<li><b>Rosedale Ironstone Kilns</b> (SE): Stone arches with an ember that never dies. Rich ironstone veins are nearby.</li>
<li><b>Wade’s Causey</b>: The ancient Roman road, running straight over the tops.</li>
<li><b>Moor crosses</b>: Stone waymarks on the high moor. One is painted white: <b>Fat Betty</b>. Leaving her a small offering is customary.</li>
<li><b>The Abbey</b> (far N, on the cliffs): A ruined abbey overlooking the sea. A holy water font glimmers in the nave.</li>
<li><b>Whitby</b> (below the abbey cliffs): Features a harbour, pier, fish and chip shop, fossil shop, and the <b>Dracula Museum</b>.</li>
<li><b>Robin Hood’s Bay</b> (NE coast): A sweeping bay with broad <b>beaches</b>. <b>Dig the sand</b> to find fossils: ammonites (snakestones), Devil's Toenails (gryphaea), and washed-up jet. Harry and Glinda trade for fossils, and Harry treasures ammonites above all else.</li>
<li><b>The tide clears the beaches</b>: Anything dug or built on the sands will be smoothed over by the tide in a few minutes. Dig freely, but do not build permanent structures on the beach.</li>
</ul>
<p class="how-note">A full day-night cycle on the moors takes <b>30 minutes</b>. Your progress is saved automatically every 30 seconds in your browser.</p>`,

      'Merlin': `
<h3>Merlin, the wizard of the moor</h3>
<p>An ancient wizard walks these moors, complete with a <b>beard and pointed hat</b>. He is a friend to all travelers and exists in every world.</p>
<ul>
<li><b>Call him by name.</b> Press <b>T</b> to open chat and say <b>"Merlin"</b>. He will hear you from anywhere on the map and <b>teleport directly to you</b>. He can manifest in multiple places, so he never keeps anyone waiting.</li>
<li><b>Talk and explore.</b> Once he is with you, speak normally and he will answer, walking alongside you as you travel. He knows your inventory, coordinates, and where ores and villagers are located.</li>
<li><b>Let him lead you.</b> Ask him to <i>"take me to Goathland"</i>, <i>"where's the iron?"</i>, or <i>"lead me to your keep"</i>, and he will <b>set off walking</b>—simply follow him. If the destination is too far to walk, he will point you in the right direction.</li>
<li><b>Building assistance.</b> Ask him to <i>"mark me a plot"</i> to outline a building spot, or <i>"lay me a foundation"</i> to place a dressed-stone footing for a cottage.</li>
</ul>
<h3>Merlin’s magic &#10024;</h3>
<p>Carry the appropriate token in your pack and ask Merlin to <b>work some magic</b> to conjure a structure beside you:
<ul>
<li><b>Whitby jet</b> &rarr; a <b>Circle of Light</b> (a protective ring of lanterns).</li>
<li><b>Holy water</b> &rarr; a <b>Wayside Shrine</b> (a lit stone cross on hallowed ground).</li>
<li><b>An iron ingot</b> &rarr; a <b>Standing Stone</b> (a lit waymark).</li>
<li><b>Coal</b> &rarr; a <b>Beacon</b> (a fire burning atop a stone tower).</li>
<li><b>A snakestone</b> (ammonite or Devil’s toenail) &rarr; a <b>Stone Causeway</b> (a paved path from the living rock).</li>
<li><b>The Amulet of the Moors</b> &rarr; a <b>great Monument</b> (a lit obelisk ringed with standing stones).</li>
</ul>
<p class="how-note">Ask him empty-handed, and he will tell you which tokens trigger which structures. He consumes the token to cast the spell.</p>`
    };

    // Remove legacy Merlin wizard tab from the Field Guide (both eras stay grounded in history)
    delete S['Merlin'];
    // In Viking mode (c. 900 AD), omit the 1900 railway tab and use era-authentic tab names
    if (vk) {
      delete S['T\u2019 Railway'];
      if (S['Brass & Trade']) { S['Hacksilver & Trade'] = S['Brass & Trade']; delete S['Brass & Trade']; }
      if (S['T\u2019 Village']) { S['Settlements'] = S['T\u2019 Village']; delete S['T\u2019 Village']; }
      if (S['T\u2019 Land']) { S['The Danelaw'] = S['T\u2019 Land']; delete S['T\u2019 Land']; }
    }
    this.howTabs.innerHTML = '';
    const keys = Object.keys(S);
    this.howTabBtns = {};
    for (const k of keys) {
      const b = this.el('button', 'mc how-tab', this.howTabs, k);
      this.howTabBtns[k] = b;
      b.addEventListener('click', () => this.showHowTab(S, k));
    }
    this.showHowTab(S, keys[0]);
  }

  showHowTab(S, key) {
    this.howContent.innerHTML = S[key];
    for (const [k, b] of Object.entries(this.howTabBtns)) {
      b.classList.toggle('active', k === key);
    }
  }

  // Open the era-aware Field Guide to a named tab — called by onboarding, H/?, or pause menu.
  openHow(tabName, returnTo) {
    const era = (this.game && this.game.era) || '1900';
    const vk = era === ERA_VIKING;
    if (this._howEraBuilt !== era) this.buildHowSections(era);
    if (this.howTitle) {
      this.howTitle.textContent = vk ? 'Danelaw Field Guide · c. 900 AD' : 'Moorstead Field Guide · c. 1900';
    }
    if (this.btnHowClose) {
      this.btnHowClose.textContent = returnTo === '__play__'
        ? (vk ? 'Enter Danelaw' : 'Begin Exploring')
        : 'Close Guide';
    }
    const targetTab = (tabName && this.howTabBtns && this.howTabBtns[tabName]) ? tabName : 'Quick Start';
    if (this.howTabBtns && this.howTabBtns[targetTab]) {
      this.howTabBtns[targetTab].click();
    }
    if (this.game && (this.game.state === 'playing' || this.game.state === 'paused')) {
      this.game.state = 'paused';
      this.game.howReturn = returnTo || 'pauseScreen';
      try { document.exitPointerLock?.(); } catch { /* not locked */ }
    }
    this.show('howScreen');
  }

  // ============ dress thissen (player customisation) ============
  // A bounded, touch-usable wardrobe: pick an outfit, jacket dye, hat, skin an'
  // hair frae fixed period-1900 palettes. All choices are indices into the tables
  // in entities.js (no freeform colour), so a look validates cleanly an' can be
  // trusted when a peer sends theirs. The panel edits a working copy an' hands it
  // back through onWardrobeApply(look) (wired in main.js) on Done.
  buildWardrobe(body) {
    this.wardrobeScreen = this.el('div', 'overlay hidden', body);
    const wp = this.el('div', 'panel wardrobe-panel', this.wardrobeScreen);
    this.el('div', 'inv-title', wp, 'Dress Thissen');
    this.el('div', 'muted-note', wp, 'Choose how tha looks on t&rsquo; moor. Other folk see thi get-up an&rsquo; all.');

    // --- live preview (a mini avatar; the game re-renders it as choices change) ---
    this.wardrobePreviewCanvas = this.el('canvas', 'wardrobe-preview', wp);
    this.wardrobePreviewCanvas.width = 220; this.wardrobePreviewCanvas.height = 260;

    // --- outfit ---
    this.el('div', 'wardrobe-lbl', wp, 'Outfit');
    this.wardrobeOutfits = this.el('div', 'wardrobe-row', wp);
    this._outfitBtns = PLAYER_OUTFITS.map((role, i) => {
      const b = this.el('button', 'mc wardrobe-opt', this.wardrobeOutfits, OUTFIT_LABELS[role] || role);
      b.addEventListener('click', () => { this._draftLook.outfit = i; this._syncWardrobe(); });
      return b;
    });

    // --- jacket dye (swatches) ---
    this.el('div', 'wardrobe-lbl', wp, 'Jacket');
    this.wardrobeJackets = this.el('div', 'wardrobe-swatches', wp);
    this._jacketBtns = PLAYER_JACKETS.map((c, i) => {
      const b = this.el('button', 'wardrobe-swatch', this.wardrobeJackets);
      b.style.background = hex(c); b.title = 'jacket';
      b.addEventListener('click', () => { this._draftLook.jacket = i; this._syncWardrobe(); });
      return b;
    });

    // --- hat ---
    this.el('div', 'wardrobe-lbl', wp, 'Hat');
    this.wardrobeHats = this.el('div', 'wardrobe-row', wp);
    this._hatBtns = PLAYER_HATS.map((_, i) => {
      const b = this.el('button', 'mc wardrobe-opt', this.wardrobeHats, HAT_LABELS[i] || ('Hat ' + i));
      b.addEventListener('click', () => { this._draftLook.hat = i; this._syncWardrobe(); });
      return b;
    });

    // --- skin (swatches) ---
    this.el('div', 'wardrobe-lbl', wp, 'Skin');
    this.wardrobeSkins = this.el('div', 'wardrobe-swatches', wp);
    this._skinBtns = PLAYER_SKINS.map((c, i) => {
      const b = this.el('button', 'wardrobe-swatch', this.wardrobeSkins);
      b.style.background = hex(c); b.title = 'skin';
      b.addEventListener('click', () => { this._draftLook.skin = i; this._syncWardrobe(); });
      return b;
    });

    // --- hair (swatches) ---
    this.el('div', 'wardrobe-lbl', wp, 'Hair');
    this.wardrobeHairs = this.el('div', 'wardrobe-swatches', wp);
    this._hairBtns = PLAYER_HAIRS.map((c, i) => {
      const b = this.el('button', 'wardrobe-swatch', this.wardrobeHairs);
      b.style.background = hex(c); b.title = 'hair';
      b.addEventListener('click', () => { this._draftLook.hair = i; this._syncWardrobe(); });
      return b;
    });

    this.btnWardrobeDone = this.el('button', 'mc', wp, 'Done');
    this.btnWardrobeDone.addEventListener('click', () => {
      if (this.onWardrobeApply) this.onWardrobeApply(validatePlayerLook(this._draftLook));
    });
  }

  // open the wardrobe seeded from the player's current look
  openWardrobe(currentLook) {
    this._draftLook = validatePlayerLook(currentLook);
    this._syncWardrobe();
    this.show('wardrobeScreen');
  }

  // reflect the working look onto the buttons (selected class) — pure DOM, no build
  _syncWardrobe() {
    const L = this._draftLook;
    const mark = (btns, sel) => btns.forEach((b, i) => b.classList.toggle('sel', i === sel));
    mark(this._outfitBtns, L.outfit);
    mark(this._jacketBtns, L.jacket);
    mark(this._hatBtns, L.hat);
    mark(this._skinBtns, L.skin);
    mark(this._hairBtns, L.hair);
    // live preview: re-dress the player's own avatar as they pick (main.js wires this)
    if (this.onWardrobePreview) this.onWardrobePreview(validatePlayerLook(L));
  }

  // ============ screens ============
  show(name) {
    this.compactTitle?.close();
    if (name) this.eraBanner?.classList.add('hidden');
    for (const s of [this.titleScreen, this.pauseScreen, this.howScreen, this.feedbackScreen, this.deathScreen, this.invScreen, this.rangeScreen, this.loadingScreen, this.chatScreen, this.boardScreen, this.museumScreen, this.wardrobeScreen, this.gameScreen, this.notesScreen]) {
      s.classList.add('hidden');
    }
    if (name) this[name].classList.remove('hidden');
    this.hud.classList.toggle('hidden', name === 'titleScreen' || name === 'loadingScreen');
    if (name !== 'titleScreen') this._stopFlyover();
  }

  _startFlyover() {
    try {
      if (!this.flyover && this.flyoverCanvas) this.flyover = new TitleFlyover(this.flyoverCanvas);
      this.flyover && this.flyover.start();
    } catch (e) { /* WebGL unavailable — the CSS gradient stands in */ }
  }

  _stopFlyover() { if (this.flyover) this.flyover.stop(); }

  // hidden on t' bairns' world so survival actually holds; shown everywhere else
  setCreativeButtonVisible(show) {
    if (this.btnCreative) this.btnCreative.style.display = show ? '' : 'none';
  }

  // ============ villager chat ============
  openChat(villager, playerHasName) {
    this.chatVillager = villager;
    this.chatName.textContent = villager.displayName;
    const brainDown = this.game && this.game.brainUp === false;
    this.chatTier.textContent = villager.charId
      ? (villager.tier ? `(${villager.tier})` : '')
      : (brainDown ? '(t\u2019 brain\u2019s asleep)' : '(a passer-by \u2014 won\u2019t recall thee)');
    this.chatNameRow.classList.toggle('hidden', playerHasName);
    this.chatInputRow.classList.toggle('hidden', !playerHasName);
    this.renderChatLog();
    this.renderChatActions();
    this.show('chatScreen');
    setTimeout(() => (playerHasName ? this.chatInput : this.chatNameInput).focus(), 50);
  }

  renderChatLog() {
    const v = this.chatVillager;
    this.chatMsgs.innerHTML = '';
    if (!v.chatLog.length) {
      this.el('div', 'chat-msg sys', this.chatMsgs,
        v.charId ? `${escHtml(v.displayName)} looks up as tha comes ower.` :
          (this.game && this.game.brainUp === false
            ? 'T&rsquo; village brain in&rsquo;t running &mdash; they&rsquo;ll potter abaht but say nowt till it wakes.'
            : `${escHtml(v.displayName)} gives thee a nod &mdash; happy to natter, though a passer-by&rsquo;ll not recall thee after.`));
    }
    for (const m of v.chatLog) {
      const cls = m.who === 'you' ? 'you' : m.who === 'sys' ? 'sys' : 'them';
      const who = m.who === 'you' ? 'Thee' : m.who === 'sys' ? '' : v.displayName;
      this.el('div', 'chat-msg ' + cls, this.chatMsgs,
        (who ? `<b>${escHtml(who)}:</b> ` : '') + escHtml(m.text));
    }
    if (this.chatWaiting) this.el('div', 'chat-msg them thinking', this.chatMsgs, `<b>${escHtml(v.displayName)}</b> is thinking...`);
    this.chatMsgs.scrollTop = this.chatMsgs.scrollHeight;
  }

  setChatTier(tier) {
    if (tier) this.chatTier.textContent = `(${tier})`;
  }

  // quest & barter buttons inside t' chat panel
  renderChatActions() {
    const v = this.chatVillager;
    const q = this.game.quests;
    this.chatQuestRow.innerHTML = '';
    if (!v || !q) return;

    const offer = q.offerFor(v.t.name);
    if (offer) {
      const b = this.el('button', 'mc chat-btn quest-btn', this.chatQuestRow,
        `Tek t&rsquo; job: <b>${offer.title}</b>`);
      b.addEventListener('click', () => {
        if (q.accept(offer)) {
          v.chatLog.push({ who: 'sys', text: `Tha's taken on: ${offer.title}. ${offer.desc}` });
          this.renderChatLog();
          this.renderChatActions();
        }
      });
    }
    const ti = q.turnInFor(v.t.name);
    if (ti) {
      const b = this.el('button', 'mc chat-btn quest-btn done-btn', this.chatQuestRow,
        `Hand ower: <b>${ti.title}</b>`);
      b.addEventListener('click', () => {
        q.completeTurnIn(ti, v);
        this.renderChatLog();
        this.renderChatActions();
      });
    }
    // --- necessity spine: teach / commission / collect / vouch, all earned in conversation ---
    const g = this.game;
    const sk = q.teachableBy(v);
    if (sk) {
      const b = this.el('button', 'mc chat-btn quest-btn', this.chatQuestRow,
        `Teach me <b>${SKILLS[sk].label}</b>`);
      b.addEventListener('click', () => {
        q.teach(v, sk);
        this.renderChatLog(); this.renderChatActions();
      });
    }
    const co = q.commissionOffer(v);
    if (co) {
      const b = this.el('button', 'mc chat-btn', this.chatQuestRow,
        `Commission: <b>${itemName(co.item)}</b> (${co.price}d)`);
      if (g.player.brass >= co.price) {
        b.addEventListener('click', () => {
          if (q.placeCommission(v, co)) {
            this.renderChatLog(); this.renderChatActions();
          }
        });
      } else {
        b.classList.add('locked');
        this.bindTooltip(b, `Tha needs ${co.price}d for that.`);
      }
    }
    const cr = q.commissionReady(v);
    if (cr) {
      const b = this.el('button', 'mc chat-btn', this.chatQuestRow,
        `Collect thi <b>${itemName(cr.item)}</b>`);
      b.addEventListener('click', () => {
        q.collectCommission(v, cr);
        this.renderChatLog(); this.renderChatActions();
      });
    }
    if (!g.freeWorld() && g.player.vouches.length === 0 && q.canAskVouch(v)) {
      const b = this.el('button', 'mc chat-btn', this.chatQuestRow,
        `Ask ${v.displayName || v.t.name} to vouch for thee`);
      b.addEventListener('click', () => {
        if (q.askVouch(v)) {
          this.renderChatLog(); this.renderChatActions();
        }
      });
    }
    const econ = this.game.economy;
    if (econ) {
      // regional price whisper: a line under a trade row when this village pays well off par
      // for the good (±15%+), so the haul-by-rail spread is VISIBLE, not a secret. Short an'
      // wordy for the bairns — the exact pence on the row stays exactly as it was.
      const village = econ.villageOf(v);
      const hintBit = (id) => {
        const h = spreadHint(id, village);
        if (!h) return '';
        const txt = h.kind === 'cheap'
          ? `cheap here — fetches more in ${h.best}`
          : 'sells dear here';
        return `<br><span class="spread-hint ${h.kind}">${txt}</span>`;
      };
      for (const { id, price } of econ.buyList(v)) {
        const b = this.el('button', 'mc chat-btn trade-btn', this.chatQuestRow,
          `Buy ${itemName(id)} for <b>${econ.format(price)}</b>${hintBit(id)}`);
        if (econ.canAfford(price)) {
          b.addEventListener('click', () => {
            if (econ.doBuy(v, id)) {
              v.chatLog.push({ who: 'sys', text: `Bought ${itemName(id)} for ${econ.format(price)}.` });
              this.game.recordTrade(v, id, 'buy');
              this.renderChatLog(); this.renderChatActions();
            }
          });
        } else {
          b.classList.add('locked');
          this.bindTooltip(b, `Tha needs ${econ.format(price)} for that.`);
        }
      }
      const isRare = (id) => [I.JET_GEM, I.AMMONITE, I.GRYPHAEA, I.IRON_INGOT].includes(id);
      const standing = econ.standing();
      const fullPrices = new Map(econ.sellList(v).map(x => [x.id, x.price]));
      for (const { id, price } of econ.dropInList(v)) {
        if (standing >= 3 && isRare(id) && fullPrices.has(id)) {
          const fullPrice = fullPrices.get(id);
          const b = this.el('button', 'mc chat-btn trade-btn', this.chatQuestRow,
            `Sell ${itemName(id)} (Trust) for <b>${econ.format(fullPrice)}</b>${hintBit(id)}`);
          this.bindTooltip(b, `As a Respected/Treasured traveller, they'll buy thi rare goods at the full export rate directly.`);
          b.addEventListener('click', () => {
            if (econ.doSell(v, id)) {
              v.chatLog.push({ who: 'sys', text: `Sold ${itemName(id)} to ${v.displayName} for ${econ.format(fullPrice)}.` });
              this.game.recordTrade(v, id, 'sell');
              this.renderChatLog(); this.renderChatActions();
            }
          });
        } else {
          const b = this.el('button', 'mc chat-btn trade-btn', this.chatQuestRow,
            `Sell ${itemName(id)} for <b>${econ.format(price)}</b>${hintBit(id)}`);
          this.bindTooltip(b, `A drop-in price, sold on t&rsquo; spot. Ship it by rail to where it&rsquo;s dear an&rsquo; tha&rsquo;ll get more.`);
          b.addEventListener('click', () => {
            if (econ.dropInSell(v, id)) {
              v.chatLog.push({ who: 'sys', text: `Sold ${itemName(id)} for ${econ.format(price)}.` });
              this.game.recordTrade(v, id, 'sell');
              this.renderChatLog(); this.renderChatActions();
            }
          });
        }
      }
    }
  }

  // ============ notice board / journal ============
  openBoard(fromBoard) {
    const q = this.game.quests;
    this.boardPanel.innerHTML = '';
    if (this.game.era === ERA_VIKING) {
      this.el('div','inv-title',this.boardPanel,'The Silver of Jórvík');
      const line=q.trackerLines()[0];
      this.el('div','recipe quest-row',this.boardPanel,line ? line.text : 'Your tale is told.');
      this.el('div','r-needs',this.boardPanel,homeMessage(this.game));
      if (q.croftStage===4) this.el('div','r-needs',this.boardPanel,'The hall remembers your housewarming.');
      this.el('button','mc',this.boardPanel,'Back to the moor').onclick=()=>this.game.closeScreens();
      this.show('boardScreen'); return;
    }
    this.el('div', 'inv-title', this.boardPanel,
      fromBoard ? 'T&rsquo; Parish Notice Board' : 'Thi Ventures (Journal)');
    this.el('div', 'r-needs', this.boardPanel,
      `Standing in Moorstead: <b style="color:#9ec27a">${q.standingLabel()}</b>` +
      (q.wornTitle ? `, <i style="color:#c9b27a">${q.wornTitle}</i>` : '') +
      (q.shame > 0 ? ` &mdash; <span style="color:#d87a5a">but tha&rsquo;s in folk&rsquo;s bad books (${q.shame}). Good deeds&rsquo;ll mend it.</span>` : ''));

    // ---- T' Moorstead Gazette: this week's paper, printed by t' village brain.
    // Fetched lazily on first read per session an' cached; never blocks t' board. ----
    {
      const row = this.el('div', 'recipe quest-row', this.boardPanel);
      row.innerHTML = '<div class="r-name"><b>&#128240; T&rsquo; Moorstead Gazette</b><br>' +
        '<span class="r-needs">This week&rsquo;s paper &mdash; all t&rsquo; parish news fit to print.</span></div>';
      const b = this.el('button', 'mc chat-btn', row, 'Read');
      b.addEventListener('click', () => this.openGazette(fromBoard));
    }

    // ---- Honours: t' roll of honour — earned period titles; wear one (or none).
    // Rows come from buildHonoursRows (pure, verified headless). Other ramblers' worn
    // titles aren't in t' wire protocol (remotes carry a name only), so the roll lists
    // thee alone. Inert on the stylised world until a title's earned. ----
    {
      const hon = buildHonoursRows(q);
      if (hon.rows.length) {
        this.el('div', 'inv-title', this.boardPanel, 'Honours &mdash; T&rsquo; Roll');
        this.el('div', 'r-needs', this.boardPanel,
          `Thee &mdash; <b style="color:#9ec27a">${hon.standing}</b> o&rsquo; t&rsquo; parish`);
        const hlist = this.el('div', 'recipes board-list', this.boardPanel);
        for (const hr of hon.rows) {
          const row = this.el('div', 'recipe quest-row', hlist);
          row.innerHTML = `<div class="r-name"><b>${hr.label}</b>` +
            (hr.worn ? '<br><span class="r-needs">worn now</span>' : '') + '</div>';
          if (!hr.worn) {
            const b = this.el('button', 'mc chat-btn', row, 'Wear');
            b.addEventListener('click', () => { q.setWornTitle(hr.value); this.openBoard(fromBoard); });
          }
        }
      } else if (this.game.world && this.game.world.gen.geo.realWorld) {
        // Moors world: a faint period line where honours are earnable. The stylised world
        // earns none, so it stays exactly as before (no label, no box) — the inert path.
        this.el('div', 'inv-title', this.boardPanel, 'Honours &mdash; T&rsquo; Roll');
        this.el('div', 'r-needs', this.boardPanel,
          `<span style="opacity:.7">${hon.empty}</span>`);
      }
    }

    if (q.active.length) {
      this.el('div', 'inv-title', this.boardPanel, 'At It Now');
      const list = this.el('div', 'recipes board-list', this.boardPanel);
      for (const inst of q.active) {
        const s = inst.state === 'return' ? null : q.step(inst);
        const row = this.el('div', 'recipe quest-row', list);
        const mark = inst.dracArc ? '\u2020 ' : inst.arc ? '\u2605 ' : '';
        row.innerHTML = `<div class="r-name"><b>${mark}${inst.title}</b><br>` +
          `<span class="r-needs">${inst.state === 'return' ? 'Done \u2014 back to ' + q.dispName(inst.turnIn) : (s ? s.objective : '')}</span></div>`;
      }
    }

    this.el('div', 'inv-title', this.boardPanel, 'Pinned Notices');
    const list = this.el('div', 'recipes board-list', this.boardPanel);
    const chapter = q.arcNext();
    if (q.sites && !q.lambHome && !q.active.some(a=>a.localLamb)) {
      const row=this.el('div','recipe quest-row',list);
      this.el('div','r-name',row,'<b>A lamb in the lane</b><br>Walk it home in Castleton for wool and planks.');
      this.el('button','mc chat-btn',row,'Help').onclick=()=>{if (q.startLamb()) this.game.closeScreens();};
    }
    if (q.sites && chapter && q.standingIndex()<chapter.minStanding) {
      this.el('div','r-needs',list,'The next Hound clue needs more trust. Help the shepherd, finish your home or complete a home project.');
    }
    if (q.sites && chapter && q.standingIndex()>=chapter.minStanding) {
      const row=this.el('div','recipe quest-row',list);
      this.el('div','r-name',row,'<b>'+chapter.title+'</b><br>'+chapter.desc);
      this.el('button','mc chat-btn',row,'Investigate').onclick=()=>{
        if(q.accept(q.buildArcInstance(chapter),true)) this.game.closeScreens();
      };
    }
    const hob = q.sites && q.hobNext();
    if (hob && q.standingIndex()>=hob.minStanding) {
      const row=this.el('div','recipe quest-row',list);
      this.el('div','r-name',row,'<b>'+hob.title+'</b><br>'+hob.desc);
      this.el('button','mc chat-btn',row,'Investigate').onclick=()=>{
        if(q.accept({...q.buildArcInstance(hob),turnIn:'auto'},false)) this.game.closeScreens();
      };
    }
    const arcDef = q.sites ? null : chapter;
    const dracDef = q.draculaNext();
    if (q.safeItems?.length) this.el('div','r-needs',list,'Your keepsakes are safe. Free a pack slot to receive them.');
    if (q.croftStage===4) this.el('div','r-needs',list,'Your neighbours remember your housewarming.');
    if (q.lambHome && !q.usedPass) this.el('div','r-needs',list,'Nell left you a ticket for Danby at Castleton station.');
    if (q.lambHome) this.el('div','r-needs',list,'Castleton · The lamb is home. A tuft of black wool caught on the gate still troubles the shepherd.');
    if (dracDef && !q.active.some(a => a.dracArc)) {
      this.el('div', 'recipe unavail quest-row', list,
        `<div class="r-name"><b>\u2020 ${dracDef.title}</b><br><span class="r-needs">A separate mystery at t&rsquo; <b>Dracula Museum in Whitby</b> &mdash; right-click t&rsquo; museum boards by t&rsquo; harbour.</span></div>`);
    }
    if (arcDef && q.standingIndex() < arcDef.minStanding) {
      this.el('div', 'recipe unavail quest-row', list,
        `<div class="r-name"><b>\u2605 ${arcDef.title}</b><br><span class="r-needs">Folk don&rsquo;t trust thee wi&rsquo; this yet &mdash; needs &ldquo;${['Newcomer', 'Known', 'Welcomed', 'Respected', 'Treasured'][arcDef.minStanding]}&rdquo; standing. Talk to ${q.dispName(arcDef.giver)} when tha&rsquo;s ready.</span></div>`);
    } else if (arcDef && !q.offers[arcDef.giver]) {
      this.el('div', 'recipe unavail quest-row', list,
        `<div class="r-name"><b>\u2605 ${arcDef.title}</b><br><span class="r-needs">${q.dispName(arcDef.giver)} wants a word about this &mdash; go an&rsquo; talk to &rsquo;em.</span></div>`);
    }
    for (const [giver, inst] of Object.entries(q.offers)) {
      if (q.sites && ['james','glinda','harry','cc','karen'].includes(giver)) continue;
      this.el('div', 'recipe unavail quest-row', list,
        `<div class="r-name"><b>${inst.arc ? '\u2605 ' : ''}${inst.title}</b><br><span class="r-needs">${q.dispName(giver)} has this job going &mdash; have a natter wi&rsquo; &rsquo;em.</span></div>`);
    }
    for (const inst of q.boardOffers) {
      const row = this.el('div', 'recipe quest-row', list);
      row.innerHTML = `<div class="r-name"><b>${inst.title}</b><br><span class="r-needs">${inst.desc}</span></div>`;
      const b = this.el('button', 'mc chat-btn', row, 'Tek it');
      b.addEventListener('click', () => {
        if (q.accept(inst, true)) this.openBoard(fromBoard);
      });
    }
    if (!q.boardOffers.length && !Object.keys(q.offers).length && !arcDef) {
      this.el('div', 'chat-msg sys', list, 'Nowt doing today. T&rsquo; moor keeps its own counsel.');
    }

    // ---- T' Tradin' Post: player-to-player swaps ower t' relay (shared worlds only) ----
    this.buildStallSection(this.boardPanel, fromBoard);

    // ---- Become a Farmer (Slice 2): the registered-farm path, always shown for legibility ----
    {
      const g = this.game;
      const fs = g.player.farmStatus || { registered: false };
      const head = g.farmHeadCount();
      this.el('div', 'inv-title', this.boardPanel, 'Become a Farmer');
      if (fs.registered) {
        this.el('div', 'r-needs', this.boardPanel,
          '🌾 <b>Tha&rsquo;s a registered farmer o&rsquo; Moorstead parish.</b> Thi fold&rsquo;s on t&rsquo; books.');
        const herd = g.atMarketTown() ? g.droveHeadNear() : [];
        if (herd.length > 0) {
          const pay = g.economy.format(droveValue(herd, g.economy.standing()));
          const row = this.el('div', 'recipe quest-row', this.boardPanel);
          row.innerHTML = `<div class="r-name"><b>Sell thi droved flock</b><br><span class="r-needs">${herd.length} head in t&rsquo; yard &mdash; fetches <b>${pay}</b></span></div>`;
          const sb = this.el('button', 'mc chat-btn trade-btn', row, 'Sell at t’ mart');
          sb.addEventListener('click', () => { if (g.sellDrove()) this.openBoard(fromBoard); });
        }
        // Sell pigs individually
        const pets = g.player.pets || [];
        const pigs = pets.filter(p => p && p.kind === 'pig');
        if (pigs.length > 0 && g.atMarketTown()) {
          const row = this.el('div', 'recipe quest-row', this.boardPanel);
          const pigPrice = g.economy.format(g.economy.livestockPrice('pig', g.economy.standing()));
          row.innerHTML = `<div class="r-name"><b>Sell Saddleback Pig</b><br><span class="r-needs">Sell ${pigs[0].name} for <b>${pigPrice}</b></span></div>`;
          const sb = this.el('button', 'mc chat-btn trade-btn', row, 'Sell Pig');
          sb.addEventListener('click', () => { if (g.sellPig(pigs[0].name)) this.openBoard(fromBoard); });
        }
      } else {
        const need = FARM_THRESHOLD;
        const atMkt = g.atMarketTown();
        const bal = g.economy.balance;
        this.el('div', 'r-needs', this.boardPanel,
          `Keep <b>${need} head</b> o&rsquo; stock penned in a fold, then register here for a <b>${g.economy.format(CHARTER_FEE)}</b> charter.`);
        this.el('div', 'r-needs', this.boardPanel,
          head >= need
            ? `<b style="color:#9ec27a">${head}/${need} head penned</b> &mdash; tha&rsquo;s ready to register.`
            : `<b>${head}/${need} head penned</b> &mdash; pen <b>${need - head}</b> more.`);
        const chk = farmRegisterCheck({ head, registered: false, brass: bal, atMarket: atMkt });
        if (chk.ok) {
          const row = this.el('div', 'recipe quest-row', this.boardPanel);
          row.innerHTML = `<div class="r-name"><b>Register thi farm</b><br><span class="r-needs">pay t&rsquo; ${g.economy.format(CHARTER_FEE)} charter</span></div>`;
          const b = this.el('button', 'mc chat-btn', row, 'Register');
          b.addEventListener('click', () => { if (g.registerFarm()) this.openBoard(fromBoard); });
        } else if (head >= need && !atMkt) {
          this.el('div', 'r-needs', this.boardPanel, 'Come to <b>Moorstead</b>&rsquo;s notice board to sign t&rsquo; register.');
        } else if (head >= need && chk.reason === 'poor') {
          this.el('div', 'r-needs', this.boardPanel, `Tha needs <b>${g.economy.format(CHARTER_FEE)}</b> for t&rsquo; charter (tha&rsquo;s ${g.economy.format(bal)}).`);
        }
      }
    }

    // ---- Thi Deeds: stake a plot, keep it with upkeep (Living Moor Slice 2) ----
    {
      const g = this.game;
      const deeds = (g.world && g.world.deeds) || [];
      this.el('div', 'inv-title', this.boardPanel, 'Thi Deeds');
      const stakeFee = deedFee('claim', 8);
      this.el('div', 'r-needs', this.boardPanel,
        `Stake a <b>claim</b> to hold a plot (8m round) for <b>${g.economy.format(stakeFee)}</b>, then a little upkeep each week. (Claims protect thi builds, that lands soon.)`);
      // necessity spine: t' parish registers nowt for a stranger — mirror the
      // hard gate in game.stakeClaim/stakeMine as needs-text (no dead buttons).
      const vouchGated = !g.freeWorld() && !g.player.creative
        && !(g.player.vouches || []).length && g.quests.standingIndex() < 3;
      const VOUCH_MSG = 'T&rsquo; parish won&rsquo;t register a deed for a stranger &mdash; ask a friend to vouch for thee first.';
      const stakeRow = this.el('div', 'recipe quest-row', this.boardPanel);
      stakeRow.innerHTML = `<div class="r-name"><b>Stake a claim where tha stands</b><br><span class="r-needs">${g.economy.format(stakeFee)} charter</span></div>`;
      if (vouchGated) {
        this.el('div', 'r-needs', this.boardPanel, VOUCH_MSG);
      } else {
        const sb = this.el('button', 'mc chat-btn', stakeRow, 'Stake');
        sb.addEventListener('click', () => { if (g.stakeClaim(8)) this.openBoard(fromBoard); });
      }

      // Find unlicensed mine entrance near player
      let nearUnlicensedMine = null;
      const px = Math.floor(g.player.pos.x);
      const py = Math.floor(g.player.pos.y);
      const pz = Math.floor(g.player.pos.z);
      outerLoop:
      for (let dx = -8; dx <= 8; dx++) {
        for (let dy = -4; dy <= 4; dy++) {
          for (let dz = -8; dz <= 8; dz++) {
            const bx = px + dx;
            const by = py + dy;
            const bz = pz + dz;
            if (g.world.getBlock(bx, by, bz) === B.MINE_ENTRANCE) {
              const activeMine = g.world.deeds.some(d => d.kind === 'mine' && !d.lapsedDay && (bx - d.cx) ** 2 + (bz - d.cz) ** 2 <= d.radius * d.radius);
              if (!activeMine) {
                nearUnlicensedMine = { x: bx, y: by, z: bz };
                break outerLoop;
              }
            }
          }
        }
      }

      if (nearUnlicensedMine) {
        const mineFee = deedFee('mine', 5, 10);
        const mineRow = this.el('div', 'recipe quest-row', this.boardPanel);
        mineRow.innerHTML = `<div class="r-name"><b>Buy Mining Licence</b><br><span class="r-needs">${g.economy.format(mineFee)} fee (10m depth) for mine at ${nearUnlicensedMine.x}, ${nearUnlicensedMine.z}</span></div>`;
        if (vouchGated) {
          this.el('div', 'r-needs', this.boardPanel, VOUCH_MSG);
        } else {
          const mb = this.el('button', 'mc chat-btn', mineRow, 'Licence');
          mb.addEventListener('click', () => {
            if (g.stakeMine(nearUnlicensedMine.x, nearUnlicensedMine.z, 10)) {
              this.openBoard(fromBoard);
            }
          });
        }
      }

      if (!deeds.length) {
        this.el('div', 'chat-msg sys', this.boardPanel, 'Tha holds no deeds yet.');
      } else {
        for (const d of deeds) {
          const up = weeklyUpkeep(d.kind, d.radius, d.depth);
          const status = d.lapsedDay
            ? '<span style="color:#d87a5a">lapsed, settle to save it</span>'
            : `paid for ${Math.max(0,Math.ceil(d.paidUntilDay-g.deedDay()))} more game days`;
          
          const row = this.el('div', 'recipe quest-row', this.boardPanel);
          if (d.kind === 'mine') {
            const nextDepth = d.depth + 10;
            const upgradeCost = nextDepth <= 40 ? (deedFee('mine', 5, nextDepth) - deedFee('mine', 5, d.depth)) : 0;
            const upgradeText = nextDepth <= 40 ? ` ; upgrade ${nextDepth}m: ${g.economy.format(upgradeCost)}` : '';
            row.innerHTML = `<div class="r-name"><b>Mining Licence at ${d.cx}, ${d.cz}</b> (depth ${d.depth}m)<br><span class="r-needs">${status} ; upkeep ${g.economy.format(up)}/wk${upgradeText}</span></div>`;
            
            const pb = this.el('button', 'mc chat-btn', row, 'Settle up');
            pb.addEventListener('click', () => { if (g.settleUp(d.id)) this.openBoard(fromBoard); });
            
            if (!d.lapsedDay && d.depth < 40) {
              const ub = this.el('button', 'mc chat-btn', row, 'Upgrade');
              ub.addEventListener('click', () => { if (g.upgradeMine(d.id)) this.openBoard(fromBoard); });
            }
          } else {
            row.innerHTML = `<div class="r-name"><b>${d.kind} at ${d.cx}, ${d.cz}</b> (${d.radius}m)<br><span class="r-needs">${status} ; upkeep ${g.economy.format(up)}/wk</span></div>`;
            const pb = this.el('button', 'mc chat-btn', row, 'Settle up');
            pb.addEventListener('click', () => { if (g.settleUp(d.id)) this.openBoard(fromBoard); });
          }
        }
      }
    }

    const close = this.el('button', 'mc', this.boardPanel, 'Reet, Ta');
    close.addEventListener('click', () => this.game.closeScreens());
    this.show('boardScreen');
  }

  // ============ T' Moorstead Gazette ============
  // A period broadsheet in t' board panel. Fetched lazily (first read per session),
  // cached in memory; a slow week's first print shows "t' press is still runnin'",
  // an' a dead brain gets a kind line — t' board itself is never blocked.
  openGazette(fromBoard) {
    this.boardPanel.innerHTML = '';
    const news = homeNews(this.game.quests);
    if (news.length) this.el('div','r-needs rail-times',this.boardPanel,'<b>From your corner of the moor</b><br>'+news.join('<br>'));
    const sheet = this.el('div', 'gazette-sheet', this.boardPanel);
    const failLine = '<div class="gazette-masthead">THE MOORSTEAD GAZETTE</div>' +
      '<div class="gazette-body gazette-wait"><i>T&rsquo; Gazette&rsquo;s not come up frae t&rsquo; printers &mdash; try again in a bit.</i></div>';
    if (this.gazetteCache) {
      sheet.innerHTML = buildGazetteHTML(this.gazetteCache);
    } else {
      sheet.innerHTML = '<div class="gazette-masthead">THE MOORSTEAD GAZETTE</div>' +
        '<div class="gazette-body gazette-wait"><i>T&rsquo; press is still runnin&rsquo;&hellip;</i></div>';
      if (!this.gazettePending) {
        this.gazettePending = gazette().then(gz => {
          this.gazettePending = null;
          if (gz && Array.isArray(gz.stories)) this.gazetteCache = gz;   // cache good issues only — a failure retries next read
          return gz;
        });
      }
      this.gazettePending.then(() => {
        if (sheet.isConnected) {   // still on t' gazette view (not re-rendered away)
          sheet.innerHTML = this.gazetteCache ? buildGazetteHTML(this.gazetteCache) : failLine;
        }
      });
    }
    const back = this.el('button', 'mc', this.boardPanel, 'Back to t&rsquo; board');
    back.addEventListener('click', () => this.openBoard(fromBoard));
    const close = this.el('button', 'mc', this.boardPanel, 'Reet, Ta');
    close.addEventListener('click', () => this.game.closeScreens());
    this.show('boardScreen');
  }

  // ============ inn notes board (D6) ============
  // Shared worlds read this.game.net.notes (relay-authoritative, kept live by
  // the 'notes' broadcast); solo worlds read this.game.loadSoloNotes() (a local
  // localStorage board, same shape). Both use the SAME cap numbers (parlour.js's
  // NOTE_CAP_PER_PLAYER/NOTE_CAP_BOARD) so the two boards read identically.
  openInnNotes() {
    const g = this.game;
    this.notesPanel.innerHTML = '';
    this.el('div', 'inv-title', this.notesPanel, 'T&rsquo; Inn Notes Board');
    this.el('div', 'r-needs', this.notesPanel,
      'Pin a notice for t&rsquo; parish to see, or read what others have left.');

    const myPid = g.netActive ? (g.net && g.net.diag && g.net.diag.pid) : g.devicePid();
    const notes = g.netActive ? ((g.net && g.net.notes) || []) : g.loadSoloNotes();

    const list = this.el('div', 'recipes board-list', this.notesPanel);
    if (!notes.length) {
      this.el('div', 'chat-msg sys', list, 'Nowt pinned up yet. Be t&rsquo; first.');
    }
    for (const n of notes) {
      const row = this.el('div', 'recipe quest-row', list);
      row.innerHTML = `<div class="r-name"><b>${escHtml(n.name || 'A rambler')}</b><br>` +
        `<span class="r-needs">${escHtml(n.text)}</span></div>`;
      if (n.pid === myPid) {
        const pull = this.el('button', 'mc chat-btn', row, 'Pull Down');
        pull.addEventListener('click', () => g.pullInnNote(n.id));
      }
    }

    const mine = notes.filter(n => n.pid === myPid).length;
    const postRow = this.el('div', 'brass-well', this.notesPanel);
    if (mine >= NOTE_CAP_PER_PLAYER) {
      this.el('div', 'r-needs', postRow, 'Tha&rsquo;s already got two notices up &mdash; pull one down to pin a fresh one.');
    } else if (notes.length >= NOTE_CAP_BOARD) {
      this.el('div', 'r-needs', postRow, 'T&rsquo; board&rsquo;s full up &mdash; nowt more&rsquo;ll fit till summat comes down.');
    } else {
      const ta = this.el('textarea', 'chat-input', postRow);
      ta.maxLength = 160;
      ta.rows = 2;
      ta.placeholder = 'Pin a notice for t’ parish...';
      const btn = this.el('button', 'mc chat-btn', postRow, 'Pin a Note');
      btn.addEventListener('click', () => {
        const text = ta.value.trim();
        if (!text) return;
        g.postInnNote(text);
      });
    }

    const close = this.el('button', 'mc', this.notesPanel, 'Reet, Ta');
    close.addEventListener('click', () => this.game.closeScreens());
    this.show('notesScreen');
  }

  // Called by multiplayer.js when a 'notes' broadcast lands, so the panel stays
  // live while open (same idiom openBoard uses for a live 'stalls'/'deeds' update).
  onNotesUpdated() {
    if (this.notesScreen.className.indexOf('hidden') === -1) this.openInnNotes();
  }

  // ============ pub games (D4) ============
  // Two panels share gameScreen/gamePanel: the pre-game challenge (opponent +
  // wager stepper) and the live board. Both wipe and rebuild gamePanel, same
  // idiom as openBoard/openGazette above.

  openGameChallenge(tableInfo, opponent) {
    const g = this.game;
    this.gamePanel.innerHTML = '';
    const label = gameLabel(tableInfo.game);
    this.el('div', 'inv-title', this.gamePanel, label);
    this.el('div', 'r-needs', this.gamePanel,
      `Tha's sat down across from <b>${escHtml(opponent.name)}</b>.`);

    const wagerRow = this.el('div', 'recipe quest-row', this.gamePanel);
    let wager = Math.min(2, WAGER_MAX, g.player.brass || 0);
    const wagerLabel = this.el('div', 'r-name', wagerRow, '');
    const renderWagerLabel = () => {
      wagerLabel.innerHTML = wager > 0
        ? `Wager: <b>${g.economy.format(wager)}</b>`
        : 'Wager: <b>friendly (nowt staked)</b>';
    };
    renderWagerLabel();
    const minus = this.el('button', 'mc chat-btn', wagerRow, '−');
    minus.addEventListener('click', () => { wager = Math.max(0, wager - 1); renderWagerLabel(); });
    const plus = this.el('button', 'mc chat-btn', wagerRow, '+');
    plus.addEventListener('click', () => {
      wager = Math.min(WAGER_MAX, g.player.brass || 0, wager + 1);
      renderWagerLabel();
    });

    const actionRow = this.el('div', 'recipe quest-row', this.gamePanel);
    const play = this.el('button', 'mc', actionRow, 'Play');
    play.addEventListener('click', () => g.startGameSession(tableInfo, opponent, wager));
    const nevermind = this.el('button', 'mc', actionRow, 'Never mind');
    nevermind.addEventListener('click', () => g.closeScreens());

    this.show('gameScreen');
  }

  // The live board: title, a monospace board (renderBoard), legal-move buttons
  // (two-step from/to for merrils+draughts, flat lists for dominoes+shoveha),
  // and — once the session is over — the result + Sit back / Stand up.
  openGameTable(session) {
    const g = this.game;
    this.gamePanel.innerHTML = '';
    const label = gameLabel(session.gameId);
    this.el('div', 'inv-title', this.gamePanel,
      `${label} &mdash; versus ${escHtml(session.opponent.name)} &mdash; wager ${session.wager > 0 ? g.economy.format(session.wager) : 'friendly'}`);

    this.el('pre', 'game-board', this.gamePanel, escHtml(renderBoard(session)));

    const vk = g.era === 'viking';
    if (session.over) {
      const resultText = session.result === 'w' ? (vk ? 'Victory is yours!' : "Tha's won!")
        : session.result === 'd' ? 'A draw.'
        : (vk ? 'Defeated.' : "Tha's lost.");
      this.el('div', 'r-needs', this.gamePanel, `<b>${resultText}</b>`);
      const actionRow = this.el('div', 'recipe quest-row', this.gamePanel);
      const sitBack = this.el('button', 'mc', actionRow, vk ? 'Play again' : 'Sit back');
      sitBack.addEventListener('click', () => g.rematchGame());
      const standUp = this.el('button', 'mc', actionRow, 'Stand up');
      standUp.addEventListener('click', () => g.endGameSession('stand-up'));
      this.show('gameScreen');
      return;
    }

    // player 0 is always the challenger (ENGINE-CONTRACT.md) — only show move
    // buttons on their go; the NPC's go is a 500ms wait (main.js:applyPlayerMove
    // schedules sessionNpcReply) with nothing to click.
    const playersGo = ENGINES[session.gameId].currentPlayer(session.state) === 0;
    this.el('div', 'r-needs', this.gamePanel, playersGo ? (vk ? 'Your move.' : "Thi go.") : (vk ? 'Opponent is thinking&hellip;' : "Their go &mdash; wait a moment."));

    if (playersGo) {
      const moves = ENGINES[session.gameId].legalMoves(session.state);
      const movesRow = this.el('div', 'recipes board-list', this.gamePanel);
      this._renderGameMoves(session, moves, movesRow);
    }

    const standUpRow = this.el('div', 'recipe quest-row', this.gamePanel);
    const standUp = this.el('button', 'mc', standUpRow, 'Stand up (forfeit)');
    standUp.addEventListener('click', () => g.endGameSession('stand-up'));

    this.show('gameScreen');
  }

  // Move buttons: merrils/draughts moves carry a `from`/`to` (or `to` only for
  // merrils placement) — group by origin first, so a long move list stays a
  // manageable two-click pick rather than one huge flat row. Dominoes/shoveha
  // moves are already a short flat list (a hand of ≤7 tiles / 27 shove
  // choices) — one click plays them directly.
  _renderGameMoves(session, moves, container) {
    if (!moves.length) return;
    const g = this.game;
    const play = (move) => g.applyPlayerMove(move);

    if (session.gameId === 'merrils' || session.gameId === 'draughts' || session.gameId === 'hnefatafl') {
      // Reset the panel-local from-pick the instant the underlying position
      // changes (keyed on plies, not just gameId) — a stale pick from the
      // PREVIOUS move must never survive into this one, but the picker's own
      // "choose a destination" re-render (same plies) must keep it.
      const posKey = session.gameId + ':' + session.plies;
      if (this._gameFromPickKey !== posKey) { this._gameFromPickKey = posKey; this._gameFromPick = null; }

      // group by "from" (merrils placement moves have no `from` — group those
      // under a single 'place' pseudo-key instead)
      const groups = new Map();
      for (const m of moves) {
        const key = m.type === 'place' ? 'place' : String(m.from);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(m);
      }
      if (groups.size === 1 && !this._gameFromPick) {
        // only one origin (or all placements) — skip the redundant first click
        this._gameFromPick = [...groups.keys()][0];
      }
      if (this._gameFromPick && groups.has(this._gameFromPick)) {
        if (groups.size > 1) {
          const back = this.el('button', 'mc chat-btn', container, '← back');
          back.addEventListener('click', () => { this._gameFromPick = null; this.openGameTable(session); });
        }
        for (const m of groups.get(this._gameFromPick)) {
          const lbl = m.type === 'place' ? `place ${m.to}` : `${m.from} → ${m.to}`;
          const removeNote = m.remove != null ? ` (take ${m.remove})` : '';
          const b = this.el('button', 'mc chat-btn', container, lbl + removeNote);
          b.addEventListener('click', () => { this._gameFromPick = null; play(m); });
        }
      } else {
        for (const key of groups.keys()) {
          const lbl = key === 'place' ? 'place a new man' : `piece at ${key}`;
          const b = this.el('button', 'mc chat-btn', container, lbl);
          b.addEventListener('click', () => { this._gameFromPick = key; this.openGameTable(session); });
        }
      }
      return;
    }

    if (session.gameId === 'dominoes') {
      for (const m of moves) {
        const lbl = m.type === 'knock' ? 'Knock' : `[${m.tile[0]}|${m.tile[1]}] → ${m.end}`;
        const b = this.el('button', 'mc chat-btn', container, lbl);
        b.addEventListener('click', () => play(m));
      }
      return;
    }

    // shoveha: bed x strength grid, flat
    for (const m of moves) {
      const b = this.el('button', 'mc chat-btn', container, `bed ${m.bed}, ${m.strength}`);
      b.addEventListener('click', () => play(m));
    }
  }

  // ============ T' Tradin' Post (market stalls v1) ============
  // Offer board over t' relay: open offers with Swap/Pull-back, plus a compose row
  // (one give-stack for one want-stack; t' wire allows up to 3 a side). Items only,
  // no brass; every cap is enforced server-side an' all it does with thi goods rides
  // t' EXISTING gift mechanism. Names off t' wire are escaped, always.
  buildStallSection(panel, fromBoard) {
    const g = this.game;
    this.el('div', 'inv-title', panel, 'T&rsquo; Tradin&rsquo; Post');
    if (!(g.netActive && g.net && g.net.connected)) {
      this.el('div', 'r-needs', panel, 'Swaps wi&rsquo; other folk only work on t&rsquo; <b>shared moor</b>.');
      return;
    }
    const net = g.net;
    const myPid = net.diag.pid;
    if (!net.stallsSynced) net.sendStallList();   // lazy: t' reply re-renders this board
    const offers = (Array.isArray(net.stalls) ? net.stalls : []).filter(offerShapeOk);
    const counts = countsFromSlots(g.player.slots);
    this.el('div', 'r-needs', panel,
      'Pin a swap: what tha&rsquo;ll <b>give</b> for what tha <b>wants</b>. Thi give-goods go in escrow ' +
      'till somebody teks it (or tha pulls it back). Items only &mdash; no brass.');
    const list = this.el('div', 'recipes board-list', panel);
    if (!offers.length) this.el('div', 'chat-msg sys', list, 'No swaps pinned up just now.');
    for (const o of offers) {
      const row = this.el('div', 'recipe quest-row', list);
      row.innerHTML = stallRowHTML(o);
      if (o.pid === myPid) {
        const wb = this.el('button', 'mc chat-btn', row, 'Pull it back');
        wb.addEventListener('click', () => g.stallWithdraw(o.id));
      } else {
        const online = net.remotes.has(o.pid);
        const afford = hasStacks(counts, o.want);
        const ab = this.el('button', 'mc chat-btn trade-btn' + (online && afford ? '' : ' locked'), row, 'Swap');
        if (online && afford) {
          ab.addEventListener('click', () => g.stallAccept(o));
        } else {
          ab.disabled = true;
          this.bindTooltip(ab, online
            ? `Tha needs ${escHtml(describeStacks(o.want))} in thi pockets first.`
            : 'They&rsquo;re away just now &mdash; try when they&rsquo;re about.');
        }
      }
    }
    // compose: a give-picker frae thi pockets, a want-picker frae t' catalogue
    const mine = offers.filter(o => o.pid === myPid);
    if (mine.length >= STALL_MAX_MINE) {
      this.el('div', 'r-needs', panel, `Tha&rsquo;s ${STALL_MAX_MINE} swaps pinned already &mdash; pull one back to post another.`);
      return;
    }
    if (offers.length >= STALL_MAX_ROOM) {
      this.el('div', 'r-needs', panel, 'T&rsquo; board&rsquo;s full o&rsquo; swaps &mdash; try again later.');
      return;
    }
    const haveIds = Object.keys(counts).map(Number).filter(id => !TOOLS[id]);   // worn tools stay out o' t' post
    if (!haveIds.length) {
      this.el('div', 'r-needs', panel, 'Nowt in thi pockets to offer yet.');
      return;
    }
    const comp = this.el('div', 'stall-compose', panel);
    const mkSel = (ids) => {
      const sel = this.el('select', 'stall-sel', comp);
      for (const id of ids) {
        const opt = this.el('option', '', sel, escHtml(itemName(id)));
        opt.value = String(id);
      }
      return sel;
    };
    const mkN = () => {
      const inp = this.el('input', 'stall-n', comp);
      inp.type = 'number'; inp.min = '1'; inp.max = String(STALL_MAX_QTY); inp.value = '1';
      return inp;
    };
    this.el('span', '', comp, 'Give');
    const giveSel = mkSel(haveIds);
    const giveN = mkN();
    this.el('span', '', comp, 'for');
    const wantSel = mkSel(CREATIVE_ITEMS.filter(id => !TOOLS[id]));
    const wantN = mkN();
    const pb = this.el('button', 'mc chat-btn', comp, 'Pin it up');
    pb.addEventListener('click', () => {
      const gid = +giveSel.value, wid = +wantSel.value;
      const gn = Math.max(1, Math.min(STALL_MAX_QTY, Math.round(+giveN.value || 1)));
      const wn = Math.max(1, Math.min(STALL_MAX_QTY, Math.round(+wantN.value || 1)));
      if (g.stallPost([[gid, gn]], [[wid, wn]])) this.openBoard(fromBoard);
    });
  }

  // ============ Dracula Museum ============
  openMuseum() {
    const q = this.game.quests;
    this.museumPanel.innerHTML = '';
    this.el('div', 'inv-title', this.museumPanel, 'Dracula Museum &mdash; Whitby');
    this.el('div', 'r-needs museum-intro', this.museumPanel,
      'How a Dublin writer&rsquo;s 1890 holiday on these cliffs gave England its most famous vampire.');

    const exhibits = [
      {
        title: 'Bram Stoker in Whitby, 1890',
        text: 'Stoker stayed at Mrs Veazey&rsquo;s guesthouse on the West Cliff and spent his days walking the harbour, the churchyard of St Mary&rsquo;s, and the 199 Steps. He read local guidebooks, listened to sailors&rsquo; tales, and filled notebooks with atmosphere &mdash; fog, gulls, the abbey ruin above the town, jet workshops clattering in narrow yards.',
      },
      {
        title: 'The Abbey &amp; the Atmosphere',
        text: 'Whitby Abbey &mdash; Benedictine, then ruined by Henry VIII &mdash; broods over the town on the east cliff. Stoker placed Dracula in the form of a great dog leaping ashore and running up the 199 Steps. The real abbey gave him scale, decay, and the sense that old powers still linger in stone.',
      },
      {
        title: 'The Demeter',
        text: 'In the novel, the Russian schooner <em>Demeter</em> runs aground below the East Cliff with all hands dead and a huge dog aboard that bounds ashore. Whitby&rsquo;s treacherous harbour mouth and sudden sea-fogs made the wreck believable. Fishermen here still watch the horizon turn strange before a haar rolls in.',
      },
      {
        title: 'Jet, Gulls &amp; Sea-Fog',
        text: 'Victorian Whitby lived on jet carving and fishing. Black jewellery, wet ropes, herring scales, gas lamps in mist &mdash; Stoker braided the town&rsquo;s real textures into Gothic terror without naming every street. That is why it feels as if the story happened here rather than anywhere else.',
      },
      {
        title: 'Why Folk Say He Walks t&rsquo; Moor',
        text: 'The book ends inland, but travellers brought the tale up the Esk valley onto the moors. A foreign count, a black dog, holy water and a stake &mdash; old village wisdom mixed with Stoker&rsquo;s fiction. Some nights, out past Wade&rsquo;s Causey, folk swear they feel watched long afore owt shows itssen.',
      },
    ];

    for (const ex of exhibits) {
      const row = this.el('div', 'museum-exhibit', this.museumPanel);
      this.el('div', 'museum-exhibit-title', row, ex.title);
      this.el('div', 'museum-exhibit-text', row, ex.text);
    }

    const offer = q.museumOffer();
    const readingDrac2 = q.active.some(a => a.dracArc && q.step(a)?.kind === 'museum');

    if (offer) {
      const b = this.el('button', 'mc chat-btn quest-btn', this.museumPanel,
        `Begin: <b>${offer.title}</b>`);
      b.addEventListener('click', () => {
        if (q.accept(offer, false)) {
          this.closeScreens();
          this.toast('New venture: <b>' + offer.title + '</b> &mdash; explore Whitby, then t\u2019 abbey an\u2019 t\u2019 moors.', 6000);
        }
      });
    } else if (readingDrac2) {
      const b = this.el('button', 'mc chat-btn done-btn', this.museumPanel, 'I\u2019ve read t\u2019 exhibits');
      b.addEventListener('click', () => {
        if (q.onMuseumRead()) this.closeScreens();
      });
    } else if (q.draculaDone()) {
      this.el('div', 'chat-msg sys', this.museumPanel,
        'Count Dracula&rsquo;s laid to rest &mdash; but t\u2019 story that began in this room changed t\u2019 moors forever.');
    }

    const close = this.el('button', 'mc', this.museumPanel, 'Out into t\u2019 harbour air');
    close.addEventListener('click', () => this.game.closeScreens());
    this.show('museumScreen');
  }

  setDread(v) {
    this.dreadOverlay.style.opacity = String(Math.max(0, Math.min(0.72, v * 0.65)));
  }

  // a white screen-flash blip for a lightning strike; the CSS transition fades it
  // back out, so the storm controller need only blip it up on each strike.
  setStormFlash(v) {
    if (!this.stormFlash) return;
    this.stormFlash.style.opacity = String(Math.max(0, Math.min(0.85, v)));
  }

  // ============ HUD quest tracker ============
  // Called every frame but throttled to ~2x/sec, an' the DOM's only touched when
  // the text actually changes \u2014 bearings tick over, they don't churn layout.
  _starterChecklistHTML() {
    const g = this.game;
    const p = g && g.player;
    if (!p || p.creative || p.dead || g.state !== 'playing' || g.peekingMap || this._starterDismissed) return '';
    const doneSet = new Set(p.milestonesDone || []);
    const hasLog = doneSet.has('first_log') || p.countItem(B.LOG) > 0 || p.countItem(B.PLANKS) > 0;
    const hasBench = doneSet.has('first_bench') || p.countItem(B.BENCH) > 0 || (g.nearBench && g.nearBench());
    const hasTool = p.slots && p.slots.some(s => s && TOOLS[s.id]);
    const hasBase = !!(p.home && Number.isFinite(p.home.x));
    const hasTalked = !!this._playerSpokeOnce || doneSet.has('first_pick') || doneSet.has('stone_tools');
    if (hasLog && hasBench && hasTool && hasBase && hasTalked) return '';
    const vk = g.era === ERA_VIKING;
    const benchLbl = vk ? 'Timber Workbench' : 'Joiner’s Bench';
    const steps = [
      { ok: hasLog, title: 'Fell a tree for timber', sub: 'Hold Left-Click on a trunk' },
      { ok: hasBench, title: `Craft a ${benchLbl}`, sub: 'Press <kbd>E</kbd> → Planks, Sticks &amp; Bench' },
      { ok: hasTool, title: 'Craft your first tool', sub: `Place ${benchLbl} (Right-Click) → <kbd>E</kbd> Tools tab` },
      { ok: hasBase, title: 'Mark your home', sub: 'Plant a flag with <kbd>B</kbd> or Pause on open ground' },
      { ok: hasTalked, title: vk ? 'Explore &amp; meet settlers' : 'Talk or check the board', sub: vk ? '<kbd>T</kbd> Speak · <kbd>F</kbd> Board Longship' : '<kbd>T</kbd> Talk · <kbd>Q</kbd> Notice Board' },
    ];
    const doneN = steps.filter(s => s.ok).length;
    return `<div class="starter-card">`
      + `<div class="starter-head"><span>${vk ? '⚔ First Steps' : '✦ First Steps'} (${doneN}/${steps.length})</span>`
      + `<button class="starter-close" data-starter-close="1" title="Dismiss checklist">&times;</button></div>`
      + steps.filter(s=>!s.ok).slice(0,1).map((s, i) => `<div class="starter-step${s.ok ? ' done' : ''}">`
        + `<span class="starter-dot">${s.ok ? '✓' : (doneN + 1)}</span>`
        + `<div><b>${s.title}</b><span class="starter-sub">${s.sub}</span></div></div>`).join('')
      + `</div>`;
  }

  updateTracker() {
    const g = this.game;
    const now = performance.now();
    if (now < (this._trackerNextAt || 0)) return;
    this._trackerNextAt = now + 500;
    const q = g.quests;
    // out of the way when there's nowt tracked, tha's dead, or the big map's up
    const hide = !q || (!q.active.length && g.era !== ERA_VIKING) || (g.player && g.player.dead) || g.peekingMap;
    // the station departure chip rides in the same column (set ~1Hz by game.updateStationChip;
    // only while actually playing — never over the title, the map, or a death screen)
    const station = (g.state === 'playing' && g.player && !g.player.dead && !g.peekingMap)
      ? (this.stationChipHTML || '') : '';
    const starter = q?.active.length || g.era===ERA_VIKING ? '' : this._starterChecklistHTML();
    const html = starter + station + (hide ? '' : trackerHTML(q.trackerLines()));
    if (this.tracker.innerHTML !== html) {
      this.tracker.innerHTML = html;
      const btn = this.tracker.querySelector && this.tracker.querySelector('[data-starter-close]');
      if (btn) btn.addEventListener('click', () => { this._starterDismissed = true; this._trackerNextAt = 0; this.updateTracker(); });
    }
    // Keep bottom-right glanceable keycap strip era-accurate + live Base Flag bearing chip
    if (this.keyHints) {
      const era = (g && g.era) || '1900';
      const p = g && g.player;
      const h = p && p.home && Number.isFinite(p.home.x) ? p.home : null;
      let baseChip = '<span class="kh-item kh-btn kh-base-unset" data-set-base="1"><kbd>B</kbd> &#x1F6A9; Set Base</span>';
      if (h && p && p.pos) {
        const d = Math.hypot(h.x - p.pos.x, h.z - p.pos.z) | 0;
        const lbl = d <= 12 ? 'At Base' : `Base &middot; ${bearingLabel(p.pos.x, p.pos.z, h.x, h.z)}`;
        baseChip = `<span class="kh-item kh-btn kh-base-set" data-set-base="1" title="Press B to move your Base Flag here"><kbd>B</kbd> &#x1F6A9; ${lbl}</span>`;
      }
      const keySig = `${era}|${baseChip}`;
      if (this._keyHintsSig !== keySig) {
        this._keyHintsSig = keySig;
        const vk = era === ERA_VIKING;
        this.keyHints.innerHTML =
          baseChip +
          `<span class="kh-item"><kbd>E</kbd> Pack &amp; Tools</span>` +
          `<span class="kh-item"><kbd>T</kbd> Talk</span>` +
          `<span class="kh-item"><kbd>Tab</kbd> Map</span>` +
          (vk ? `<span class="kh-item"><kbd>F</kbd> Longship</span>` : `<span class="kh-item"><kbd>Q</kbd> Board</span>`) +
          `<span class="kh-item kh-btn" data-open-guide="1"><kbd>H</kbd> Guide</span>`;
        const bBtn = this.keyHints.querySelector('[data-set-base]');
        if (bBtn) bBtn.addEventListener('click', () => g && g.plantBaseFlagHere && g.plantBaseFlagHere());
        const gBtn = this.keyHints.querySelector('[data-open-guide]');
        if (gBtn) gBtn.addEventListener('click', () => this.openHow('Quick Start', '__play__'));
      }
      this.keyHints.style.display = (g.state === 'playing' && !(g.player && g.player.dead) && !g.peekingMap) ? 'flex' : 'none';
    }
  }

  // toggle title screen between login an' play states
  setLoggedIn(auth) {
    const loggedIn = !!auth;
    this.loginBox.classList.toggle('hidden', loggedIn);
    if (this.vikingPlayBox) this.vikingPlayBox.classList.toggle('hidden', !loggedIn);
    if (this.vicPlayBox) this.vicPlayBox.classList.toggle('hidden', !loggedIn);
    this.btnNew.classList.toggle('hidden', !loggedIn);
    this.btnShared.classList.toggle('hidden', !loggedIn);
    this.btnContinue.classList.toggle('hidden', !loggedIn);
    this.whoBox.classList.toggle('hidden', !loggedIn);
    this.compactTitle?.accountChanged(loggedIn);
    if (!loggedIn) return;
    if (auth.guest) {
      this.whoBox.innerHTML = 'Passing through as <b>a rambler</b> &mdash; <u id="swap-user">got an invite?</u>';
      document.getElementById('swap-user').onclick = () => this.game.logout();
      return;
    }
    if (auth.warden) {
      this.whoBox.innerHTML = 'Logged in as <b>Warden</b> &mdash; <u id="swap-user">log out</u>';
      document.getElementById('swap-user').onclick = () => this.game.logout();
      return;
    }
    const roster = (this.game.loadAccounts ? this.game.loadAccounts() : []).filter(a => a.acct !== auth.acct);
    let html = `Welcome back, <b>${escHtml(auth.name)}</b>`;
    if (roster.length) {
      html += '<div class="who-switch"><span class="lbl">play as:</span>' + roster.map(a =>
        `<button class="who-chip" data-acct="${escHtml(a.acct)}">${escHtml(a.name)}</button>` +
        `<button class="who-forget" data-forget="${escHtml(a.acct)}" title="forget this un">&times;</button>`
      ).join('') + '</div>';
    }
    html += '<div class="who-new"><u id="swap-user">+ someone new</u></div>';
    this.whoBox.innerHTML = html;
    document.getElementById('swap-user').onclick = () => this.game.logout();
    this.whoBox.querySelectorAll('.who-chip').forEach(b => { b.onclick = () => this.game.switchAccount(b.dataset.acct); });
    this.whoBox.querySelectorAll('.who-forget').forEach(b => { b.onclick = e => { e.stopPropagation(); this.game.forgetAccount(b.dataset.forget); }; });
  }

  // Brief self-fading atmospheric intro card situating the player in time & place on every entry.
  showEraIntro(era = '1900', placeName = '') {
    if (!this.eraBanner) return;
    clearTimeout(this._eraIntroT1);
    clearTimeout(this._eraIntroT2);
    const vk = era === ERA_VIKING;
    const place = placeName ? escHtml(placeName) : (vk ? 'Northumbria' : 'The North York Moors');
    this.eraBanner.className = vk ? 'era-banner viking' : 'era-banner victorian';
    this.eraBanner.innerHTML = `
      <div class="era-b-eyebrow">${vk ? 'C. 900 AD &middot; THE DANELAW' : 'C. 1900 &middot; NORTH YORKSHIRE'}</div>
      <div class="era-b-title">${place}</div>
      <div class="era-b-sub">${vk
        ? 'Norse timber steadings along the wild moors &amp; coast &mdash; longships sail off Hvítrbýr.'
        : 'Build on the open moor, catch a train or find the lost lamb in your journal.'}</div>
      <div class="era-b-foot"><kbd>E</kbd> Pack &middot; <kbd>B</kbd> Home &middot; <kbd>Q</kbd> Journal</div>`;
    // Force reflow so fade-in triggers cleanly on repeated world entries
    void this.eraBanner.offsetWidth;
    this.eraBanner.classList.add('show');
    this._eraIntroT1 = setTimeout(() => {
      if (this.eraBanner) this.eraBanner.classList.remove('show');
    }, 3800);
    this._eraIntroT2 = setTimeout(() => {
      if (this.eraBanner) this.eraBanner.classList.add('hidden');
    }, 4700);
  }

  // kind: 'warn' plays a soft wooden knock (bad news travels wi' a rap on t' door);
  // 'era' / 'tip' / 'milestone' / 'info' carry semantic accent bars and stay silent.
  toast(text, ms = 3500, kind = null) {
    // Suppress duplicate back-to-back messages so rapid triggers never pile up identically
    const last = this.toastBox.children[this.toastBox.children.length - 1];
    if (last && last.innerHTML === text) return;
    const cls = 'toast' + (kind && kind !== 'info' ? ' toast-' + kind : '');
    const t = this.el('div', cls, this.toastBox, text);
    setTimeout(() => {
      if (t.classList && typeof t.classList.add === 'function' && ms >= 400) {
        t.classList.add('toast-out');
        setTimeout(() => t.remove(), 240);
      } else {
        t.remove();
      }
    }, ms);
    while (this.toastBox.children.length > 3) this.toastBox.firstChild.remove();
    if (kind === 'warn') {
      const a = this.game && this.game.audio;
      if (a && a.warnKnock) a.warnKnock();
    }
  }

  // ============ HUD ============
  updateHUD(player, sky) {
    // hearts / hunger
    for (let i = 0; i < 10; i++) {
      const hv = player.health - i * 2;
      this.heartImgs[i].src = hv >= 2 ? this.heartFull : hv >= 1 ? this.heartHalf : this.heartEmpty;
      const fv = player.hunger - i * 2;
      this.foodImgs[i].src = fv >= 1 ? this.foodFull : this.foodEmpty;
    }
    const survival = !player.creative;
    this.heartsEl.style.visibility = survival ? 'visible' : 'hidden';
    this.hungerEl.style.visibility = survival ? 'visible' : 'hidden';
    const era = (this.game && this.game.world && this.game.world.gen && this.game.world.gen.era) || '1900';
    if (this.brassEl && this.game.economy) {
      this.brassEl.textContent = era === ERA_VIKING
        ? formatCurrency(Math.floor((player.brass || 0) / 12), ERA_VIKING)
        : '¤ ' + this.game.economy.format(player.brass);
    }

    // temperature pips
    for (let i = 0; i < 10; i++) {
      const tv = player.temperature - i * 2;
      this.tempImgs[i].src = tv >= 2 ? this.tempFull : tv >= 1 ? this.tempHalf : this.tempEmpty;
    }
    const wintry = this.game && this.game.season && this.game.season.warmth < 0;
    this.tempEl.style.visibility = (!player.creative && (player.temperature < 20 || wintry)) ? 'visible' : 'hidden';

    // fatigue glyph: opacity tracks fatigue/20; hidden below 1 fatigue and in creative
    // (visible in bairns/free worlds — speed penalties are off there, the glyph isn't).
    const showFatigue = !player.creative && player.fatigue >= 1;
    this.fatigueEl.style.visibility = showFatigue ? 'visible' : 'hidden';
    if (showFatigue) this.fatigueEl.style.opacity = String(Math.min(1, player.fatigue / 20));

    // air bubbles — show whenever air is draining OR head is submerged underwater
    const headSub = typeof player.headBlock === 'function' && player.headBlock() === B.WATER;
    const showAir = survival && (player.air < 10 || headSub);
    this.airRow.style.visibility = showAir ? 'visible' : 'hidden';
    if (showAir) {
      for (let i = 0; i < 10; i++) this.bubbles[i].style.visibility = player.air > i ? 'visible' : 'hidden';
    }

    this.vignette.style.opacity = Math.min(1, Math.max(0, player.hurtFlash * 2));
    const coldV = player.temperature < 6 ? (6 - player.temperature) / 6 : 0;
    if (coldV > 0) {
      this.coldVignette.style.background = `radial-gradient(ellipse at center, transparent 45%, rgba(200,225,255,${(coldV * 0.45).toFixed(3)}) 100%)`;
      this.coldVignette.style.opacity = '1';
    } else {
      this.coldVignette.style.opacity = '0';
    }

    if (this.invDirty) { this.renderHotbar(player); this.invDirty = false; }

    const px = Math.floor(player.pos.x), py = Math.floor(player.pos.y), pz = Math.floor(player.pos.z);
    // t' Great Fog takes thi bearings wi' it: no place name, no coordinates
    const _s = this.game && this.game.season && this.game.season.season;
    const _seasonStr = _s ? ' · ' + _s.charAt(0).toUpperCase() + _s.slice(1) : '';
    if (sky.moorFog > 0.6) {
      this.mapInfo.innerHTML =
        `<span style="color:#9aa0a8">Lost in t&rsquo; fog</span><br>` +
        `?, ?, ?<br>Day ${sky.day} &mdash; ${sky.timeName()}${_seasonStr}` +
        (player.creative ? '<br><span style="color:#d8b95a">Creative</span>' : '');
      return;
    }
    const loc = this.game.world ? this.game.world.gen.geo.locationName(px, pz) : '';
    this.mapInfo.innerHTML =
      `<span style="color:#d8b95a">${loc}</span><br>` +
      `${px}, ${py}, ${pz}<br>Day ${sky.day} &mdash; ${sky.timeName()}${_seasonStr}` +
      (this.game.standing ? `<br>Standing: <span style="color:#9ec27a">${this.game.standing}</span>` : '') +
      (player.creative ? '<br><span style="color:#d8b95a">Creative</span>' : '');
  }

  renderSlot(slotEl, stack) {
    slotEl.innerHTML = '';
    if (!stack) return;
    const img = document.createElement('img');
    img.src = getIconURL(stack.id);
    img.draggable = false;
    slotEl.appendChild(img);
    if (stack.n > 1) this.el('span', 'count', slotEl, stack.n);
    if (TOOLS[stack.id] && stack.dur < TOOLS[stack.id].dur) {
      const bar = this.el('div', 'dur', slotEl);
      const fill = this.el('i', '', bar);
      const f = stack.dur / TOOLS[stack.id].dur;
      fill.style.width = (f * 100) + '%';
      fill.style.background = f > 0.5 ? '#5ad85a' : f > 0.2 ? '#d8c85a' : '#d85a5a';
    }
  }

  renderHotbar(player) {
    this.hotbarEl.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const s = this.el('div', 'slot' + (i === player.hotbar ? ' sel' : ''), this.hotbarEl);
      this.renderSlot(s, player.slots[i]);
    }
  }

  drawBreakProgress(frac) {
    const ctx = this.breakCanvas.getContext('2d');
    ctx.clearRect(0, 0, 46, 46);
    if (frac <= 0) return;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(23, 23, 18, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
  }

  // ============ minimap ============
  drawMinimap(player, world) {
    const ctx = this.minimap.getContext('2d');
    const size = 160, scale = 2; // 2px per block, 80 block span
    // t' Great Fog blots t' map out entirely — folk navigate by memory or not at all
    if (this.game.sky && this.game.sky.moorFog > 0.6) {
      ctx.fillStyle = '#b9bec4';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#62676e';
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('T’ FOG’S DOWN', size / 2, 74);
      ctx.font = '11px sans-serif';
      ctx.fillText('tha’s on thi own out here', size / 2, 94);
      return;
    }
    const span = size / scale;
    const px = Math.floor(player.pos.x), pz = Math.floor(player.pos.z);
    const img = ctx.createImageData(size, size);
    const d = img.data;
    let curKey = null, cols = null;
    for (let sy = 0; sy < span; sy++) {
      const wx = px + (span >> 1) - sy;   // screen up = north (+x)
      for (let sx = 0; sx < span; sx++) {
        const wz = pz - (span >> 1) + sx; // screen right = east (+z)
        const cx = Math.floor(wx / CHUNK), cz = Math.floor(wz / CHUNK);
        const k = cx + ',' + cz;
        if (k !== curKey) { curKey = k; cols = world.surfaceColors(cx, cz); }
        let r = 12, g = 14, b = 20;
        if (cols) {
          const lx = wx - cx * CHUNK, lz = wz - cz * CHUNK;
          const o = (lz * CHUNK + lx) * 3;
          r = cols[o]; g = cols[o + 1]; b = cols[o + 2];
        }
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
          const idx = ((sy * scale + dy) * size + sx * scale + dx) * 4;
          d[idx] = r; d[idx + 1] = g; d[idx + 2] = b; d[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    // the railways drawn crisp over the terrain (every line), clipped to the window
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const { path } of world.gen.geo.railPaths()) {
      for (const [col, w] of [['rgba(28,28,28,0.85)', 3], ['rgba(203,183,132,0.95)', 1.2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
        let on = false;
        for (const pt of path.pts) {
          const sx = (pt.z - player.pos.z) * scale + size / 2, sy = -(pt.x - player.pos.x) * scale + size / 2;
          if (sx < -4 || sx > size + 4 || sy < -4 || sy > size + 4) { on = false; continue; }
          if (on) ctx.lineTo(sx, sy); else { ctx.moveTo(sx, sy); on = true; }
        }
        ctx.stroke();
      }
    }
    ctx.restore();
    // other folk on t' shared moor, if any are in t' window
    const net = this.game && this.game.net;
    if (net && net.remotes && net.remotes.size) {
      for (const r of net.remotes.values()) {
        const p = r.mob ? r.mob.pos : r.target; if (!p) continue;
        const sx = (p.z - player.pos.z) * scale + size / 2;   // right = east (+z)
        const sy = -(p.x - player.pos.x) * scale + size / 2;  // up = north (+x)
        if (sx < 3 || sx > size - 3 || sy < 3 || sy > size - 3) continue;
        ctx.fillStyle = '#5ad0ff'; ctx.strokeStyle = '#002'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(sx, sy, 3, 0, 7); ctx.fill(); ctx.stroke();
      }
    }
    // player arrow
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-player.yaw - Math.PI / 2);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // thi home base flag — unmistakable marker inside minimap + edge-clamped compass arrow when afar!
    if (player.home && Number.isFinite(player.home.x)) {
      const hx = (player.home.z - player.pos.z) * scale + size / 2;
      const hy = -(player.home.x - player.pos.x) * scale + size / 2;
      const h = homeSurvey(this.game);
      if (h) {
        ctx.save();
        ctx.strokeStyle = '#ffdf87';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3,2]);
        ctx.beginPath(); ctx.arc(hx,hy,h.radius*scale,0,Math.PI*2); ctx.stroke();
        ctx.restore();
      }
      const inView = hx > 8 && hx < size - 8 && hy > 14 && hy < size - 8;
      if (inView) {
        ctx.fillStyle = 'rgba(255, 212, 92, 0.34)';
        ctx.beginPath(); ctx.arc(hx + 1, hy - 3, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffe596'; ctx.fillRect(hx - 1, hy - 11, 2, 12);          // pole
        ctx.fillStyle = '#e0312b'; ctx.strokeStyle = '#1a0a08'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(hx + 1, hy - 11); ctx.lineTo(hx + 10, hy - 8); ctx.lineTo(hx + 1, hy - 5); ctx.closePath();
        ctx.fill(); ctx.stroke();                                                  // crimson pennant
      } else {
        // Edge-clamped directional beacon arrow pointing home when outside minimap range
        const dx = hx - size / 2, dy = hy - size / 2;
        const ang = Math.atan2(dy, dx);
        const rad = size / 2 - 10;
        const ex = size / 2 + Math.cos(ang) * rad, ey = size / 2 + Math.sin(ang) * rad;
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(ang);
        ctx.fillStyle = '#e8382c'; ctx.strokeStyle = '#ffdf78'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -5); ctx.lineTo(-2.5, 0); ctx.lineTo(-5, 5); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    // north marker
    ctx.fillStyle = '#d8b95a'; ctx.font = 'bold 11px sans-serif';
    ctx.fillText('N', size / 2 - 3, 11);
    this.drawMiningOnMinimap(ctx, player, scale, size, world);
  }

  setMiningHighlights(sites, ms = 60000) {
    const until = performance.now() + ms;
    this.miningHighlightUntil = until;
    this.miningHighlights = (sites || []).map(s => ({ ...s, until }));
  }

  guideMiningBlocked(player, world, reason, message, highlights) {
    this.toast(message, 9000);
    if (highlights && highlights.length) this.setMiningHighlights(highlights);
  }

  drawMiningOnMinimap(ctx, player, scale, size, world) {
    if (!world) return;
    const now = performance.now();
    for (const q of parishQuarries(world.deeds)) {
      drawMinimapMarker(ctx, player, scale, size, q.cx, q.cz, 'rgba(202,168,74,0.85)', 3, false);
    }
    for (const h of this.miningHighlights) {
      if (h.until <= now) continue;
      const pulse = 5 + Math.sin(now / 280) * 2;
      const col = h.kind === 'quarry' ? '#ffe080' : '#ffb040';
      drawMinimapMarker(ctx, player, scale, size, h.cx, h.cz, col, pulse, true);
    }
  }

  // ============ expanded "peek" map (hold Tab) ============
  mapTint(geo, x, z) {
    const ct = geo.coastT(x, z);
    if (ct > 0.5) return '#26415c';                                       // t' North Sea
    const h = geo.height(x, z);
    if (ct > 0.25 || (h >= 22 && h <= 27 && ct > 0.05)) return '#cdb98a'; // sands
    if (h < WATER_LEVEL) return '#3a5e7a';                                // beck or tarn
    const bog = geo.bogginess(x, z);
    if (h >= 33 && bog > 0.5) return '#39341f';                           // blanket bog
    if (h >= 33) return geo.heatheriness(x, z) > 0.3 ? '#6a4f6a' : '#5b4c3c'; // heather moor / bare top
    return '#4a5e34';                                                     // dale pasture
  }

  buildBigMap(player, world) {
    const geo = world.gen.geo;
    let minX, maxX, minZ, maxZ;
    if (geo.realWorld && geo.worldBounds) {
      // a real-OS world: fit the map exactly to the data extent so terrain never
      // gets extruded past the edge into strips, and skip the stylised landmarks
      ({ minX, maxX, minZ, maxZ } = geo.worldBounds());
    } else {
      minX = 1e9; maxX = -1e9; minZ = 1e9; maxZ = -1e9;
      const note = (x, z) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); };
      for (const v of geo.villages) note(v.x, v.z);
      for (const s of geo.railway()) note(s.x, s.z);
      for (const [x, z] of [[-700, -880], [540, 680], [-380, -620], [-260, 380], [CASTLE.x, CASTLE.z]]) note(x, z);
      note(player.pos.x, player.pos.z);
      // North is +x (up). The North Sea lies off +x, so pad there (the top).
      minX -= 140; maxX += 200; minZ -= 140; maxZ += 140;
    }
    const C = this.bigMap, W = C.width, H = C.height;
    const wwX = maxX - minX, wwZ = maxZ - minZ; // height spans world-x (N-S), width spans world-z (E-W)
    const sc = Math.min(W / wwZ, H / wwX);
    const offH = (W - wwZ * sc) / 2, offV = (H - wwX * sc) / 2;
    this._mapXf = { s: sc, offH, offV, minZ, maxX };
    // project world (x,z) -> screen: north (+x) up, east (+z) right
    const w2x = (x, z) => offH + (z - minZ) * sc;
    const w2y = (x, z) => offV + (maxX - x) * sc;
    const base = this.mapBase; base.width = W; base.height = H;
    const b = base.getContext('2d');
    b.fillStyle = '#0e1118'; b.fillRect(0, 0, W, H);
    const CELLS = 170, stepX = wwX / CELLS, stepZ = wwZ / CELLS;        // coarse terrain tint
    const cw = Math.ceil(stepZ * sc) + 2, ch = Math.ceil(stepX * sc) + 2;
    for (let i = 0; i < CELLS; i++) for (let j = 0; j < CELLS; j++) {
      const wx = minX + (i + 0.5) * stepX, wz = minZ + (j + 0.5) * stepZ;
      b.fillStyle = this.mapTint(geo, wx, wz);
      b.fillRect(Math.floor(w2x(wx, wz) - cw / 2), Math.floor(w2y(wx, wz) - ch / 2), cw, ch);
    }
    b.lineJoin = 'round';                                               // every railway line
    for (const { path } of geo.railPaths()) {
      const pts = path.pts;
      b.strokeStyle = '#1c1c1c'; b.lineWidth = 4; b.beginPath();
      pts.forEach((pt, i) => { const X = w2x(pt.x, pt.z), Y = w2y(pt.x, pt.z); i ? b.lineTo(X, Y) : b.moveTo(X, Y); }); b.stroke();
      b.strokeStyle = '#cbb784'; b.lineWidth = 1.4; b.stroke();
    }
    const stations = (geo.realWorld && geo.data) ? geo.data.stations : geo.railway();
    for (const st of stations) {                                        // stations
      const X = w2x(st.x, st.z), Y = w2y(st.x, st.z);
      b.fillStyle = '#1c1c1c'; b.fillRect(X - 3, Y - 3, 6, 6);
      b.fillStyle = '#e8d8a0'; b.fillRect(X - 2, Y - 2, 4, 4);
      b.fillStyle = '#d8c89a'; b.font = '10px sans-serif'; b.textAlign = 'left'; b.fillText(st.name, X + 5, Y + 3);
    }
    for (const v of geo.villages) {                                     // villages
      const X = w2x(v.x, v.z), Y = w2y(v.x, v.z);
      b.fillStyle = '#caa84a'; b.strokeStyle = '#000'; b.lineWidth = 1.5;
      b.beginPath(); b.arc(X, Y, 5, 0, 7); b.fill(); b.stroke();
      b.fillStyle = '#fff'; b.font = 'bold 12px sans-serif'; b.textAlign = 'left'; b.fillText(v.name, X + 7, Y + 4);
    }
    for (const q of parishQuarries(world.deeds)) {                        // parish quarries (free deep stone)
      const X = w2x(q.cx, q.cz), Y = w2y(q.cx, q.cz);
      b.strokeStyle = 'rgba(255,224,128,0.9)'; b.lineWidth = 2;
      b.beginPath(); b.arc(X, Y, Math.max(4, q.radius * sc * 0.35), 0, 7); b.stroke();
      b.fillStyle = '#caa84a'; b.beginPath(); b.arc(X, Y, 4, 0, 7); b.fill();
      b.fillStyle = '#ffe8a0'; b.font = '10px sans-serif'; b.textAlign = 'left';
      b.fillText('⛏ ' + q.name, X + 6, Y - 5);
    }
    for (const p of world.gen.listWildQuarries()) {                       // old moor pits (faint)
      const X = w2x(p.cx, p.cz), Y = w2y(p.cx, p.cz);
      b.fillStyle = 'rgba(255,176,64,0.55)'; b.beginPath(); b.arc(X, Y, 2.5, 0, 7); b.fill();
    }
    b.fillStyle = '#a59c8c'; b.font = 'italic 11px sans-serif';         // landmarks
    const lms = (geo.realWorld && geo.data && geo.data.landmarks)
      ? geo.data.landmarks.map(l => [l.name, l.x, l.z])
      : [['Roseberry Topping', -700, -880], ['Hole of Horcum', 540, 680], ['Wainstones', -380, -620], ['Rosedale Kilns', -260, 380], ['Whitby Abbey', geo.abbeySite().x, geo.abbeySite().z], ["Merlin's Keep", CASTLE.x, CASTLE.z]];
    for (const [label, x, z] of lms) {
      b.fillText('▲ ' + label, w2x(x, z) + 4, w2y(x, z));
    }
    b.fillStyle = '#d8b95a'; b.font = 'bold 16px sans-serif'; b.textAlign = 'center'; b.fillText('N ↑', W - 34, 26);
    this.mapBaseKey = world.gen.seed;
  }

  drawBigMapDots(player, net) {
    const ctx = this.bigMap.getContext('2d');
    ctx.drawImage(this.mapBase, 0, 0);
    if (!this._mapXf) return;
    this._drawMapDots(ctx, player, net);
  }

  // Live overlay (remote players, trains, self arrow, mining pulses) drawn onto
  // `ctx` using the current `_mapXf`. Shared by the Tab peek map and the warden
  // travel map so the two never drift. `dotScale` upsizes markers for the big map.
  _drawMapDots(ctx, player, net, dotScale = 1) {
    const xf = this._mapXf; if (!xf) return;
    const w2x = (x, z) => xf.offH + (z - xf.minZ) * xf.s, w2y = (x, z) => xf.offV + (xf.maxX - x) * xf.s;
    net = net || (this.game && this.game.net);
    if (net && net.remotes) {                                           // other folk, named
      ctx.font = `${Math.round(11 * dotScale)}px sans-serif`; ctx.textAlign = 'left';
      for (const r of net.remotes.values()) {
        const p = r.mob ? r.mob.pos : r.target; if (!p) continue;
        const X = w2x(p.x, p.z), Y = w2y(p.x, p.z);
        ctx.fillStyle = '#5ad0ff'; ctx.strokeStyle = '#013'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(X, Y, 4 * dotScale, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#031018'; ctx.lineWidth = 3; ctx.strokeText(r.name || 'rambler', X + 6, Y + 3);
        ctx.fillStyle = '#cdefff'; ctx.fillText(r.name || 'rambler', X + 6, Y + 3);
      }
    }
    const game = this.game;                                             // every train, live
    if (game && game.world) {
      const geo = game.world.gen.geo;
      const lines = geo.railPaths ? geo.railPaths() : [];
      const mainName = (lines.find(l => l.path === geo.railPath()) || {}).name;
      const single = lines.length <= 1;
      const trains = [];
      if (game.trainState) trains.push({ x: game.trainState.x, z: game.trainState.z, name: single ? 'T’ Train' : (mainName || 'Train') });
      for (const bt of (game.branchTrains || [])) if (bt.state) trains.push({ x: bt.state.x, z: bt.state.z, name: bt.name });
      ctx.textAlign = 'left';
      for (const t of trains) {
        const TX = w2x(t.x, t.z), TY = w2y(t.x, t.z);
        ctx.save(); ctx.translate(TX, TY); ctx.scale(dotScale, dotScale);
        ctx.fillStyle = 'rgba(245,245,245,0.85)'; ctx.beginPath(); ctx.arc(-5, -6, 3, 0, 7); ctx.fill();  // steam
        ctx.fillStyle = '#241310'; ctx.fillRect(-7, -4, 14, 8);                                           // loco body
        ctx.fillStyle = '#d34b38'; ctx.fillRect(2, -4, 5, 8);                                             // red boiler front
        ctx.strokeStyle = '#f4dca0'; ctx.lineWidth = 1.4; ctx.strokeRect(-7, -4, 14, 8);                  // gold outline
        ctx.restore();
        ctx.font = `bold ${Math.round(11 * dotScale)}px sans-serif`;
        ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeText(t.name, TX + 10, TY + 4);
        ctx.fillStyle = '#ffd98a'; ctx.fillText(t.name, TX + 10, TY + 4);
      }
    }
    // Prominent pulsing Base Flag marker on the full world map (Tab + Warden map)
    if (player && player.home && Number.isFinite(player.home.x)) {
      const BX = w2x(player.home.x, player.home.z), BY = w2y(player.home.x, player.home.z);
      const pulse = (8 + Math.sin(performance.now() / 320) * 2.5) * dotScale;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 222, 110, 0.85)'; ctx.lineWidth = 2 * dotScale;
      ctx.beginPath(); ctx.arc(BX, BY, pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffe596'; ctx.fillRect(BX - 1.2 * dotScale, BY - 14 * dotScale, 2.4 * dotScale, 15 * dotScale);
      ctx.fillStyle = '#e0312b'; ctx.strokeStyle = '#180806'; ctx.lineWidth = 1.4 * dotScale;
      ctx.beginPath();
      ctx.moveTo(BX + 1.2 * dotScale, BY - 14 * dotScale);
      ctx.lineTo(BX + 13 * dotScale, BY - 10 * dotScale);
      ctx.lineTo(BX + 1.2 * dotScale, BY - 6 * dotScale);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.font = `bold ${Math.round(12 * dotScale)}px sans-serif`; ctx.textAlign = 'left';
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3.2; ctx.strokeText('YOUR BASE', BX + 15 * dotScale, BY - 5 * dotScale);
      ctx.fillStyle = '#ffdf78'; ctx.fillText('YOUR BASE', BX + 15 * dotScale, BY - 5 * dotScale);
      ctx.restore();
    }
    const X = w2x(player.pos.x, player.pos.z), Y = w2y(player.pos.x, player.pos.z);  // thee
    ctx.save(); ctx.translate(X, Y); ctx.rotate(-player.yaw - Math.PI / 2); ctx.scale(dotScale, dotScale);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    const now = performance.now();
    if (this.miningHighlightUntil > now) {
      for (const h of this.miningHighlights) {
        if (h.until <= now) continue;
        const X = w2x(h.cx, h.cz), Y = w2y(h.cx, h.cz);
        const pulse = 7 + Math.sin(now / 260) * 3;
        ctx.strokeStyle = h.kind === 'quarry' ? '#ffe080' : '#ffb040';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(X, Y, pulse, 0, 7); ctx.stroke();
        ctx.fillStyle = h.kind === 'quarry' ? '#caa84a' : '#ffb040';
        ctx.beginPath(); ctx.arc(X, Y, 5, 0, 7); ctx.fill();
      }
    }
  }

  // ---------------- [warden] big interactive travel map ----------------
  openWardenMap() {
    const g = this.game; if (!g || !g.world) return;
    if (this._wardenOpen) return;   // already open — never stack a second rAF loop
    this.buildBigMap(g.player, g.world);   // fresh transform every open — never stale (the root of the click-lands-wrong bug)
    this.wardenScreen.classList.remove('hidden');
    this._wardenOpen = true;
    this._wardenMarker = null; this._wardenHoverFeat = null;
    document.addEventListener('keydown', this._wardenKey, true);
    const loop = () => { if (!this._wardenOpen) return; this._wardenDraw(); this._wardenRaf = requestAnimationFrame(loop); };
    loop();
  }

  closeWardenMap() {
    if (!this._wardenOpen) return;
    this._wardenOpen = false;
    if (this._wardenRaf) cancelAnimationFrame(this._wardenRaf);
    document.removeEventListener('keydown', this._wardenKey, true);
    this.wardenScreen.classList.add('hidden');
  }

  // cursor client px -> {canvas px sx/sy, world x/z} through the SAME transform the
  // map was drawn with (rebuilt on open), so a click always lands where it points —
  // DPR/zoom-safe because rect and canvas.width scale together.
  _wardenScreenToWorld(e) {
    const cv = this.wardenCanvas, rect = cv.getBoundingClientRect();
    const sx = (e.clientX - rect.left) * (cv.width / rect.width);
    const sy = (e.clientY - rect.top) * (cv.height / rect.height);
    const { x, z } = bigMapScreenToWorld(this._mapXf, sx, sy);
    return { sx, sy, x, z };
  }

  _wardenNearestFeature(sx, sy) {
    const g = this.game; if (!g || !g.world) return null;
    const geo = g.world.gen.geo, xf = this._mapXf;
    const w2x = (x, z) => xf.offH + (z - xf.minZ) * xf.s, w2y = (x, z) => xf.offV + (xf.maxX - x) * xf.s;
    let best = null, bestD = 24 * 24;  // snap radius, canvas px
    const consider = (name, x, z, kind) => { const dx = w2x(x, z) - sx, dy = w2y(x, z) - sy, d = dx * dx + dy * dy; if (d < bestD) { bestD = d; best = { name, x, z, kind }; } };
    for (const v of geo.villages) consider(v.name, v.x, v.z, 'town');
    const stations = (geo.realWorld && geo.data) ? geo.data.stations : geo.railway();
    for (const s of stations) consider(s.name, s.x, s.z, 'station');
    return best;
  }

  _wardenHover(e) {
    const { sx, sy, x, z } = this._wardenScreenToWorld(e);
    this._wardenCursor = { sx, sy, x, z };
    const feat = this._wardenNearestFeature(sx, sy);
    this._wardenHoverFeat = feat;
    const g = this.game;
    const dist = g && g.player ? Math.round(Math.hypot(x - g.player.pos.x, z - g.player.pos.z)) : 0;
    this.wardenReadout.textContent = feat
      ? `${feat.name} — ${feat.kind === 'station' ? 'station' : 'town'} · N ${feat.x}, E ${feat.z}`
      : `N ${x}, E ${z} · ${dist} blocks off · click to travel`;
  }

  _wardenClick(e) {
    const { sx, sy, x, z } = this._wardenScreenToWorld(e);
    const feat = this._wardenNearestFeature(sx, sy);   // click near a town? land ON it
    const tx = feat ? Math.round(feat.x) : x, tz = feat ? Math.round(feat.z) : z;
    this._wardenMarker = { x: tx, z: tz, at: performance.now() };
    // keepPaused=true: don't resume/re-lock the pointer — that would freeze the
    // cursor coords and make the NEXT click land wrong (review 2026-07-04). The
    // map stays open so the warden can hop about; closeWardenMap resumes.
    if (this.game && this.game.adminTeleport) this.game.adminTeleport(tx, tz, feat ? feat.name : `${tx}, ${tz}`, true);
  }

  _wardenDraw() {
    const g = this.game; if (!g || !g.world) return;
    const ctx = this.wardenCanvas.getContext('2d');
    ctx.drawImage(this.mapBase, 0, 0);
    const xf = this._mapXf; if (!xf) return;
    const w2x = (x, z) => xf.offH + (z - xf.minZ) * xf.s, w2y = (x, z) => xf.offV + (xf.maxX - x) * xf.s;
    this._drawMapDots(ctx, g.player, g.net, 1.35);
    // hovered feature: a bright ring so it's clear what a click will snap to
    if (this._wardenHoverFeat) {
      const f = this._wardenHoverFeat, HX = w2x(f.x, f.z), HY = w2y(f.x, f.z);
      ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(HX, HY, 11, 0, 7); ctx.stroke();
    }
    // cursor crosshair + a floating name tooltip pinned to the cursor when over a town
    if (this._wardenCursor) {
      const { sx, sy } = this._wardenCursor;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx - 9, sy); ctx.lineTo(sx + 9, sy); ctx.moveTo(sx, sy - 9); ctx.lineTo(sx, sy + 9); ctx.stroke();
      if (this._wardenHoverFeat) {
        const label = this._wardenHoverFeat.name;
        ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'left';
        const tw = ctx.measureText(label).width;
        const bx = Math.min(this.wardenCanvas.width - tw - 14, sx + 14), by = Math.max(20, sy - 16);
        ctx.fillStyle = 'rgba(10,14,20,0.92)'; ctx.fillRect(bx - 6, by - 15, tw + 12, 22);
        ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 1; ctx.strokeRect(bx - 6, by - 15, tw + 12, 22);
        ctx.fillStyle = '#ffe8a0'; ctx.fillText(label, bx, by);
      }
    }
    // drop-in pulse
    if (this._wardenMarker) {
      const age = performance.now() - this._wardenMarker.at;
      if (age < 1300) {
        const MX = w2x(this._wardenMarker.x, this._wardenMarker.z), MY = w2y(this._wardenMarker.x, this._wardenMarker.z);
        ctx.strokeStyle = `rgba(120,235,150,${1 - age / 1300})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(MX, MY, 6 + age / 55, 0, 7); ctx.stroke();
      } else this._wardenMarker = null;
    }
  }

  showBigMap(player, world) {
    if (!world) return;
    const ctx = this.bigMap.getContext('2d');
    if (this.game.sky && this.game.sky.moorFog > 0.6) {                 // t' fog swallows t' map an' all
      ctx.fillStyle = '#b9bec4'; ctx.fillRect(0, 0, this.bigMap.width, this.bigMap.height);
      ctx.fillStyle = '#62676e'; ctx.textAlign = 'center'; ctx.font = 'bold 22px sans-serif';
      ctx.fillText('T’ FOG’S DOWN — no map till it lifts', this.bigMap.width / 2, this.bigMap.height / 2);
      this.mapOverlay.classList.remove('hidden');
      return;
    }
    if (this.mapBaseKey !== world.gen.seed) this.buildBigMap(player, world);
    this.drawBigMapDots(player, this.game.net);
    const titleEl = document.getElementById('big-map-title');
    if (titleEl) {
      const hint = performance.now() < this.miningHighlightUntil
        ? ' <span class="dim">· gold = free quarry · amber pulse = nearest pit</span>'
        : ' <span class="dim">· ⛏ parish quarries · amber dots = old moor pits</span>';
      titleEl.innerHTML = 'T&rsquo; Moors &mdash; <span class="dim">hold Tab to peek</span>' + hint;
    }
    this.mapOverlay.classList.remove('hidden');
  }

  hideBigMap() { this.mapOverlay.classList.add('hidden'); }

  // ride-camera switcher
  showRideViewMenu(active) { if (this.rideViewMenu) { this.rideViewMenu.style.display = 'flex'; this.setRideViewMenu(active); } }
  setRideViewMenu(active) {
    if (!this._rideChips) return;
    for (const k in this._rideChips) {
      const on = k === active, c = this._rideChips[k];
      c.style.background = on ? 'rgba(211,75,56,0.92)' : 'rgba(22,17,12,0.7)';
      c.style.color = on ? '#fff' : '#cdbf9a';
      c.style.borderColor = on ? 'rgba(255,220,160,0.6)' : 'rgba(0,0,0,0.5)';
    }
  }
  hideRideViewMenu() { if (this.rideViewMenu) this.rideViewMenu.style.display = 'none'; }

  // warden world chooser — resolves wi' a relay room name
  pickWorld(currentRoom) {
    return new Promise(resolve => {
      const ov = this.el('div', '', document.body); ov.id = 'world-pick';
      const box = this.el('div', '', ov); box.id = 'world-pick-box';
      this.el('div', 'inv-title', box, 'Which world, Warden?');
      const worlds = [['moor', 'T’ Moor (original)'], ['bairns', 'Bairns’ World'], ['dale', 'Dale'], ['crag', 'Crag'], ['tarn', 'Tarn']];
      for (const [room, label] of worlds) {
        const btn = this.el('button', 'mc', box, label + (room === currentRoom ? ' · (thine)' : ''));
        btn.onclick = () => { ov.remove(); resolve(room); };
      }
      const cancel = this.el('div', 'muted-note', box, '<u>cancel</u>'); cancel.style.cursor = 'pointer';
      cancel.onclick = () => { ov.remove(); resolve(currentRoom); };
    });
  }

  // ============ inventory & crafting (era-aware, categorized, clear tool discovery) ============
  openInventory(player, nearBench) {
    this.invPanel.innerHTML = '';
    const g = this.game;
    const vk = g && g.era === ERA_VIKING;
    const benchLbl = vk ? 'Timber Workbench' : 'Joiner’s Bench';

    const close = this.el('button', 'mc inv-close', this.invPanel, 'Done');
    close.addEventListener('click', () => this.game.closeScreens());
    const flex = this.el('div', 'inv-flex', this.invPanel);

    const left = this.el('div', '', flex);
    if (player.creative) {
      this.el('div', 'inv-title', left, vk ? 'Creative Vault' : 'Creative Cupboard');
      const cTab = this._creativeTab || 'all';
      const cCats = [
        ['all', 'All'],
        ['tools', 'Tools & Gear'],
        ['natural', 'Natural'],
        ['build', 'Building'],
        ['props', 'Light & Props'],
      ];
      const cTabsEl = this.el('div', 'craft-tabs', left);
      for (const [k, lbl] of cCats) {
        const b = this.el('button', 'craft-tab' + (cTab === k ? ' active' : ''), cTabsEl, lbl);
        b.addEventListener('click', () => { this._creativeTab = k; this.openInventory(player, nearBench); });
      }
      const inCreativeCat = (id) => {
        if (cTab === 'all') return true;
        if (cTab === 'tools') return !!(TOOLS[id] || id === I.FISHING_ROD || id === I.STORM_LANTERN || id === I.WOOL_COAT || id === I.STICK || id === I.COAL_LUMP || id === I.IRON_INGOT);
        if (cTab === 'natural') return [B.GRASS, B.DIRT, B.PEAT, B.STONE, B.GRAVEL, B.SAND, B.LOG, B.LEAVES, B.MONKEY_LEAVES, B.ORCHARD_LEAVES, B.HEATHER, B.BRACKEN, B.FERN, B.GORSE, B.WATER].includes(id);
        if (cTab === 'props') return [B.BENCH, B.RANGE, B.STRONGBOX, B.TORCH, B.LANTERN, B.SAFETY_LAMP, B.SIGNPOST, B.BOARD, B.HOME_FLAG, B.FENCE, B.GATE, B.WINDOW].includes(id);
        return !TOOLS[id] && id < 64 && ![B.GRASS, B.DIRT, B.PEAT, B.GRAVEL, B.SAND, B.LEAVES, B.MONKEY_LEAVES, B.ORCHARD_LEAVES, B.HEATHER, B.BRACKEN, B.FERN, B.GORSE, B.WATER, B.BENCH, B.RANGE, B.STRONGBOX, B.TORCH, B.LANTERN, B.SAFETY_LAMP, B.SIGNPOST, B.BOARD, B.HOME_FLAG, B.FENCE, B.GATE, B.WINDOW].includes(id);
      };
      const cg = this.el('div', 'inv-grid creative-grid', left);
      for (const id of CREATIVE_ITEMS) {
        if (!inCreativeCat(id)) continue;
        const s = this.el('div', 'slot', cg);
        this.renderSlot(s, { id, n: 1, dur: TOOLS[id] ? TOOLS[id].dur : undefined });
        s.querySelector('.count')?.remove();
        this.bindTooltip(s, itemName(id));
        s.addEventListener('mousedown', e => {
          e.preventDefault();
          const n = e.button === 2 ? 1 : maxStack(id);
          this.drag = { id, n, dur: TOOLS[id] ? TOOLS[id].dur : undefined };
          this.refreshDrag();
        });
        s.addEventListener('contextmenu', e => e.preventDefault());
      }
    }

    this.el('div', 'inv-title', left, vk ? 'Your Pack &amp; Hotbar' : 'Pack &amp; Hotbar');
    const grid = this.el('div', 'inv-grid', left);
    // rows 9..35 then hotbar 0..8
    const order = [];
    for (let i = 9; i < 36; i++) order.push(i);
    for (let i = 0; i < 9; i++) order.push(i);
    for (const idx of order) {
      const s = this.el('div', 'slot' + (idx < 9 ? ' sel' : ''), grid);
      if (idx < 9) s.style.borderColor = '#8a8062';
      this.renderSlot(s, player.slots[idx]);
      if (player.slots[idx]) this.bindTooltip(s, itemName(player.slots[idx].id));
      s.addEventListener('mousedown', e => {
        e.preventDefault();
        this.slotClick(player, idx, e.button);
      });
      s.addEventListener('contextmenu', e => e.preventDefault());
    }

    // Bin: drag any stack here to drop it in the world (or press Q while holding an item)
    const bin = this.el('div', 'inv-bin', left);
    bin.title = 'Drag a stack here to drop it (or press Q while holding it)';
    bin.innerHTML = '🗑 Drop / Discard';
    bin.addEventListener('mousedown', e => {
      e.preventDefault();
      if (this.drag) {
        this.game.dropAtPlayer(this.drag.id, this.drag.n);
        this.drag = null;
        this.refreshDrag();
        this.invDirty = true;
        this.openInventory(player, this.game.nearBench());
      }
    });
    bin.addEventListener('contextmenu', e => e.preventDefault());

    if (!player.creative) {
      const right = this.el('div', '', flex);
      this.el('div', 'inv-title', right, nearBench ? `Crafting · At ${benchLbl}` : (vk ? 'Hearth-Craft &amp; Tools' : 'Crafting &amp; Tools'));

      // Clear one-glance tool progression hint when player doesn't have iron tools yet
      const hasHighTool = player.slots.some(s => s && (s.id === I.I_PICK || s.id === I.I_AXE || s.id === I.I_SWORD));
      if (!hasHighTool) {
        this.el('div', 'tool-guide-bar', right,
          `<b>How to craft tools:</b> Fell tree &rarr; craft <b>Planks</b>, <b>Sticks</b> &amp; <b>${benchLbl}</b> &rarr; place it (<kbd>Right-Click</kbd>) and stand beside it to unlock <b>Pickaxes, Axes &amp; Swords</b>.`);
      }

      const catOf = (out) => {
        if (TOOLS[out] || out === I.FISHING_ROD || out === B.BENCH || out === I.STICK || out === B.PLANKS) return 'tools';
        if ([B.TORCH, B.LANTERN, B.RANGE, B.STRONGBOX, B.HOME_FLAG, B.SIGNPOST, I.STORM_LANTERN, I.WOOL_COAT].includes(out)) return 'camp';
        return 'build';
      };

      const evaluated = RECIPES.map(r => {
        const taughtOk = canCraft(r.out, g.player.taught, g.freeWorld());
        const haveAll = r.needs.every(([id, n]) => player.countItem(id) >= n);
        const benchOk = !r.bench || nearBench;
        const ready = haveAll && benchOk && taughtOk;
        return { r, taughtOk, haveAll, benchOk, ready, cat: catOf(r.out) };
      });
      const readyCount = evaluated.filter(e => e.ready).length;

      const activeTab = this._craftTab || 'all';
      const tabs = [
        ['all', `All (${RECIPES.length})`],
        ['tools', 'Tools &amp; Weapons'],
        ['camp', 'Camp &amp; Light'],
        ['build', 'Building'],
        ['ready', `Ready (${readyCount})`],
      ];
      const tabsEl = this.el('div', 'craft-tabs', right);
      for (const [k, lbl] of tabs) {
        const b = this.el('button', 'craft-tab' + (activeTab === k ? ' active' : ''), tabsEl, lbl);
        b.addEventListener('click', () => { this._craftTab = k; this.openInventory(player, nearBench); });
      }

      const filtered = evaluated
        .filter(e => activeTab === 'all' ? true : activeTab === 'ready' ? e.ready : e.cat === activeTab)
        .sort((a, b) => (b.ready - a.ready) || (b.haveAll - a.haveAll));

      const list = this.el('div', 'recipes', right);
      if (!filtered.length) {
        this.el('div', 'muted-note', list, 'No craftable items in this filter yet — gather timber or stone, or switch to All / Tools.');
      }
      for (const { r, taughtOk, benchOk, ready } of filtered) {
        const row = this.el('div', 'recipe' + (ready ? '' : ' unavail'), list);
        const img = document.createElement('img');
        img.src = getIconURL(r.out); img.draggable = false;
        row.appendChild(img);
        const body = this.el('div', 'recipe-body', row);
        const top = this.el('div', 'recipe-top', body);
        const outName = (vk && r.out === B.BENCH) ? 'Timber Workbench'
          : (vk && r.out === B.RANGE) ? 'Hearth Firepit'
          : (vk && r.out === B.STRONGBOX) ? 'Oak Chest'
          : itemName(r.out);
        this.el('div', 'r-name', top, `${outName}${r.n > 1 ? ' &times;' + r.n : ''}`);
        if (ready) {
          this.el('span', 'r-badge ready', top, 'Craft');
        } else if (!taughtOk) {
          this.el('span', 'r-badge skill', top, `Ask ${teacherFor(skillFor(r.out))}`);
        } else if (!benchOk) {
          this.el('span', 'r-badge bench', top, `Near ${benchLbl}`);
        }
        // ALWAYS display exact ingredients with live have/need colour coding!
        const ingHtml = r.needs.map(([id, n]) => {
          const have = player.countItem(id);
          const ok = have >= n;
          return `<span class="r-ing ${ok ? 'have' : 'miss'}">${ok ? '✓' : ''} ${have}/${n} ${itemName(id)}</span>`;
        }).join('');
        this.el('div', 'r-needs', body, ingHtml);
        if (ready) {
          row.addEventListener('mousedown', () => {
            if (!canCraft(r.out, g.player.taught, g.freeWorld())) return; // defence in depth: same gate as display
            for (const [id, n] of r.needs) player.removeItem(id, n);
            const left2 = player.addItem(r.out, r.n);
            if (left2 > 0) this.game.dropAtPlayer(r.out, left2);
            this.game.audio.craft();
            this.game.milestones.onCraft(r.out);
            if (r.out === B.STRONGBOX && !player.strongboxHinted) {
              player.strongboxHinted = true;
              this.toast(vk
                ? 'Stash goods and hacksilver in your oak chest — what is boxed stays safe if you fall.'
                : 'Stash thi goods an&rsquo; brass at home &mdash; what&rsquo;s boxed doesn&rsquo;t fall wi&rsquo; thee.', 8000, 'tip');
            }
            if (r.out === I.STORM_LANTERN && !player.stormLanternHinted) {
              player.stormLanternHinted = true;
              this.toast('A storm lantern! <b>Hold it at night</b> — dark creatures keep clear of live flame, and wind or rain cannot douse it.', 9000, 'tip');
            }
            this.invDirty = true;
            this._trackerNextAt = 0;
            this.openInventory(player, nearBench);
          });
        }
      }
    }
    this.show('invScreen');
  }

  slotClick(player, idx, button) {
    const cur = player.slots[idx];
    if (this.drag) {
      if (button === 2) { // place one
        if (!cur) {
          player.slots[idx] = { id: this.drag.id, n: 1, dur: this.drag.dur };
          this.drag.n--;
        } else if (cur.id === this.drag.id && cur.n < maxStack(cur.id)) {
          cur.n++; this.drag.n--;
        }
        if (this.drag.n <= 0) this.drag = null;
      } else {
        if (!cur) {
          player.slots[idx] = this.drag; this.drag = null;
        } else if (cur.id === this.drag.id && !TOOLS[cur.id]) {
          const take = Math.min(this.drag.n, maxStack(cur.id) - cur.n);
          cur.n += take; this.drag.n -= take;
          if (this.drag.n <= 0) this.drag = null;
        } else {
          player.slots[idx] = this.drag; this.drag = cur;
        }
      }
    } else if (cur) {
      if (button === 2) { // split half
        const half = Math.ceil(cur.n / 2);
        this.drag = { id: cur.id, n: half, dur: cur.dur };
        cur.n -= half;
        if (cur.n <= 0) player.slots[idx] = null;
      } else {
        this.drag = cur;
        player.slots[idx] = null;
      }
    }
    this.refreshDrag();
    this.invDirty = true;
    this.openInventory(player, this.game.nearBench());
  }

  refreshDrag() {
    if (this.drag) {
      this.dragEl.classList.remove('hidden');
      this.dragEl.innerHTML = `<img src="${getIconURL(this.drag.id)}">` +
        (this.drag.n > 1 ? `<span class="count">${this.drag.n}</span>` : '');
    } else {
      this.dragEl.classList.add('hidden');
      this.dragEl.innerHTML = '';
    }
  }

  closeInventory(player) {
    // owt left on t' cursor goes back in
    if (this.drag) {
      const left = player.addItem(this.drag.id, this.drag.n, this.drag.dur);
      if (left > 0 && !player.creative) this.game.dropAtPlayer(this.drag.id, left);
      this.drag = null;
      this.refreshDrag();
    }
    this.tooltip.classList.add('hidden');
    this.invDirty = true;
  }

  // ============ oak strongbox ============
  // Chest panel: 27 box slots (9x3) + a brass well + thi pockets underneath. Item moves
  // reuse the pockets' click-based cursor idiom (containerClick — the same pure logic,
  // testable headless), so mouse an' touch behave exactly like the inventory screen.
  openStrongbox(player, box) {
    this.invPanel.innerHTML = '';
    const close = this.el('button', 'mc inv-close', this.invPanel, 'Done');
    close.addEventListener('click', () => this.game.closeScreens());

    this.el('div', 'inv-title', this.invPanel, 'Oak Strongbox');
    this.el('div', 'box-note', this.invPanel,
      'What&rsquo;s boxed doesn&rsquo;t fall wi&rsquo; thee &mdash; stash goods an&rsquo; brass here afore a risky venture.');
    const boxGrid = this.el('div', 'inv-grid', this.invPanel);
    for (let i = 0; i < box.slots.length; i++) {
      const s = this.el('div', 'slot', boxGrid);
      this.renderSlot(s, box.slots[i]);
      if (box.slots[i]) this.bindTooltip(s, itemName(box.slots[i].id));
      s.addEventListener('mousedown', e => { e.preventDefault(); this.boxSlotClick(player, box, box.slots, i, e.button); });
      s.addEventListener('contextmenu', e => e.preventDefault());
    }

    // brass well: bank thi pence in t' box — banked brass doesn't halve when tha falls
    const fmt = n => (this.game.economy ? this.game.economy.format(n) : n + 'd');
    const well = this.el('div', 'brass-well', this.invPanel);
    this.el('div', 'brass-line', well,
      `In t&rsquo; box: <b>${fmt(box.brass)}</b> &middot; In thi purse: <b>${fmt(player.brass)}</b>`);
    const row = this.el('div', 'brass-btns', well);
    const btn = (label, on, can) => {
      const b = this.el('button', 'mc' + (can ? '' : ' unavail'), row, label);
      if (can) b.addEventListener('mousedown', e => { e.preventDefault(); on(); });
      b.addEventListener('contextmenu', e => e.preventDefault());
    };
    const move = (src, dst, n) => {
      if (transferBrass(src, dst, n) > 0) {
        if (this.game.audio && this.game.audio.craft) this.game.audio.craft();
        this.invDirty = true;
        this.openStrongbox(player, box);
      }
    };
    btn('Put in 10', () => move(player, box, 10), player.brass >= 1);
    btn('Put in 100', () => move(player, box, 100), player.brass >= 1);
    btn('Tek out 10', () => move(box, player, 10), box.brass >= 1);
    btn('Tek out 100', () => move(box, player, 100), box.brass >= 1);

    this.el('div', 'inv-title', this.invPanel, 'Thi Pockets');
    const grid = this.el('div', 'inv-grid', this.invPanel);
    const order = [];
    for (let i = 9; i < 36; i++) order.push(i);
    for (let i = 0; i < 9; i++) order.push(i);
    for (const idx of order) {
      const s = this.el('div', 'slot' + (idx < 9 ? ' sel' : ''), grid);
      if (idx < 9) s.style.borderColor = '#8a8062';
      this.renderSlot(s, player.slots[idx]);
      if (player.slots[idx]) this.bindTooltip(s, itemName(player.slots[idx].id));
      s.addEventListener('mousedown', e => { e.preventDefault(); this.boxSlotClick(player, box, player.slots, idx, e.button); });
      s.addEventListener('contextmenu', e => e.preventDefault());
    }
    this.show('invScreen');
  }

  boxSlotClick(player, box, slots, idx, button) {
    this.drag = containerClick(slots, idx, this.drag, button, maxStack);
    this.refreshDrag();
    this.invDirty = true;
    this.openStrongbox(player, box);
  }

  bindTooltip(el, text) {
    el.addEventListener('mouseenter', () => {
      this.tooltip.textContent = text;
      this.tooltip.classList.remove('hidden');
    });
    el.addEventListener('mouseleave', () => this.tooltip.classList.add('hidden'));
  }

  // ============ range / smelting ============
  openRange(player) {
    this.rangePanel.innerHTML = '';
    this.el('div', 'inv-title', this.rangePanel, 'T&rsquo; Range');
    this.el('div', 'r-needs', this.rangePanel,
      `Fuel in t&rsquo; firebox: <b style="color:#d8b95a">${player.fuelBank}</b> &mdash; chuck in coal (4 goes) or peat (1 go)`);
    const list = this.el('div', 'recipes', this.rangePanel);
    list.style.width = '380px';

    // fuel buttons
    for (const [fuelId, val] of Object.entries(FUELS)) {
      const id = +fuelId;
      const have = player.countItem(id);
      const row = this.el('div', 'recipe' + (have > 0 ? '' : ' unavail'), list);
      row.innerHTML = `<img src="${getIconURL(id)}"><div class="r-name">Stoke wi&rsquo; ${itemName(id)} (+${val})</div><div class="r-needs">tha&rsquo;s got ${have}</div>`;
      if (have > 0) {
        row.addEventListener('mousedown', () => {
          player.removeItem(id, 1);
          player.fuelBank += val;
          this.game.audio.smelt();
          this.invDirty = true;
          this.openRange(player);
        });
      }
    }

    for (const sm of SMELTS) {
      const have = player.countItem(sm.in);
      const can = have > 0 && player.fuelBank >= 1;
      const row = this.el('div', 'recipe' + (can ? '' : ' unavail'), list);
      row.innerHTML = `<img src="${getIconURL(sm.out)}"><div class="r-name">${sm.label}</div>` +
        `<div class="r-needs">1&times; ${itemName(sm.in)} + 1 fuel (tha&rsquo;s got ${have})</div>`;
      if (can) {
        row.addEventListener('mousedown', () => {
          player.removeItem(sm.in, 1);
          player.fuelBank -= 1;
          const left = player.addItem(sm.out, 1);
          if (left > 0) this.game.dropAtPlayer(sm.out, left);
          this.game.audio.smelt();
          this.game.milestones.onSmelt(sm.out);
          this.invDirty = true;
          this.openRange(player);
        });
      }
    }
    this.btnRangeClose = this.el('button', 'mc', this.rangePanel, 'Done');
    this.btnRangeClose.addEventListener('click', () => this.game.closeScreens());   // click (not mousedown) so it fires on touch
    this.show('rangeScreen');
  }

  syncPauseBase(home, era = '1900') {
    const hasHome = !!(home && Number.isFinite(home.x));
    this.btnProjects?.classList.toggle('hidden',!hasHome);
    if (this.homeNote) this.homeNote.innerHTML = homeMessage(this.game);
    if (this.btnSetBase) {
      this.btnSetBase.innerHTML = hasHome
        ? '&#x1F6A9; Move Base Flag Here (B)'
        : '&#x1F6A9; Set Base Flag Here (B)';
    }
    if (this.btnGoBase) {
      this.btnGoBase.classList.toggle('hidden', !hasHome);
      if (hasHome) {
        const p = this.game && this.game.player;
        const dist = p && p.pos ? ` (${bearingLabel(p.pos.x, p.pos.z, home.x, home.z)})` : '';
        this.btnGoBase.innerHTML = `&#x1F3E0; Return to Flagged Base${dist}`;
      }
    }
  }

  showDeath(cause, lossNote = '', home = null, era = '1900') {
    if (this.deathTitle) this.deathTitle.innerHTML = era === ERA_VIKING ? 'You Have Fallen!' : 'Tha&rsquo;s Deead!';
    this.deathCause.textContent = cause;
    if (lossNote) {
      this.deathLossNote.textContent = lossNote;
      this.deathLossNote.classList.remove('hidden');
    } else {
      this.deathLossNote.classList.add('hidden');
    }
    const hasHome = !!(home && Number.isFinite(home.x));
    if (this.btnRespawn) {
      this.btnRespawn.innerHTML = hasHome
        ? '&#x1F6A9; Wake at Your Base (Respawn)'
        : 'Wake on the Moor (Respawn)';
    }
    if (this.deathBaseTip) {
      this.deathBaseTip.innerHTML = hasHome
        ? `Your <b>Base Flag</b> is planted at (${Math.floor(home.x)}, ${Math.floor(home.z)}) &mdash; you will respawn safely right beside your banner.`
        : 'No Base Flag set yet! Press <b>B</b> on open ground (or place your <b>Base Flag</b>) to claim your base and set your respawn point.';
    }
    this.show('deathScreen');
  }
}
