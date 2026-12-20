// Per-player Highlighter data store & localStorage persistence for Free Play.
// Highlights are private to the player who painted them (not broadcast as world blocks)
// and let villagers find labeled buildings/areas by routine, chat command, or AI mind.
import { isStandable } from './npc-pathfind.js';

export const HIGHLIGHT_COLOURS = Object.freeze([
  { id: 'gold', name: 'Gold', hex: 0xffc84a, css: '#ffc84a' },
  { id: 'sky', name: 'Sky blue', hex: 0x4cc9f0, css: '#4cc9f0' },
  { id: 'mint', name: 'Mint green', hex: 0x52e088, css: '#52e088' },
  { id: 'orange', name: 'Orange', hex: 0xff8a3d, css: '#ff8a3d' },
  { id: 'pink', name: 'Rose pink', hex: 0xff6fae, css: '#ff6fae' },
  { id: 'violet', name: 'Violet', hex: 0xb07cff, css: '#b07cff' },
]);

export function highlightColourById(id) {
  return HIGHLIGHT_COLOURS.find(c => c.id === id) || HIGHLIGHT_COLOURS[0];
}

export function cellKey(x, y, z) {
  return `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
}

export function parseCellKey(key) {
  const parts = String(key).split(',').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return null;
  return [parts[0], parts[1], parts[2]];
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeHighlight(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const label = String(raw.label || '').trim().slice(0, 40);
  if (!label) return null;
  const description = String(raw.description || '').trim().slice(0, 120);
  const colour = highlightColourById(raw.colour).id;
  const cells = [];
  const seen = new Set();
  if (Array.isArray(raw.cells)) {
    for (const c of raw.cells) {
      const k = typeof c === 'string' ? c : (Array.isArray(c) ? cellKey(c[0], c[1], c[2]) : '');
      if (!k || seen.has(k) || !parseCellKey(k)) continue;
      seen.add(k);
      cells.push(k);
    }
  }
  if (!cells.length) return null;
  const id = String(raw.id || `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  return { id, label, description, colour, cells, updatedAt: Number(raw.updatedAt) || Date.now() };
}

export function computeCenter(cells) {
  if (!cells || !cells.length) return null;
  let sx = 0, sy = 0, sz = 0, maxY = -Infinity, n = 0;
  for (const k of cells) {
    const p = parseCellKey(k);
    if (!p) continue;
    sx += p[0] + 0.5; sy += p[1] + 0.5; sz += p[2] + 0.5;
    if (p[1] + 1 > maxY) maxY = p[1] + 1;
    n++;
  }
  if (!n) return null;
  return { x: sx / n, y: sy / n, z: sz / n, topY: maxY };
}

export class HighlightStore {
  constructor(storageKey) {
    this.storageKey = storageKey || 'fp-highlights:default';
    this.items = [];
    this.load();
  }

  load() {
    try {
      const raw = globalThis.localStorage?.getItem(this.storageKey);
      if (!raw) { this.items = []; return; }
      const parsed = JSON.parse(raw);
      this.items = Array.isArray(parsed) ? parsed.map(normalizeHighlight).filter(Boolean) : [];
    } catch {
      this.items = [];
    }
  }

  save() {
    try {
      globalThis.localStorage?.setItem(this.storageKey, JSON.stringify(this.items));
    } catch { /* ignore storage quota/private mode errors */ }
  }

  all() { return this.items; }
  get(id) { return this.items.find(h => h.id === id) || null; }

  findByBlock(x, y, z) {
    const k = cellKey(x, y, z);
    return this.items.find(h => h.cells.includes(k)) || null;
  }

  upsert(raw) {
    const clean = normalizeHighlight(raw);
    if (!clean) return null;
    const idx = this.items.findIndex(h => h.id === clean.id);
    if (idx >= 0) this.items[idx] = clean;
    else this.items.push(clean);
    this.save();
    return clean;
  }

  remove(id) {
    const next = this.items.filter(h => h.id !== id);
    if (next.length === this.items.length) return false;
    this.items = next;
    this.save();
    return true;
  }

