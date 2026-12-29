// Caught monsters stay caught: through the morning, when their catcher walks away, and after
// the page is closed. They are kept by the browser that caught them, not by the server.
import { B, isSolid } from '../defs.js';
import { isDoorBlock } from './doors.js';
import { isCageBars } from './trap-blocks.js';
import { MONSTERS, MAX_ROWS } from './monster-kinds.js';

export const MAX_KEPT = 30;
const BIGGEST_JAIL = 81, RECHECK = .4, SAVE_EVERY = 1, KEY = 'moorstead-freeplay-caught-v1';
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function inCage(world, x, y, z) { return SIDES.every(([dx, dz]) => isCageBars(world.getBlock(x + dx, y, z + dz))); }

// Shut in by a pit, a jail or any walls a monster cannot climb. It can step up one block, drop
// any distance and open doors and gates, so those are ways out.
export function shutIn(world, pos) {
  const open = (x, y, z) => { const id = world.getBlock(x, y, z); return !isSolid(id) || id === B.GATE || isDoorBlock(id); };
  const start = [Math.floor(pos.x), Math.floor(pos.y + .1), Math.floor(pos.z)];
  if (inCage(world, ...start)) return true;
  const seen = new Set([start.join()]), queue = [start];
  for (let i = 0; i < queue.length; i++) {
    if (queue.length > BIGGEST_JAIL) return false;
    const [x, y, z] = queue[i];
    for (const [dx, dz] of SIDES) {
      const nx = x + dx, nz = z + dz;
      if (!world.isLoaded(nx, nz)) return false;
      let ny = y;
      if (!open(nx, y, nz)) { ny++; if (!open(x, y + 2, z) || !open(nx, ny, nz)) continue; }
      if (!open(nx, ny + 1, nz)) continue;
      while (ny > 0 && open(nx, ny - 1, nz)) ny--;
      const key = [nx, ny, nz].join();
      if (!seen.has(key)) { seen.add(key); queue.push([nx, ny, nz]); }
    }
  }
  return true;
}

export function checkHeld(world, m, dt) {
  if (m.launch || !m.onGround) return m.held = false;
  if ((m.heldIn = (m.heldIn ?? 0) - dt) > 0) return m.held;
  m.heldIn = RECHECK;
  return m.held = shutIn(world, m.pos);
}

// At most MAX_ROWS monsters can be shared: free ones first, then the caught ones people are near.
export function rowsToShare(own, people) {
  if (own.length <= MAX_ROWS) return own;
  const near = m => Math.min(...people.map(p => Math.hypot(p.x - m.pos.x, p.z - m.pos.z)));
  return own.map(m => [m.held ? near(m) : -1, m]).sort((a, b) => a[0] - b[0]).slice(0, MAX_ROWS).map(([, m]) => m);
}

export class CaughtStore {
  constructor(acct) { this.key = `${KEY}:${acct || 'local'}`; this.last = null; this.wait = 0; }

  save(epoch, own, dt) {
    if ((this.wait -= dt) > 0) return;
    this.wait = SAVE_EVERY;
    const rows = own.filter(m => m.held).map(m => [m.kind, m.pos.x, m.pos.y, m.pos.z, m.yaw, m.health]);
    const text = JSON.stringify({ epoch, rows });
    if (text === this.last) return;
    this.last = text;
    try { globalThis.localStorage?.setItem(this.key, text); } catch { /* still kept until the page closes */ }
  }

  // A fresh or restored moor has a new epoch, and its cages have gone too.
  load(epoch) {
    try {
      const value = JSON.parse(this.last ?? globalThis.localStorage?.getItem(this.key) ?? 'null');
      if (value?.epoch !== epoch || !Array.isArray(value.rows)) return [];
      return value.rows.filter(r => Array.isArray(r) && r.length === 6 && r.every(Number.isFinite) && MONSTERS[r[0]] && r[5] > 0).slice(0, MAX_KEPT);
    } catch { return []; }
  }
}
