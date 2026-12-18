import { B, HEIGHT, isSolid } from '../defs.js';

const UNSAFE = new Set([B.LEAVES, B.MONKEY_LEAVES, B.ORCHARD_LEAVES, B.LOG, B.FENCE, B.GATE, B.THATCH, 221]);

function canStandAt(world, ix, y, iz) {
  if (y < 2 || y > HEIGHT - 3 || !world.isLoaded(ix, iz)) return false;
  const floor = world.getBlock(ix, y - 1, iz);
  if (!isSolid(floor) || floor === B.WATER || floor === B.BOG || UNSAFE.has(floor)) return false;
  const a1 = world.getBlock(ix, y, iz);
  const a2 = world.getBlock(ix, y + 1, iz);
  return !isSolid(a1) && a1 !== B.WATER && a1 !== B.BOG
    && !isSolid(a2) && a2 !== B.WATER && a2 !== B.BOG;
}

// Scan the edited column from sky to bedrock (used for open-air outdoor wandering).
export function safeSurface(world, x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  if (!world.isLoaded(ix, iz)) return null;
  for (let y = HEIGHT - 1; y >= 0; y--) {
    const block = world.getBlock(ix, y, iz);
    if (block === B.WATER || block === B.BOG) return null;
    if (!isSolid(block)) continue;
    if (UNSAFE.has(block)) return null;
    for (const dx of [-.42, .42]) for (const dz of [-.42, .42]) {
      const px = Math.floor(x + dx), pz = Math.floor(z + dz);
      if (!world.isLoaded(px, pz)) return null;
      for (let h = 1; h <= 2; h++) {
        const above = world.getBlock(px, y + h, pz);
        if (isSolid(above) || above === B.WATER || above === B.BOG) return null;
      }
    }
    return y + 1;
  }
  return null;
}

// Find an indoor floor inside a house under a roof at (x, z) — never puts folk on the roof!
export function indoorFloorAt(world, x, z, yHint = null) {
  const ix = Math.floor(x), iz = Math.floor(z);
  if (!world.isLoaded(ix, iz)) return null;
  // First check right around the requested height yHint (e.g. exact floor inside a 2-story house)
  if (Number.isFinite(yHint)) {
    const base = Math.round(yHint);
    for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
      if (canStandAt(world, ix, base + dy, iz)) return base + dy;
    }
  }
  // Otherwise search for a real indoor floor underneath a roof (lowest cosy room floor)
  let topSolid = -1;
  for (let y = HEIGHT - 2; y >= 1; y--) {
    if (isSolid(world.getBlock(ix, y, iz))) { topSolid = y; break; }
  }
  if (topSolid >= 5) {
    for (let y = Math.max(2, topSolid - 12); y <= topSolid - 2; y++) {
      if (canStandAt(world, ix, y, iz)) return y;
    }
  }
  return null;
}

// Choose the best spawn spot for a villager's home: prefers indoor floor at home.y (or nearby room),
// falling back to outdoor safe ground only if there's no indoor floor.
export function spawnSpotForNpc(world, site) {
  const x = site.x, z = site.z, yHint = site.y;
  const direct = indoorFloorAt(world, x, z, yHint);
  if (direct != null) return { x: Math.floor(x) + 0.5, y: direct, z: Math.floor(z) + 0.5 };
  for (let r = 1; r <= 5; r++) {
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      const px = Math.floor(x + Math.cos(ang) * r) + 0.5;
      const pz = Math.floor(z + Math.sin(ang) * r) + 0.5;
      const fy = indoorFloorAt(world, px, pz, yHint);
      if (fy != null) return { x: px, y: fy, z: pz };
    }
  }
  return nearbySurface(world, x, z);
}

export function nearbySurface(world, x, z, maxRadius = 8) {
  for (let radius = 0; radius <= maxRadius; radius += 2) {
    const steps = radius ? 12 : 1;
    for (let i = 0; i < steps; i++) {
      const angle = i / steps * Math.PI * 2;
      const px = Math.floor(x + Math.cos(angle) * radius) + .5;
      const pz = Math.floor(z + Math.sin(angle) * radius) + .5;
      const y = safeSurface(world, px, pz);
      if (y != null) return { x: px, y, z: pz };
    }
  }
  return null;
}