  matchText(text) {
    const t = String(text || '').trim().toLowerCase();
    if (!t || !this.items.length) return null;
    const ranked = [...this.items].sort((a, b) => b.label.length - a.label.length);
    for (const h of ranked) {
      const lbl = h.label.toLowerCase();
      if (!lbl) continue;
      const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(lbl)}([^a-z0-9]|$)`, 'i');
      if (re.test(t)) return h;
    }
    return null;
  }

  findRouteWaypoints(world, highlight, fromPos = null) {
    if (!world || !highlight?.cells?.length) return [];
    const rawPts = [];
    const seen = new Set();
    const resolveCell = (bx, by, bz) => {
      for (const yy of [by + 1, by]) {
        if (isStandable(world, bx, yy, bz, { allowDoors: true })) return { x: bx + 0.5, y: yy, z: bz + 0.5 };
      }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (const dy of [0, 1, -1]) {
          if (isStandable(world, bx + dx, by + dy, bz + dz, { allowDoors: true })) {
            return { x: bx + dx + 0.5, y: by + dy, z: bz + dz + 0.5 };
          }
        }
      }
      return null;
    };
    for (const k of highlight.cells) {
      const p = parseCellKey(k);
      if (!p) continue;
      const pt = resolveCell(p[0], p[1], p[2]);
      if (!pt) continue;
      const pk = `${Math.floor(pt.x)},${pt.y},${Math.floor(pt.z)}`;
      if (seen.has(pk)) continue;
      seen.add(pk);
      rawPts.push(pt);
    }
    if (rawPts.length < 2) return rawPts;
    // Subsample consecutive points that are right next to each other while preserving endpoints.
    const waypoints = [rawPts[0]];
    for (let i = 1; i < rawPts.length - 1; i++) {
      const prev = waypoints[waypoints.length - 1];
      const cur = rawPts[i];
      if (Math.hypot(cur.x - prev.x, cur.z - prev.z) >= 2.2 || Math.abs(cur.y - prev.y) >= 1) {
        waypoints.push(cur);
      }
    }
    const last = rawPts[rawPts.length - 1];
    const tail = waypoints[waypoints.length - 1];
    if (Math.hypot(last.x - tail.x, last.z - tail.z) >= 0.9 || Math.abs(last.y - tail.y) >= 1) {
      waypoints.push(last);
    }
    if (fromPos && waypoints.length >= 2) {
      const dStart = Math.hypot(waypoints[0].x - fromPos.x, waypoints[0].z - fromPos.z);
      const dEnd = Math.hypot(waypoints[waypoints.length - 1].x - fromPos.x, waypoints[waypoints.length - 1].z - fromPos.z);
      if (dEnd + 1.5 < dStart) waypoints.reverse();
    }
    return waypoints;
  }

  findWalkableTarget(world, highlight, fromPos = null) {
    if (!world || !highlight?.cells?.length) return null;
    const center = computeCenter(highlight.cells);
    const ref = fromPos || center;
    const candidates = [];
    const seen = new Set();
    const check = (x, y, z) => {
      const k = `${x},${y},${z}`;
      if (seen.has(k)) return;
      seen.add(k);
      if (isStandable(world, x, y, z, { allowDoors: true })) {
        const d = ref ? Math.hypot(x + 0.5 - ref.x, z + 0.5 - ref.z) : 0;
        candidates.push({ x: x + 0.5, y, z: z + 0.5, d });
      }
    };
    for (const k of highlight.cells) {
      const p = parseCellKey(k);
      if (!p) continue;
      const [bx, by, bz] = p;
      // Directly on top of the painted block (most common: painted floor)
      check(bx, by + 1, bz);
      // Inside the painted block itself (if player painted air/doorway or lower floor)
      check(bx, by, bz);
    }
    if (!candidates.length) {
      // Fallback: check 1-block ring around the painted blocks
      for (const k of highlight.cells.slice(0, 60)) {
        const p = parseCellKey(k);
        if (!p) continue;
        const [bx, by, bz] = p;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          for (const dy of [0, 1, -1]) check(bx + dx, by + dy, bz + dz);
        }
      }
    }
    if (!candidates.length) {
      return center ? { x: center.x, y: Math.max(2, Math.round(center.topY)), z: center.z } : null;
    }
    candidates.sort((a, b) => a.d - b.d);
    return { x: candidates[0].x, y: candidates[0].y, z: candidates[0].z };
  }
}
