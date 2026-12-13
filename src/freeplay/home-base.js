// Free Play Base Flag manager: plants a shared B.HOME_FLAG (60) block, lights up the
// tall fluttering 3D BaseFlagBeacon, remembers the player's base per epoch, and lets
// players warp straight back to their base anytime.
import { B, isSolid, HEIGHT } from '../defs.js';
import { BaseFlagBeacon } from '../baseFlagBeacon.js';

const STORAGE_KEY = 'moorstead-freeplay-home-v1';

export class FreeplayHomeBase {
  constructor(game) {
    this.game = game;
    this.pos = null;
    this.beacon = new BaseFlagBeacon(game.scene, 'freeplay');
    this._key = `${STORAGE_KEY}:${game.connection?.auth?.acct || 'local'}`;
    this._load();
  }

  _load() {
    try {
      const raw = typeof localStorage !== 'undefined' && localStorage.getItem(this._key);
      if (!raw) return;
      const v = JSON.parse(raw);
      if (v && Number.isInteger(v.x) && Number.isInteger(v.y) && Number.isInteger(v.z)) {
        this.pos = { x: v.x, y: v.y, z: v.z, epoch: v.epoch || 0 };
        this.beacon.setHome(this.pos);
      }
    } catch {}
  }

  _save() {
    try {
      if (typeof localStorage === 'undefined') return;
      if (this.pos) localStorage.setItem(this._key, JSON.stringify(this.pos));
      else localStorage.removeItem(this._key);
    } catch {}
  }

  syncEpoch(epoch, replaced = false) {
    if (replaced || (this.pos && this.pos.epoch && epoch && this.pos.epoch !== epoch)) {
      this.clear(false);
    } else if (this.pos && !this.pos.epoch && epoch) {
      this.pos.epoch = epoch;
      this._save();
    }
    this._refreshButton();
  }

  set(x, y, z, announce = true) {
    this.pos = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z), epoch: this.game.connection?.epoch || 0 };
    this.beacon.setHome(this.pos);
    this._save();
    this._refreshButton();
    if (announce) this.game.ui?.message('🚩 Base Flag planted! Press H or Base in Menu anytime to return here.');
  }

  clear(announce = true) {
    this.pos = null;
    this.beacon.setHome(null);
    this._save();
    this._refreshButton();
    if (announce) this.game.ui?.message('🚩 Base Flag lifted — click Set Base anywhere to mark your new base.');
  }

  _refreshButton() {
    const btn = this.game.ui?.setBaseBtn;
    if (btn) btn.textContent = this.pos ? '🚩 Move Base' : '🚩 Set Base';
  }

  plantHere() {
    const g = this.game;
    if (!g.canEdit()) return false;
    if (g.vehicles?.driving) { g.ui.message('Park your vehicle first to plant a Base Flag.'); return false; }
    const p = g.player.pos, hit = g.actions?.target?.();
    const candidates = [];
    if (hit && hit.y >= 1 && hit.y < 63) {
      const [dx, dy, dz] = hit.face || [0, 1, 0];
      candidates.push([hit.x + dx, hit.y + dy, hit.z + dz]);
    }
    const bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
    const fx0 = Math.round(-Math.sin(g.player.yaw || 0) * 6), fz0 = Math.round(-Math.cos(g.player.yaw || 0) * 6);
    for (const [dx, dz] of [[fx0, fz0], [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const sy = g.world.surfaceY(bx + dx, bz + dz);
      if (sy != null && sy >= 1 && sy <= 62) candidates.push([bx + dx, sy, bz + dz]);
      for (const dy of [0, 1, -1]) candidates.push([bx + dx, by + dy, bz + dz]);
    }
    let spot = null;
    for (const [x, y, z] of candidates) {
      if (y < 2 || y >= HEIGHT - 1 || !g.world.isLoaded(x, z)) continue;
      const cur = g.world.getBlock(x, y, z), below = g.world.getBlock(x, y - 1, z);
      if (!isSolid(cur) && cur !== B.WATER && isSolid(below)) { spot = [x, y, z]; break; }
    }
    if (!spot) { g.ui.message('Fly or stand over solid dry ground to plant your Base Flag.'); return false; }
    const [fx, fy, fz] = spot;
    const edits = [];
    const old = this.pos;
    if (old && (old.x !== fx || old.y !== fy || old.z !== fz) && g.world.isLoaded(old.x, old.z)
        && g.world.getBlock(old.x, old.y, old.z) === B.HOME_FLAG) {
      edits.push([old.x, old.y, old.z, B.AIR]);
    }
    edits.push([fx, fy, fz, B.HOME_FLAG]);
    if (g.send('edit', { edits })) {
      this.set(fx, fy, fz, true);
      return true;
    }
    return false;
  }

  spawnPoint() {
    if (!this.pos) return null;
    const { x, y, z } = this.pos, w = this.game.world;
    if (w?.ensureChunk) {
      const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) w.ensureChunk(cx + dx, cz + dz);
    }
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = x + dx, tz = z + dz;
      if (w && !isSolid(w.getBlock(tx, y, tz)) && !isSolid(w.getBlock(tx, y + 1, tz))) {
        return { x: tx + 0.5, y: y + 0.2, z: tz + 0.5 };
      }
    }
    const sy = w?.surfaceY(x, z);
    return { x: x + 0.5, y: (sy != null ? sy : y + 1) + 0.5, z: z + 0.5 };
  }

  update(dt, playerPos) { this.beacon.update(dt, playerPos); }
  dispose() { this.beacon.dispose(); }
}
