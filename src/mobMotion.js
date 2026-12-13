// Centralized mob & NPC locomotion, smooth 1-block climbing, and 3D obstacle avoidance.
// Shared across ALL worlds (Victorian 1900, Viking 900 AD, Multiplayer, and Free Play)
// so every movement or navigation improvement applies everywhere automatically.
import { B, isSolid, isNaturalGround } from './defs.js';
import { moveEntity, boxCollides } from './physics.js';

export const MOB_GRAVITY = 26;

// Built stock barriers that penned livestock (sheep, cows, ponies, dogs) must NOT climb over,
// so farm folds, fences, gates, and drystone walls continue to hold animals.
export const ANIMAL_BARRIERS = new Set([B.FENCE, B.GATE, B.COBBLE]);
export function isAnimalBarrier(id) { return ANIMAL_BARRIERS.has(id); }

// Can this mob smoothly step up onto a 1-block rise made of `blockId`?
// - Animals climb any solid single block EXCEPT stock barriers (fences, gates, drystone cobble).
// - Idle NPCs (climbBuilt=false) climb natural terrain (grass, dirt, stone, sand, gravel...) and
//   skirt built walls/planks so they walk AROUND cottages instead of scaling roofs.
// - Road/rail/town-stroll NPCs (climbBuilt=true) also mount built decks, kerbs, and platforms.
export function canStepUpBlock(blockId, { isAnimal = false, climbBuilt = false } = {}) {
  if (!isSolid(blockId)) return false;
  if (isAnimal) return !isAnimalBarrier(blockId);
  return climbBuilt || isNaturalGround(blockId);
}

// Find the solid block at foot height that stopped a mob moving along unit vector (ux, uz).
// Samples the leading AABB edge in ALL 4 cardinal & diagonal directions (fixing the old
// Math.round() bug that missed blocks when walking in -X or -Z).
function findBlockedStepBlock(world, mob, preX, preZ, ux, uz, reach) {
  const footY = Math.floor(mob.pos.y + 0.05);
  const hw = mob.hw || 0.3;
  const probe = hw + reach;
  const pg = !!mob.passGate;
  const candidates = [
    [Math.floor(mob.pos.x + ux * probe), Math.floor(mob.pos.z + uz * probe)],
    [Math.floor(preX + ux * probe), Math.floor(preZ + uz * probe)],
    [Math.floor(mob.pos.x + ux * probe), Math.floor(mob.pos.z)],
    [Math.floor(mob.pos.x), Math.floor(mob.pos.z + uz * probe)],
  ];
  for (const [bx, bz] of candidates) {
    const id = world.getBlock(bx, footY, bz);
    if (isSolid(id) && !(pg && id === B.GATE)) return id;
  }
  return B.AIR;
}

// Smoothly step a grounded mob up a single climbable block without ballistic hopping or slipping off.
// Restores horizontal velocity and advances far enough onto the block edge so wide animals stay up.
export function stepUpOneBlock(world, mob, preX, preZ, vx, vz, dt, opts = {}) {
  if (!mob.hitWall || !mob.onGround) return false;
  const spd = Math.hypot(vx, vz);
  if (spd < 0.05) return false;
  const ux = vx / spd, uz = vz / spd;
  const hw = mob.hw || 0.3, h = mob.h || 1.7, pg = !!mob.passGate;
  const reach = Math.max(0.16, spd * dt + 0.04);

  const stepBlk = findBlockedStepBlock(world, mob, preX, preZ, ux, uz, reach);
  if (stepBlk === B.AIR || !canStepUpBlock(stepBlk, opts)) return false;

  const ty = Math.floor(mob.pos.y + 0.05) + 1.001;
  // Require overhead headroom before lifting so mobs don't clip into low eaves or ceilings.
  if (boxCollides(world, mob.pos.x, ty, mob.pos.z, hw, h, pg)) return false;

  // Advance enough onto the new step so wide animals (hw 0.35..0.55) don't slip right back off.
  const fullDist = Math.max(spd * dt + 0.04, 0.16);
  const tryDists = [fullDist, Math.max(spd * dt, 0.06)];
  for (const dist of tryDists) {
    const tx = preX + ux * dist;
    const tz = preZ + uz * dist;
    if (!boxCollides(world, tx, ty, tz, hw, h, pg)) {
      mob.pos.x = tx;
      mob.pos.z = tz;
      mob.pos.y = ty;
      mob.vel.x = vx;
      mob.vel.z = vz;
      mob.vel.y = 0;
      mob.onGround = true;
      mob.hitWall = false;
      return true;
    }
  }
  return false;
}

