// Solid animals, shared by every world (Victorian 1900, Viking 900 AD, Multiplayer and Free Play).
// Two land animals never stand inside each other: they are pushed apart, and if they were walking
// into each other they bounce, the lighter one further. Each body is a capsule along the way the
// animal faces, so a long cow is as solid at her nose as at her side.
// Villagers, players, fliers and monsters are not in it; each world passes in its own animals.
import { B, isSolid } from './defs.js';
import { boxCollides } from './physics.js';

// [radius, tail end, nose end] of the solid core, along the facing direction, matching the models.
const BODIES = {
  sheep: [0.48, -0.2, 0.5], cow: [0.53, -0.27, 0.7], bull: [0.58, -0.27, 0.7],
  pony: [0.43, -0.42, 0.95], dog: [0.24, -0.4, 0.76], lamb: [0.27, -0.11, 0.28],
};
const REACH = 1.6;            // no body stretches further than this from its middle
const HERD_RADIUS = 0.4;      // a driven flock squeezes up, so it can still thread a gate
const BUMP_SPEED = 0.5;       // slower than this together, they only nudge
const BOUNCE_SECONDS = 0.45, REST = 0.8, PUSH_RATE = 6, MAX_DROP = 3;

function bodyOf(m) {
  if (m._solid) return m._solid;
  const kind = BODIES[m.role || m.type], hw = m.hw || 0.4, k = m.solidScale || 1;
  const [r, back, front] = kind || [hw, -hw * 0.5, hw * 0.8];
  return (m._solid = { r: r * k, back: back * k, front: front * k, mass: r * r * (r * 2 + front - back) * k * k * k });
}

// Held fast: standing in a trap, or posed by something else. Others bounce off; it stays put.
const fixed = m => !!(m.launch || m.recovery > 0 || m.ridden);

function velocity(m, axis) {
  const l = m.launch;
  if (l) return (l.target[axis] - l.from[axis]) / l.duration;
  return m.bounce ? m.bounce[axis] : m.vel[axis] || 0;
}

const near = { d: 0, x: 0, z: 0 }; // reused, so a crowd makes no garbage
function tryPoint(px, pz, qx, qz, ux, uz, len, flip) {
  const t = Math.max(0, Math.min(len, (px - qx) * ux + (pz - qz) * uz));
  const x = px - qx - ux * t, z = pz - qz - uz * t, d = Math.hypot(x, z);
  if (d < near.d) { near.d = d; near.x = x * flip; near.z = z * flip; }
}

// How far two bodies overlap (0 or less: apart), leaving the direction from b to a in `near`.
function overlap(a, b, squeeze) {
  const cx = a.pos.x - b.pos.x, cz = a.pos.z - b.pos.z;
  if (squeeze) {
    near.d = Math.hypot(cx, cz); near.x = cx; near.z = cz;
  } else {
    const A = bodyOf(a), C = bodyOf(b);
    const ax = Math.sin(a.yaw || 0), az = Math.cos(a.yaw || 0), bx = Math.sin(b.yaw || 0), bz = Math.cos(b.yaw || 0);
    const a0x = cx + ax * A.back, a0z = cz + az * A.back, b0x = bx * C.back, b0z = bz * C.back;
    const la = A.front - A.back, lb = C.front - C.back;
    const a1x = a0x + ax * la, a1z = a0z + az * la, b1x = b0x + bx * lb, b1z = b0z + bz * lb;
    near.d = Infinity;
    const side = (px, pz, qx, qz, ux, uz) => (px - qx) * uz - (pz - qz) * ux;
    if (side(a0x, a0z, b0x, b0z, bx, bz) * side(a1x, a1z, b0x, b0z, bx, bz) < 0
      && side(b0x, b0z, a0x, a0z, ax, az) * side(b1x, b1z, a0x, a0z, ax, az) < 0) {
      near.d = 0; near.x = cx; near.z = cz; // right through each other: part by their middles
    } else {
      tryPoint(a0x, a0z, b0x, b0z, bx, bz, lb, 1); tryPoint(a1x, a1z, b0x, b0z, bx, bz, lb, 1);
      tryPoint(b0x, b0z, a0x, a0z, ax, az, la, -1); tryPoint(b1x, b1z, a0x, a0z, ax, az, la, -1);
    }
  }
  const n = Math.hypot(near.x, near.z);
  if (n < 1e-4) { near.x = 1; near.z = 0; } else { near.x /= n; near.z /= n; }
  return (squeeze ? HERD_RADIUS * 2 : bodyOf(a).r + bodyOf(b).r) - near.d;
}

