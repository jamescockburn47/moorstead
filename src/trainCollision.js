// Train parts are posed in world space (+Z forward). Use each car's actual
// heading and grade, not a single box around the entire curved rake.
import { boxCollides } from './physics.js';

const EPS = .002;

function contact(part, p, player) {
  const g = part.group;
  if (!g.parent || !g.visible) return null;
  const dx = p.x - g.position.x, dz = p.z - g.position.z;
  if (Math.abs(dx) > 6 || Math.abs(dz) > 6) return null;
  const sin = Math.sin(g.rotation.y), cos = Math.cos(g.rotation.y);
  const side = dx * cos - dz * sin, along = dx * sin + dz * cos;
  const width = part.halfWidth + player.hw;
  const length = part.length / 2 + player.hw;
  const sx = width - Math.abs(side), sz = length - Math.abs(along);
  if (sx <= 0 || sz <= 0) return null;
  const base = g.position.y - along * Math.tan(g.rotation.x);
  const roof = base + part.height;
  if (p.y >= roof || p.y + player.h <= base) return null;
  return { sx, sz, sin, cos, side, along, width, length, roof };
}

// Resolve only the local walker, never the train clock or a seated rider.
// Clip inward velocity while preserving walking parallel to a carriage.
export function collideTrain(world, player, previous, train) {
  if (!train || !previous) return false;
  const { pos: p, vel: v } = player;
  let hit = false;
  for (const car of train.parts) {
    const c = contact(car, p, player);
    if (!c) continue;
    hit = true;
    const clear = (x,y,z) => !boxCollides(world,x,y,z,player.hw,player.h);
    if (previous.y >= c.roof - .08 && v.y <= 0 && clear(p.x,c.roof,p.z)) {
      p.y = c.roof + EPS;
      v.y = 0;
      player.onGround = true;
      continue;
    }
    const side = Math.sign(c.side) || 1, end = Math.sign(c.along) || 1;
    const lateral = [c.cos, -c.sin, side * (c.sx + EPS)];
    const longitudinal = [c.sin, c.cos, end * (c.sz + EPS)];
    const candidates = c.sz < c.sx ? [longitudinal, lateral] : [lateral, longitudinal];
    // A train may arrive while someone is standing on the track. Only move
    // them into free space, never through a wall or into the adjacent coach.
    let resolved = false;
    for (const [nx, nz, dist] of candidates) {
      const x = p.x + nx * dist, z = p.z + nz * dist;
      if (Math.abs(dist) > 2 || train.parts.some(other => other !== car && contact(other,{x,y:p.y,z},player))) continue;
      let free = true;
      for (let step = 1, n = Math.ceil(Math.abs(dist)/.2); step <= n; step++) {
        if (!clear(p.x + nx*dist*step/n, p.y, p.z + nz*dist*step/n)) { free = false; break; }
      }
      if (!free) continue;
      p.x = x; p.z = z;
      const incoming = v.x * nx + v.z * nz;
      if (incoming * dist < 0) { v.x -= nx * incoming; v.z -= nz * incoming; }
      resolved = true;
      break;
    }
    if (!resolved && clear(previous.x,p.y,previous.z)) {
      p.x = previous.x; p.z = previous.z; v.x = v.z = 0;
    }
    player.hitWall = true;
  }
  return hit;
}
