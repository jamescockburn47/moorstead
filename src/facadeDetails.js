import { isWithinMeshedView } from './environmentFrame.js';
import { B } from './defs.js';

// A decoration may predate its chunk, or outlive the wall after a block edit.
export function anchorDetail(object, x, y, z, pane = true) {
  object.userData.wall = { x, y, z, pane, key: x + ',' + y + ',' + z };
}

export function refreshDetails(world, objects, viewer, covered) {
  if (!world.isMeshed) return;
  for (const o of objects) {
    const wall = o.userData?.wall;
    if (!wall) continue;
    const {x,y,z,pane,key} = wall;
    o.visible = !covered?.has(key) && isWithinMeshedView(world,x,z,viewer)
      && (pane ? world.getBlock(x,y,z) === B.WINDOW : world.getBlock(x,y,z) !== B.AIR);
  }
}
