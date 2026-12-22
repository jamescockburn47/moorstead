// rooms.js — pure room classification (no THREE/DOM). A "free world" is a relaxed-survival
// shared room: builds never crumble, no deeds/licences, deep digging gated only by pick tier,
// and a starter pack in place of the bare-hands wipe. The survival rooms are untouched.
import { B, I } from './defs.js';

// The free-world BASE room names. Shards like 'bairns-free-2' map back to these. Extend later
// with 'moor-free', etc. as more free worlds are added.
export const FREE_ROOMS = new Set(['bairns-free']);

// Strip the relay's shard suffix & optional '-viking' era suffix:
// 'bairns-free-2' -> 'bairns-free', 'bairns-viking' -> 'bairns', 'moor-viking' -> 'moor'.
export function baseRoom(room) {
  return String(room || '').toLowerCase().replace(/-\d+$/, '').replace(/-viking$/, '');
}

export function isVikingRoom(room) {
  return /-viking(?:-\d+)?$/i.test(String(room || ''));
}

// Is this room (or any shard of it) a relaxed-survival free world?
export function isFreeRoom(room) {
  return FREE_ROOMS.has(baseRoom(room));
}

// Is this room (or any shard of it) the bairns' (children's) survival world?
export function isBairnsRoom(room) {
  return baseRoom(room) === 'bairns';
}

// Is this room (or any shard of it) a public Christmas Express shared room?
export function isChristmasRoom(room) {
  return baseRoom(room) === 'christmas-express';
}

// Is this a children's world (bairns, free kids' world, OR public Christmas Express)?
// Used to keep dark content (e.g. Dracula horror arc, hostile night mobs) out of every room
// a child might be in, shards included.
export function isChildrensWorld(room) {
  return isBairnsRoom(room) || isFreeRoom(room) || isChristmasRoom(room);
}

// One-time free-world starter pack: enough to dig, chop, build and light up straight away, not
// so much that gathering is pointless. player.addItem sets tool durability automatically.
export const FREE_STARTER = [
  { id: I.W_PICK, n: 1 },
  { id: I.W_AXE, n: 1 },
  { id: I.W_SHOVEL, n: 1 },
  { id: B.PLANKS, n: 32 },
  { id: B.LOG, n: 16 },
  { id: B.TORCH, n: 8 },
  { id: I.CLAIM_TOKEN, n: 1 },
  { id: B.HOME_FLAG, n: 1 },   // plant it to mark thi home base — tha respawns here if tha falls
];