// Is there dry ground to land on here? A bounce never knocks anyone off a cliff or into a river.
function footing(world, x, y, z) {
  const bx = Math.floor(x), bz = Math.floor(z), top = Math.floor(y + 0.05);
  for (let by = top; by >= top - MAX_DROP; by--) {
    const id = world.getBlock(bx, by, bz);
    if (id === B.WATER || id === B.BOG) return false;
    if (isSolid(id)) return true;
  }
  return false;
}
const safe = (world, m, x, z) => footing(world, x, m.pos.y, z) || !footing(world, m.pos.x, m.pos.y, m.pos.z);

// Slide one animal by (dx, dz) if walls, fences and firm ground allow. Returns whether it all went.
function shove(world, m, dx, dz) {
  const p = m.pos, free = (x, z) => !boxCollides(world, x, p.y, z, m.hw, m.h, m.passGate) && safe(world, m, x, z);
  if (free(p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; return true; }
  if (Math.abs(dx) > 1e-4 && free(p.x + dx, p.z)) p.x += dx;
  else if (Math.abs(dz) > 1e-4 && free(p.x, p.z + dz)) p.z += dz;
  return false;
}

function knock(m, nx, nz, speed) {
  m.bounce = { x: nx * speed, z: nz * speed, left: BOUNCE_SECONDS };
  m.bumpRest = REST;
  if (m.onGround) { m.vel.y = 2.4; m.onGround = false; } // a little hop
  m.goal = m.path = null;
  m.resting = false;
}

function meet(world, a, b, dt) {
  if (a.pos.y >= b.pos.y + b.h || b.pos.y >= a.pos.y + a.h) return false;
  const stuckA = fixed(a), stuckB = fixed(b);
  if (stuckA && stuckB) return false;
  const squeeze = !!(a.herding && b.herding) || a.mother === b || b.mother === a;
  const deep = overlap(a, b, squeeze);
  if (deep <= 0) return false;
  const nx = near.x, nz = near.z, ma = bodyOf(a).mass, mb = bodyOf(b).mass;
  const wa = stuckA ? 0 : stuckB ? 1 : mb / (ma + mb), wb = 1 - wa;
  const closing = (velocity(b, 'x') - velocity(a, 'x')) * nx + (velocity(b, 'z') - velocity(a, 'z')) * nz;

  const push = Math.min(deep, PUSH_RATE * dt);
  // Whoever has their back to a wall stays, and the other gives way instead.
  if (wa && !shove(world, a, nx * push * wa, nz * push * wa) && wb) shove(world, b, -nx * push * wa, -nz * push * wa);
  if (wb && !shove(world, b, -nx * push * wb, -nz * push * wb) && wa) shove(world, a, nx * push * wb, nz * push * wb);

  if (squeeze || closing < BUMP_SPEED || a.bumpRest > 0 || b.bumpRest > 0) return false;
  const speed = Math.min(8, 2.6 + closing * 1.3);
  if (wa) knock(a, nx, nz, Math.min(4.5, speed * wa));
  if (wb) knock(b, -nx, -nz, Math.min(4.5, speed * wb));
  return true;
}

// Once a frame, before the animals take their steps. Reorders the list it is given. Sorting along x keeps a big flock cheap:
// only animals within reach of each other are ever compared. Returns how many pairs bounced.
export function bumpAnimals(world, animals, dt) {
  let bounced = 0;
  for (const m of animals) {
    if (m.bumpRest > 0) m.bumpRest -= dt;
    if (m.bounce && ((m.bounce.left -= dt) <= 0 || fixed(m))) m.bounce = null;
  }
  animals.sort((a, b) => a.pos.x - b.pos.x);
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i];
    for (let j = i + 1; j < animals.length; j++) {
      const b = animals[j];
      if (b.pos.x - a.pos.x > REACH * 2) break;
      if (Math.abs(b.pos.z - a.pos.z) < REACH * 2 && meet(world, a, b, dt)) bounced++;
    }
  }
  return bounced;
}

// The speed a bouncing animal is still carried at, easing off to nothing, or null when it is done.
export function stepBounce(world, m, dt) {
  const b = m.bounce;
  if (!b) return null;
  const ease = Math.min(1, b.left / BOUNCE_SECONDS + 0.15), vx = b.x * ease, vz = b.z * ease;
  if (!safe(world, m, m.pos.x + vx * dt + Math.sign(vx) * 0.3, m.pos.z + vz * dt + Math.sign(vz) * 0.3)) {
    m.bounce = null; return null;
  }
  return { x: vx, z: vz };
}
