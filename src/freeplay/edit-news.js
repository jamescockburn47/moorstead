// What has changed in the world since the scenery last asked: which areas, and whether the
// change was digging (which can undermine tracks), on a lane, or touched turf that flowers grow on.
import { B } from '../defs.js';

const grow = (area, x, z) => {
  if (!area) return { x0: x, x1: x, z0: z, z1: z };
  if (x < area.x0) area.x0 = x; if (x > area.x1) area.x1 = x;
  if (z < area.z0) area.z0 = z; if (z > area.z1) area.z1 = z;
  return area;
};

export class EditNews {
  constructor(world) { this.world = world; this.digs = 0; this.fresh = null; }

  // `before` and `after` are placed block ids; undefined or null means the natural block.
  note(x, y, z, before, after) {
    const news = this.fresh ||= { dug: null, lane: null, turf: null };
    if (after === B.AIR || before === B.AIR) { news.dug = grow(news.dug, x, z); this.digs++; }
    const inside = t => t && x >= t.x0 && x <= t.x1 && z >= t.z0 && z <= t.z1, t = news.turf;
    if (!inside(news.lane) && this.world.gen.geo?.roadInfo?.(x, z)) news.lane = grow(news.lane, x, z);
    if (inside(t)) return;
    const above = y - this.world.gen.height(x, z);
    if (above === 0 || above === 1 || after === B.ORCHARD_LEAVES || before === B.ORCHARD_LEAVES
      || (above > 1 && above < 9 && this.world.getBlock(x, y, z) === B.ORCHARD_LEAVES)) news.turf = grow(t, x, z);
  }

  take() { const news = this.fresh; this.fresh = null; return news; }
}
