// Free Play Base Flag manager: plants a shared B.HOME_FLAG (60) block, lights up the
// tall fluttering 3D BaseFlagBeacon, remembers the player's base per epoch, and lets
// players warp straight back to their base anytime.
import { B } from '../defs.js';
import { BaseFlagBeacon } from '../baseFlagBeacon.js';
import { findBaseFlagSpot, resolveSafeBaseSpawn } from '../homeBaseLogic.js';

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
    const spot = findBaseFlagSpot(g.world, g.player.pos, g.player.yaw, g.actions?.target?.(), { maxHitDist: 10 });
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
      g.audio?.place?.();
      this.set(fx, fy, fz, true);
      return true;
    }
    return false;
  }

  spawnPoint() {
    return resolveSafeBaseSpawn(this.game.world, this.pos);
  }

  update(dt, playerPos) { this.beacon.update(dt, playerPos); }
  dispose() { this.beacon.dispose(); }
}
