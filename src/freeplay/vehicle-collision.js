// Solid player <-> vehicle collision & moving-platform/elevator riding for Free Play.
// Transforms the player into each nearby vehicle's local block grid so rotated cars,
// planes, submarines, and player-built elevators all have exact per-block solid collision.
import { isSolid } from '../defs.js';
import { vehicleAABB } from './vehicle-motion.js';

const FLOOR_SNAP_MARGIN = 0.45;
const SUPPORT_EPS = 0.08;
const EPS = 1e-5;

export function worldToVehicleLocal(pose, wx, wy, wz) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const dx = wx - (pose.x + 0.5), dz = wz - (pose.z + 0.5);
  return {
    x: dx * c + dz * s,
    y: wy - pose.y,
    z: -dx * s + dz * c,
  };
}

export function vehicleLocalToWorld(pose, lx, ly, lz) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  return {
    x: pose.x + 0.5 + lx * c - lz * s,
    y: pose.y + ly,
    z: pose.z + 0.5 + lx * s + lz * c,
  };
}

function broadphaseOverlap(body, pose, pos, hw, h, margin = 0.6) {
  const box = vehicleAABB(body, pose);
  return pos.x + hw >= box.min[0] - margin && pos.x - hw <= box.max[0] + margin
    && pos.z + hw >= box.min[2] - margin && pos.z - hw <= box.max[2] + margin
    && pos.y + h >= box.min[1] - margin && pos.y <= box.max[1] + margin;
}

export function carryPlayerOnVehicle(player, vehicles, prevPoses) {
  const id = player?._ridingVehicleId;
  if (!id || !vehicles || !prevPoses) return false;
  const v = vehicles.get(id);
  const prev = prevPoses.get(id);
  if (!v || !prev) { player._ridingVehicleId = null; return false; }
  const dx = v.pose.x - prev.x, dy = v.pose.y - prev.y, dz = v.pose.z - prev.z;
  const dyaw = Math.atan2(Math.sin(v.pose.yaw - prev.yaw), Math.cos(v.pose.yaw - prev.yaw));
  if (Math.abs(dx) < EPS && Math.abs(dy) < EPS && Math.abs(dz) < EPS && Math.abs(dyaw) < EPS) return false;
  if (Math.abs(dyaw) > EPS) {
    const local = worldToVehicleLocal(prev, player.pos.x, player.pos.y, player.pos.z);
    const next = vehicleLocalToWorld(v.pose, local.x, local.y, local.z);
    player.pos.x = next.x; player.pos.y = next.y; player.pos.z = next.z;
    player.yaw = Math.atan2(Math.sin(player.yaw - dyaw), Math.cos(player.yaw - dyaw));
  } else {
    player.pos.x += dx; player.pos.y += dy; player.pos.z += dz;
  }
  return true;
}

export function resolvePlayerVehicleCollisions(player, vehicles, bodies, prevPos = null, solidCheck = isSolid) {
  if (!player?.pos || !vehicles?.size || !bodies?.size) {
    if (player) player._ridingVehicleId = null;
    return { hit: false, standingOn: null };
  }
  const hw = Number.isFinite(player.hw) ? player.hw : 0.3;
  const h = Number.isFinite(player.h) ? player.h : 1.8;
  const prev = prevPos || player.pos;
  let hitAny = false;
  let standingOn = null;

  for (const [id, v] of vehicles) {
    const body = bodies.get(id);
    if (!body?.cells?.length || !v?.pose) continue;
    if (!broadphaseOverlap(body, v.pose, player.pos, hw, h, 0.7)) continue;

    const lPrev = worldToVehicleLocal(v.pose, prev.x, prev.y, prev.z);
    const local = worldToVehicleLocal(v.pose, player.pos.x, player.pos.y, player.pos.z);
    let moved = false;

    for (let pass = 0; pass < 2; pass++) {
      let bestPush = null;
      let bestPen = Infinity;

      for (const cell of body.cells) {
        const [cx, cy, cz, blockId] = cell;
        if (!solidCheck(blockId)) continue;
        const minX = cx - 0.5, maxX = cx + 0.5;
        const minY = cy, maxY = cy + 1;
        const minZ = cz - 0.5, maxZ = cz + 0.5;

        if (local.x + hw <= minX + EPS || local.x - hw >= maxX - EPS) continue;
        if (local.z + hw <= minZ + EPS || local.z - hw >= maxZ - EPS) continue;

        // Track gentle standing contact when already resting right on top of a floor block
        if (local.y >= maxY - EPS && local.y <= maxY + SUPPORT_EPS && player.vel.y <= 0.1) {
          standingOn = id;
          player.onGround = true;
          continue;
        }

        if (local.y + h <= minY + EPS || local.y >= maxY - EPS) continue;

        const penTop = maxY - local.y;
        const penBot = (local.y + h) - minY;
        const penMinX = (local.x + hw) - minX;
        const penMaxX = maxX - (local.x - hw);
        const penMinZ = (local.z + hw) - minZ;
        const penMaxZ = maxZ - (local.z - hw);

        const wasAbove = lPrev.y >= maxY - FLOOR_SNAP_MARGIN;
        const wasBelow = lPrev.y + h <= minY + FLOOR_SNAP_MARGIN;

        let push = null;
        if (wasAbove && player.vel.y <= 1.2 && penTop <= 1.25) {
          push = { axis: 'y', val: maxY, kind: 'top', pen: penTop };
        } else if (wasBelow && player.vel.y >= -0.5 && penBot <= 1.0) {
          push = { axis: 'y', val: minY - h, kind: 'bot', pen: penBot };
        } else {
          const choices = [
            { axis: 'x', val: minX - hw, kind: 'side', pen: penMinX },
            { axis: 'x', val: maxX + hw, kind: 'side', pen: penMaxX },
            { axis: 'z', val: minZ - hw, kind: 'side', pen: penMinZ },
            { axis: 'z', val: maxZ + hw, kind: 'side', pen: penMaxZ },
            { axis: 'y', val: maxY, kind: 'top', pen: penTop },
            { axis: 'y', val: minY - h, kind: 'bot', pen: penBot },
          ];
          choices.sort((a, b) => a.pen - b.pen);
          push = choices[0];
        }

        if (push && (push.kind === 'top' && bestPush?.kind !== 'top'
          || (push.kind === bestPush?.kind && push.pen < bestPen)
          || !bestPush)) {
          bestPush = push;
          bestPen = push.pen;
        }
      }

      if (!bestPush) break;
      hitAny = true;
      moved = true;
      local[bestPush.axis] = bestPush.val;
      if (bestPush.kind === 'top') {
        player.onGround = true;
        if (player.vel.y < 0) player.vel.y = 0;
        standingOn = id;
      } else if (bestPush.kind === 'bot') {
        if (player.vel.y > 0) player.vel.y = 0;
      } else {
        const c = Math.cos(v.pose.yaw), s = Math.sin(v.pose.yaw);
        let vlx = player.vel.x * c + player.vel.z * s;
        let vlz = -player.vel.x * s + player.vel.z * c;
        if (bestPush.axis === 'x') vlx = 0; else vlz = 0;
        player.vel.x = vlx * c - vlz * s;
        player.vel.z = vlx * s + vlz * c;
      }
    }

    if (moved) {
      const worldPos = vehicleLocalToWorld(v.pose, local.x, local.y, local.z);
      player.pos.x = worldPos.x;
      player.pos.y = worldPos.y;
      player.pos.z = worldPos.z;
    }
  }

  player._ridingVehicleId = standingOn;
  return { hit: hitAny, standingOn };
}