// Find any solid block intersecting a mob's foot-level AABB at (x, y, z).
function blockingFootBlock(world, x, y, z, hw, pg) {
  const by = Math.floor(y);
  const bx0 = Math.floor(x - hw), bx1 = Math.floor(x + hw);
  const bz0 = Math.floor(z - hw), bz1 = Math.floor(z + hw);
  // Check centre column first for the common case.
  const mid = world.getBlock(Math.floor(x), by, Math.floor(z));
  if (isSolid(mid) && !(pg && mid === B.GATE)) return mid;
  for (let bx = bx0; bx <= bx1; bx++) {
    for (let bz = bz0; bz <= bz1; bz++) {
      const id = world.getBlock(bx, by, bz);
      if (isSolid(id) && !(pg && id === B.GATE)) return id;
    }
  }
  return B.AIR;
}

// Check whether walking along `heading` (radians, atan2(dx, dz)) is clear of 2+-block walls,
// non-climbable buildings, stock barriers, water hazards, and sheer drops at multiple look-aheads.
export function isHeadingWalkable(world, mob, heading, opts = {}) {
  const {
    isAnimal = false,
    climbBuilt = false,
    ford = false,
    allowWater = false,
    maxDrop = 2.5,
    probes = [0.38, 0.85, 1.55],
    hwPad = 0.06,
  } = opts;

  const fx = Math.sin(heading), fz = Math.cos(heading);
  const hw = (mob.hw || (isAnimal ? 0.4 : 0.3)) + hwPad;
  const h = mob.h || (isAnimal ? 1.1 : 1.7);
  const pg = mob.passGate !== undefined ? !!mob.passGate : !isAnimal;
  const dropLimit = ford ? 4 : Math.ceil(maxDrop);
  let curY = Math.floor(mob.pos.y + 0.05) + 0.001;

  for (let i = 0; i < probes.length; i++) {
    const d = probes[i];
    const lx = mob.pos.x + fx * d;
    const lz = mob.pos.z + fz * d;
    if (typeof world.isLoaded === 'function' && !world.isLoaded(lx, lz)) return false;

    const bx = Math.floor(lx), bz = Math.floor(lz);
    const baseY = Math.floor(curY);

    // Avoid open water / bog unless fording (bridges above water hit solid planks first and pass).
    if (!ford && !allowWater) {
      for (let y = baseY + 1; y >= baseY - 6 && y >= 0; y--) {
        const b = world.getBlock(bx, y, bz);
        if (b === B.AIR) continue;
        if (b === B.WATER || b === B.BOG) return false;
        break;
      }
    }

    if (!boxCollides(world, lx, curY, lz, hw, h, pg)) {
      // Level space is clear — verify there's walkable ground within dropLimit (not a cliff/crater).
      let landedY = null;
      for (let k = 1; k <= dropLimit; k++) {
        const by = baseY - k;
        if (by < 0) break;
        const b = world.getBlock(bx, by, bz);
        if (b === B.WATER || b === B.BOG) {
          if (ford || allowWater) { landedY = by + 1.001; break; }
          return false;
        }
        if (isSolid(b) && !(pg && b === B.GATE)) {
          landedY = by + 1.001;
          break;
        }
      }
      if (landedY == null) return false;
      curY = landedY;
    } else {
      // Blocked at foot level — allow ONLY if it is a legal 1-block climbable step with clear headroom.
      const blk = blockingFootBlock(world, lx, curY, lz, hw, pg);
      if (blk === B.AIR || !canStepUpBlock(blk, { isAnimal, climbBuilt })) return false;
      if (i === 0 && boxCollides(world, mob.pos.x, curY + 1.0, mob.pos.z, hw, h, pg)) return false;
      if (boxCollides(world, lx, curY + 1.0, lz, hw, h, pg)) return false;
      curY += 1.0;
    }
  }
  return true;
}

// Persistent wall-hug obstacle steering.
// Remembers which side (`mob._detourSign`) a mob chose to skirt a wide building or wall so it
// glides smoothly around corners instead of oscillating or walking head-first into building walls.
export function steerAroundObstacles(world, mob, goalHeading, opts = {}) {
  const dt = opts.dt || 0.05;
  mob._detourHold = Math.max(0, (mob._detourHold || 0) - dt);

  // If the direct goal line is clear (with extra corner clearance while detouring), go straight.
  const directPad = mob._detourHold > 0 ? 0.14 : 0.08;
  if (isHeadingWalkable(world, mob, goalHeading, { ...opts, hwPad: directPad })) {
    if (mob._detourHold <= 0) mob._detourSign = 0;
    return { heading: goalHeading, blocked: false, detour: false };
  }

  const angles = [0.42, 0.85, 1.32, 1.82, 2.35, 2.85];
  const preferred = mob._detourSign || 0;
  const detourOpts = { ...opts, hwPad: opts.hwPad ?? 0.08 };

  if (preferred) {
    // Keep committing around the same side of the wall until we clear the corner or hit a dead end.
    for (const a of angles) {
      const h = goalHeading + preferred * a;
      if (isHeadingWalkable(world, mob, h, detourOpts)) {
        mob._detourHold = 1.6;
        return { heading: h, blocked: false, detour: true };
      }
    }
    // Committed side is dead-ended -> flip side cleanly.
    const other = -preferred;
    for (const a of angles) {
      const h = goalHeading + other * a;
      if (isHeadingWalkable(world, mob, h, detourOpts)) {
        mob._detourSign = other;
        mob._detourHold = 1.8;
        return { heading: h, blocked: false, detour: true };
      }
    }
  } else {
    // Fresh obstacle: choose the side that opens at the shallowest angle, tie-breaking consistently.
    const bias = (((mob.id ? String(mob.id).charCodeAt(0) : Math.floor((mob.pos.x + mob.pos.z) * 7)) & 1) ? 1 : -1);
    for (const a of angles) {
      for (const s of [bias, -bias]) {
        const h = goalHeading + s * a;
        if (isHeadingWalkable(world, mob, h, detourOpts)) {
          mob._detourSign = s;
          mob._detourHold = 1.8;
          return { heading: h, blocked: false, detour: true };
        }
      }
    }
  }

  // Completely boxed in (e.g. narrow pit or closed pen) — never ram head-first into a wall.
  return { heading: null, blocked: true, detour: true };
}

