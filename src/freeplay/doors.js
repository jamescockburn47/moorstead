// Real interactive wooden cottage doors for Free Play (2-block single doors & 4-block double doors):
// - Placing in a 2-block hole builds a single door (2 blocks).
// - Placing in a 4-block hole (2 wide x 2 tall between wall jambs) builds a full double door (4 blocks)!
// - Clicking either leaf opens/closes the whole single or double door together.
// - Villagers automatically open single or double doors along their path and close them behind them.
import { B, isSolid } from '../defs.js';
import { DOOR_CLOSED_ID, DOOR_OPEN_ID } from './sandbox-blocks.js';

export const isDoorBlock = id => id === DOOR_CLOSED_ID || id === DOOR_OPEN_ID;
export const isClosedDoor = id => id === DOOR_CLOSED_ID;
export const isOpenDoor = id => id === DOOR_OPEN_ID;
const isWallJamb = (world, x, y, z) => {
  const id = world.getBlock(x, y, z);
  return isSolid(id) && !isDoorBlock(id);
};

export function doorColumnYs(world, x, y, z) {
  const ys = [];
  if (!world || !isDoorBlock(world.getBlock(x, y, z))) return ys;
  let bot = y;
  while (bot > 1 && isDoorBlock(world.getBlock(x, bot - 1, z))) bot--;
  let top = y;
  while (top < 63 && isDoorBlock(world.getBlock(x, top + 1, z))) top++;
  for (let yy = bot; yy <= Math.min(bot + 2, top); yy++) ys.push(yy);
  return ys;
}

// Find all columns (1 for single door, 2 for double door) belonging to the door at (x, y, z).
export function doorGroupColumns(world, x, y, z) {
  const cur = world?.getBlock(x, y, z);
  if (!isDoorBlock(cur)) return [];
  const ys = doorColumnYs(world, x, y, z);
  if (!ys.length) return [];
  const bot = ys[0];
  const cols = [{ x, z, ys }];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, nz = z + dz;
    if (world.getBlock(nx, bot, nz) !== cur) continue;
    const nys = doorColumnYs(world, nx, bot, nz);
    if (nys.length && nys[0] === bot) {
      cols.push({ x: nx, z: nz, ys: nys });
      break; // pair at most 2 leaves into a double door
    }
  }
  return cols;
}

export function isDoubleDoorAt(world, x, y, z) {
  return doorGroupColumns(world, x, y, z).length >= 2;
}

// If (x, y, z) is inside a 4-block doorway hole (2 wide x 2 tall between wall jambs),
// automatically place a full 4-block double door; otherwise place a 2-block single door.
export function placeDoorEdits(world, x, y, z) {
  const edits = [[x, y, z, DOOR_CLOSED_ID]];
  const hasTop = y + 1 <= 63 && world.getBlock(x, y + 1, z) === B.AIR;
  if (hasTop) edits.push([x, y + 1, z, DOOR_CLOSED_ID]);
  if (!hasTop) return edits;

  for (const [ax, az] of [[1, 0], [0, 1]]) {
    for (const s of [-1, 1]) {
      const nx = x + ax * s, nz = z + az * s;
      const nearJamb = isWallJamb(world, x - ax * s, y, z - az * s);
      const farJamb = isWallJamb(world, x + ax * s * 2, y, z + az * s * 2);
      const floorOk = y > 1 && isSolid(world.getBlock(nx, y - 1, nz));
      const adjOpen = world.getBlock(nx, y, nz) === B.AIR && world.getBlock(nx, y + 1, nz) === B.AIR;
      if (nearJamb && farJamb && floorOk && adjOpen) {
        edits.push([nx, y, nz, DOOR_CLOSED_ID], [nx, y + 1, nz, DOOR_CLOSED_ID]);
        return edits;
      }
    }
  }
  return edits;
}

export function toggleDoorEdits(world, x, y, z) {
  const cur = world.getBlock(x, y, z);
  if (!isDoorBlock(cur)) return null;
  const next = cur === DOOR_CLOSED_ID ? DOOR_OPEN_ID : DOOR_CLOSED_ID;
  const cols = doorGroupColumns(world, x, y, z);
  const edits = [];
  for (const col of cols) for (const yy of col.ys) edits.push([col.x, yy, col.z, next]);
  return { next, opened: next === DOOR_OPEN_ID, isDouble: cols.length >= 2, edits, cols };
}

export function breakDoorEdits(world, x, y, z) {
  const ys = doorColumnYs(world, x, y, z);
  return ys.length ? ys.map(yy => [x, yy, z, B.AIR]) : [[x, y, z, B.AIR]];
}

function groupKey(cols) {
  return cols.map(c => `${c.x},${c.ys[0]},${c.z}`).sort().join('|');
}

