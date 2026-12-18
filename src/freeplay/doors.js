// Real interactive 2-block wooden cottage doors for Free Play:
// - Players place a full 2-block door in one click, click any door to open/close both halves,
//   and break either half cleanly.
// - Villagers automatically open closed doors along their path and close them right behind them.
import { B } from '../defs.js';
import { DOOR_CLOSED_ID, DOOR_OPEN_ID } from './sandbox-blocks.js';

export const isDoorBlock = id => id === DOOR_CLOSED_ID || id === DOOR_OPEN_ID;
export const isClosedDoor = id => id === DOOR_CLOSED_ID;
export const isOpenDoor = id => id === DOOR_OPEN_ID;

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

export function placeDoorEdits(world, x, y, z) {
  const edits = [[x, y, z, DOOR_CLOSED_ID]];
  if (y + 1 <= 63 && world.getBlock(x, y + 1, z) === B.AIR) {
    edits.push([x, y + 1, z, DOOR_CLOSED_ID]);
  }
  return edits;
}

export function toggleDoorEdits(world, x, y, z) {
  const cur = world.getBlock(x, y, z);
  if (!isDoorBlock(cur)) return null;
  const next = cur === DOOR_CLOSED_ID ? DOOR_OPEN_ID : DOOR_CLOSED_ID;
  const ys = doorColumnYs(world, x, y, z);
  return { next, opened: next === DOOR_OPEN_ID, edits: ys.map(yy => [x, yy, z, next]) };
}

export function breakDoorEdits(world, x, y, z) {
  const ys = doorColumnYs(world, x, y, z);
  return ys.length ? ys.map(yy => [x, yy, z, B.AIR]) : [[x, y, z, B.AIR]];
}

export class NpcDoorController {
  constructor(game) {
    this.game = game;
    this.openDoors = new Map(); // "x,y,z" -> { x, y, z, closeAt }
    this.lastSyncAt = 0;
  }

  _applyDoor(edits, opened) {
    const g = this.game;
    if (!g?.world || !edits?.length) return false;
    g.world.applyEdits(edits);
    // Sync silently to shared Free Play world when connection is idle (never spam/trigger busy banner)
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
      const key = `${x},${Math.min(...res.edits.map(e => e[1]))},${z}`;
      this.openDoors.delete(key);
      return true;
    }
    return false;
  }

  openForNpc(x, y, z) {
    const world = this.game?.world;
    if (!world || !isClosedDoor(world.getBlock(x, y, z))) return false;
    const ys = doorColumnYs(world, x, y, z);
    if (!ys.length) return false;
    const botY = ys[0];
    const key = `${x},${botY},${z}`;
    const edits = ys.map(yy => [x, yy, z, DOOR_OPEN_ID]);
    this._applyDoor(edits, true);
    this.openDoors.set(key, { x, y: botY, z, closeAt: (this.game.elapsed || 0) + 2.2 });
    return true;
  }

  holdOpenIfDoor(x, y, z) {
    const world = this.game?.world;
    if (!world) return;
    if (isClosedDoor(world.getBlock(x, y, z))) {
      this.openForNpc(x, y, z);
    } else if (isOpenDoor(world.getBlock(x, y, z))) {
      const ys = doorColumnYs(world, x, y, z);
      if (ys.length) {
        const key = `${x},${ys[0]},${z}`;
        if (this.openDoors.has(key)) this.openDoors.get(key).closeAt = (this.game.elapsed || 0) + 1.8;
      }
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
    const members = g.population?.allMembers?.() || [];
    const pPos = g.player?.pos;
    for (const [key, door] of this.openDoors) {
      if (now < door.closeAt) continue;
      // Wait if the player or any villager is still standing right in the doorway
      const blockedByPlayer = pPos && Math.hypot(pPos.x - (door.x + 0.5), pPos.z - (door.z + 0.5)) < 1.15;
      const blockedByNpc = members.some(m => m.rig && m.pos && !m.spawner
        && Math.hypot(m.pos.x - (door.x + 0.5), m.pos.z - (door.z + 0.5)) < 1.15);
      if (blockedByPlayer || blockedByNpc) {
        door.closeAt = now + 0.8;
        continue;
      }
      const ys = doorColumnYs(g.world, door.x, door.y, door.z);
      if (ys.length && isOpenDoor(g.world.getBlock(door.x, door.y, door.z))) {
        this._applyDoor(ys.map(yy => [door.x, yy, door.z, DOOR_CLOSED_ID]), false);
      }
      this.openDoors.delete(key);
    }
  }

  dispose() { this.openDoors.clear(); }
}