// Drive any grounded mob (villager, streamed NPC, Free Play resident, or land animal) one physics
// tick through real AABB collision, gravity, smooth 1-block step-up, water wading/haul-out, and
// stuck tracking.
export function stepGroundedMob(world, mob, vx, vz, dt, opts = {}) {
  const {
    isAnimal = false,
    climbBuilt = false,
    gravity = MOB_GRAVITY,
    waterWading = !isAnimal,
    allowWaterExit = !isAnimal,
    updateYaw = true,
    snapGround = true,
  } = opts;

  if (typeof world.isLoaded === 'function' && !world.isLoaded(mob.pos.x, mob.pos.z)) {
    if (updateYaw && (vx || vz)) mob.yaw = Math.atan2(vx, vz);
    return { moved: 0, stepped: false };
  }
  if (!mob.vel) mob.vel = { x: 0, y: 0, z: 0 };
  if (mob.hw == null) mob.hw = isAnimal ? 0.4 : 0.3;
  if (mob.h == null) mob.h = isAnimal ? 1.1 : 1.7;
  if (mob.passGate === undefined) mob.passGate = !isAnimal;

  const px = mob.pos.x, pz = mob.pos.z;
  mob.vel.x = vx;
  mob.vel.z = vz;

  const feetBlock = world.getBlock(Math.floor(mob.pos.x), Math.floor(mob.pos.y + 0.15), Math.floor(mob.pos.z));
  const roundWater = world.getBlock(Math.round(mob.pos.x), Math.floor(mob.pos.y), Math.round(mob.pos.z)) === B.WATER;
  const inWater = feetBlock === B.WATER || roundWater;
  const inLiq = inWater || feetBlock === B.BOG;

  if (inWater) mob._waterGrace = 0.35;
  else mob._waterGrace = Math.max(0, (mob._waterGrace || 0) - dt);

  if (allowWaterExit && (vx || vz) && mob.hitWall && mob._waterGrace > 0) {
    mob.vel.y = Math.max(mob.vel.y, 7.8);
    mob.onGround = false;
  }

  if (isAnimal && inLiq) {
    mob.vel.y += (2.5 - mob.vel.y) * Math.min(1, 4 * dt);
  } else {
    mob.vel.y -= gravity * dt;
    mob.vel.y = Math.max(mob.vel.y, -50);
  }

  moveEntity(world, mob, dt);

  let stepped = false;
  if ((vx || vz) && mob.hitWall && mob.onGround && (!allowWaterExit || mob._waterGrace <= 0)) {
    stepped = stepUpOneBlock(world, mob, px, pz, vx, vz, dt, { isAnimal, climbBuilt });
  }

  if (waterWading && mob.vel.y <= 0) {
    const rx = Math.round(mob.pos.x), rz = Math.round(mob.pos.z);
    if (world.getBlock(rx, Math.floor(mob.pos.y), rz) === B.WATER) {
      let top = Math.floor(mob.pos.y);
      while (world.getBlock(rx, top + 1, rz) === B.WATER) top++;
      const surf = top + 1;
      if (mob.pos.y < surf - 0.35) {
        mob.pos.y = surf - 0.35;
        mob.vel.y = 0;
        mob.onGround = true;
      }
    }
  }

  if (snapGround && mob.onGround) {
    const ry = Math.round(mob.pos.y);
    if (Math.abs(mob.pos.y - ry) < 0.0025 && !boxCollides(world, mob.pos.x, ry, mob.pos.z, mob.hw, mob.h, mob.passGate)) {
      mob.pos.y = ry;
    }
  }

  const moved = Math.hypot(mob.pos.x - px, mob.pos.z - pz);
  if (updateYaw && (vx || vz)) mob.yaw = Math.atan2(vx, vz);
  if ((vx || vz) && moved < 0.02) mob._stuckT = (mob._stuckT || 0) + dt;
  else mob._stuckT = 0;
  return { moved, stepped };
}
