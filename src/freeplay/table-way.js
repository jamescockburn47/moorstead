// The way to a restaurant from the streets around it, up stairs and through doors. One map is
// drawn outwards from the tables, a little each frame, and everybody follows it: cheap for a
// whole crowd, and it finds stairs that looking for a path one villager at a time gives up on.
import { isPassableCell, isStandable } from './npc-pathfind.js';
import { cellKey } from './table-plan.js';

const MAX_CELLS = 7000, MAX_STEPS = 90, ACROSS = 40, REDRAW = 20, A_FRAME = 250;

class WayMap {
  constructor(floor, at) { this.at = at; this.back = new Map(); this.queue = []; this.next = 0; for (const [k, p] of floor) { this.back.set(k, null); this.queue.push([Math.floor(p.x), p.y, Math.floor(p.z), 0]); } }
  // True once there is nowhere left to go.
  grow(world, count) {
    for (; count > 0 && this.next < this.queue.length && this.queue.length < MAX_CELLS; count--) {
      const [x, y, z, steps] = this.queue[this.next++], from = cellKey(x, y, z);
      if (steps < MAX_STEPS) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (Math.hypot(x + dx - this.at[0], z + dz - this.at[2]) > ACROSS) continue;
        for (const dy of [0, 1, -1]) {
          const k = cellKey(x + dx, y + dy, z + dz);
          if (dy > 0 && !isPassableCell(world, x, y + 2, z) || dy < 0 && !isPassableCell(world, x + dx, y + 1, z + dz)) continue; // headroom on the stairs
          if (!this.back.has(k) && isStandable(world, x + dx, y + dy, z + dz)) { this.back.set(k, from); this.queue.push([x + dx, y + dy, z + dz, steps + 1]); }
        }
      }
    }
    return this.next >= this.queue.length || this.queue.length >= MAX_CELLS;
  }
  from(pos) {
    const x = Math.floor(pos.x), z = Math.floor(pos.z), y = Math.floor(pos.y + .1), path = [];
    let k = [0, 1, -1].map(dy => cellKey(x, y + dy, z)).find(key => this.back.has(key));
    for (; k; k = this.back.get(k)) { const [cx, cy, cz] = k.split(',').map(Number); path.push({ x: cx + .5, y: cy, z: cz + .5 }); }
    return path.length ? path : null;
  }
}

export class TableWay {
  constructor() { this.ready = this.drawing = null; this.rest = 0; }
  update(dt, world, site) {
    if (!this.drawing && (this.rest -= dt) <= 0 && site.floor.size) this.drawing = new WayMap(site.floor, site.at);
    if (this.drawing?.grow(world, A_FRAME)) { this.ready = this.drawing; this.drawing = null; this.rest = REDRAW; }
  }
  // Steps from here to the restaurant floor, or null when it is not on the map.
  from(pos) { return this.ready?.from(pos) || null; }
}
