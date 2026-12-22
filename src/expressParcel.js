import { isSolid, isLiquid } from './defs.js';

export function platformExit(sp) {
  return { x: Math.round(sp.x - sp.tz * 4.2), z: Math.round(sp.z + sp.tx * 4.2) };
}

// Explore only walkable, loaded columns on the platform side of the railway.
// Distances are relative to the actual dismount tile, including its rounding.
export function findMail(world, sp, along) {
  const {gen} = world, {geo} = gen;
  const origin = platformExit(sp);
  const queue = [{...origin, y:gen.height(origin.x,origin.z)+1, steps:0}];
  const seen = new Set([0]);
  const clear = (x,y,z) => {
    const b = world.getBlock(x,y,z);
    return !isSolid(b) && !isLiquid(b);
  };
  const firs = (geo.villages || []).map(v=>v._christmasFir).filter(Boolean);
  let best, cost = Infinity;
  for (let i=0; i<queue.length; i++) {
    const from = queue[i];
    if (from.steps >= 32) continue;
    for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x=from.x+dx, z=from.z+dz, u=x-origin.x, v=z-origin.z;
      const key=u*100+v, d=Math.hypot(u,v);
      if (seen.has(key) || d>24 || v*sp.tx-u*sp.tz < -1 || !world.isLoaded(x,z)) continue;
      const y=gen.height(x,z)+1;
      if (Math.abs(y-from.y)>1 || !isSolid(world.getBlock(x,y-1,z)) || !clear(x,y,z) || !clear(x,y+1,z)) continue;
      seen.add(key);
      queue.push({x,y,z,steps:from.steps+1});
      if (d<14) continue;
      const score=Math.abs(d-18)+Math.abs(u*sp.tx+v*sp.tz-along)*.6+(from.steps+1-d)*.25;
      if (score>=cost || geo.nearTownBuilding?.(x,z,2) || geo.railInfo?.(x,z)?.d<4 ||
          firs.some(f=>Math.hypot(f.x-x,f.z-z)<5)) continue;
      let open=true;
      for (let h=2; h<=22 && open; h++) open=clear(x,y+h,z);
      // A high ray alone can pass over a cottage while the entire on-screen
      // section of the beam is hidden. Check multiple heights and its width.
      for (let k=1; k<d*4 && open; k++) {
        const t=k/(d*4);
        for (const side of [-.35,0,.35]) {
          const cx=origin.x+Math.round(u*t-v*side/d), cz=origin.z+Math.round(v*t+u*side/d);
          for (const h of [3,6,10]) {
            if (!clear(cx,Math.floor(queue[0].y+1.6+(y+h-queue[0].y-1.6)*t),cz)) { open=false; break; }
          }
          if (!open) break;
        }
      }
      if (open) { best={x,y,z,steps:from.steps+1}; cost=score; }
    }
  }
  return best;
}
