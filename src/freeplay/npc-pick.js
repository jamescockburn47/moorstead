// 3D NPC ray-picking and flying-friendly nearest-talkable targeting for Free Play.
import { npcRoleById } from './npc-catalogue.js';

// Intersect a camera ray (origin + unit dir) against active talkable town folk.
// Allows players to directly click/right-click an NPC to start talking, even while hovering.
export function pickNpc(members, origin, dir, maxDist = 16) {
  if (!origin || !dir) return null;
  let best = null, bestT = Infinity;
  for (const m of members) {
    if (!m.rig || !m.pos || m.animal || m.launch) continue;
    const spec = npcRoleById(m.role);
    const cy = m.pos.y + (spec?.mounted ? 1.5 : 0.98);
    const halfH = spec?.mounted ? 1.4 : 1.05;
    const rad = spec?.mounted ? 0.78 : 0.6;
    const vx = m.pos.x - origin.x, vy = cy - origin.y, vz = m.pos.z - origin.z;
    const t = vx * dir.x + vy * dir.y + vz * dir.z;
    if (t < 0.25 || t > maxDist || t >= bestT) continue;
    const px = origin.x + dir.x * t, py = origin.y + dir.y * t, pz = origin.z + dir.z * t;
    if (Math.hypot(px - m.pos.x, pz - m.pos.z) <= rad && Math.abs(py - cy) <= halfH) {
      bestT = t;
      best = m;
    }
  }
  return best;
}

// Find the best nearby talkable NPC — works both on foot AND while flying over town.
export function findNearestTalkable(members, playerPos, camDir = null, maxDist = 16) {
  if (!playerPos) return null;
  const maxDy = Math.max(16, maxDist);
  let best = null, bestScore = Infinity;
  for (const m of members) {
    if (!m.rig || !m.pos || m.animal || m.launch) continue;
    const dx = m.pos.x - playerPos.x;
    const dy = m.pos.y + 1.2 - (playerPos.y + 1.6);
    const dz = m.pos.z - playerPos.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz > maxDist || Math.abs(dy) > maxDy) continue;
    let score = Math.hypot(horiz, dy * 0.45);
    if (camDir) {
      const len = Math.max(0.01, Math.hypot(dx, dy, dz));
      const dot = (dx * camDir.x + dy * (camDir.y || 0) + dz * camDir.z) / len;
      if (dot > 0.35) score *= (1.12 - dot * 0.55); // favour NPCs the player is looking toward
    }
    if (score < bestScore) { bestScore = score; best = m; }
  }
  return best;
}