export class NpcDoorController {
  constructor(game) {
    this.game = game;
    this.openDoors = new Map(); // groupKey -> { cols, closeAt }
    this.lastSyncAt = 0;
  }

  _applyDoor(edits, opened) {
    const g = this.game;
    if (!g?.world || !edits?.length) return false;
    g.world.applyEdits(edits);
    const now = Date.now();
    if (g.ready && !g.applying && !g.transactions?.length && g.connection?.connected
      && !g.connection.stage && !g.connection.pending && now - this.lastSyncAt > 650) {
      this.lastSyncAt = now;
      try { g.connection.command('edit', { edits }); } catch {}
    }
    this._playLatch(opened);
    return true;
  }

  _playLatch(opened) {
    const a = this.game?.effects?.audio;
    if (!a || a.muted || !a.ctx || a.ctx.state !== 'running') return;
    try {
      const t0 = a.ctx.currentTime, o = a.ctx.createOscillator(), g = a.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(opened ? 185 : 240, t0);
      o.frequency.exponentialRampToValueAtTime(opened ? 290 : 125, t0 + 0.11);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.09, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
      o.connect(g).connect(a.ctx.destination);
      o.start(t0); o.stop(t0 + 0.14);
    } catch {}
  }

  toggleByPlayer(x, y, z) {
    const g = this.game;
    const res = toggleDoorEdits(g.world, x, y, z);
    if (!res) return false;
    if (g.send('edit', { edits: res.edits })) {
      this._playLatch(res.opened);
      this.openDoors.delete(groupKey(res.cols));
      return true;
    }
    return false;
  }

  openForNpc(x, y, z) {
    const world = this.game?.world;
    if (!world || !isClosedDoor(world.getBlock(x, y, z))) return false;
    const cols = doorGroupColumns(world, x, y, z);
    if (!cols.length) return false;
    const edits = [];
    for (const c of cols) for (const yy of c.ys) edits.push([c.x, yy, c.z, DOOR_OPEN_ID]);
    this._applyDoor(edits, true);
    this.openDoors.set(groupKey(cols), { cols, closeAt: (this.game.elapsed || 0) + 2.2 });
    return true;
  }

  holdOpenIfDoor(x, y, z) {
    const world = this.game?.world;
    if (!world) return;
    if (isClosedDoor(world.getBlock(x, y, z))) {
      this.openForNpc(x, y, z);
    } else if (isOpenDoor(world.getBlock(x, y, z))) {
      const cols = doorGroupColumns(world, x, y, z);
      const k = cols.length ? groupKey(cols) : '';
      if (k && this.openDoors.has(k)) this.openDoors.get(k).closeAt = (this.game.elapsed || 0) + 1.8;
    }
  }

  openAheadForNpc(m, ang) {
    if (m.animal || !m.pos) return;
    const fy = Math.floor(m.pos.y + 0.2);
    if (m.goal) this.holdOpenIfDoor(Math.floor(m.goal.x), fy, Math.floor(m.goal.z));
    this.holdOpenIfDoor(Math.floor(m.pos.x + Math.sin(ang) * 0.9), fy, Math.floor(m.pos.z + Math.cos(ang) * 0.9));
    this.holdOpenIfDoor(Math.floor(m.pos.x), fy, Math.floor(m.pos.z));
  }

  update() {
    const g = this.game;
    if (!g?.world || !this.openDoors.size) return;
    const now = g.elapsed || 0;
    const members = [...(g.population?.allMembers?.() || []), ...(g.monsters?.own || [])];
    const pPos = g.player?.pos;
    for (const [key, door] of this.openDoors) {
      if (now < door.closeAt) continue;
      const blocked = door.cols.some(c => {
        const bp = pPos && Math.hypot(pPos.x - (c.x + 0.5), pPos.z - (c.z + 0.5)) < 1.15;
        const bn = members.some(m => m.rig && m.pos && !m.spawner
          && Math.hypot(m.pos.x - (c.x + 0.5), m.pos.z - (c.z + 0.5)) < 1.15);
        return bp || bn;
      });
      if (blocked) { door.closeAt = now + 0.8; continue; }
      const edits = [];
      for (const c of door.cols) {
        const ys = doorColumnYs(g.world, c.x, c.ys[0], c.z);
        if (ys.length && isOpenDoor(g.world.getBlock(c.x, c.ys[0], c.z))) {
          for (const yy of ys) edits.push([c.x, yy, c.z, DOOR_CLOSED_ID]);
        }
      }
      if (edits.length) this._applyDoor(edits, false);
      this.openDoors.delete(key);
    }
  }

  dispose() { this.openDoors.clear(); }
}
