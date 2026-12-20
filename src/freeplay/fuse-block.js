// Active Fuse block (ID 229): press E while aiming at a Fuse block to send a glowing
// spark pulse through connected Fuse blocks and detonate adjacent TNT barrels (ID 213).
export const FUSE_ID = 229;
export const TNT_ID = 213;
export const FUSE_HOP_SECONDS = 0.08;
export const FUSE_START_DELAY = 0.18;

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const key = (x, y, z) => `${x},${y},${z}`;

export function planFusePulse(world, startX, startY, startZ, maxSteps = 128) {
  if (!world || world.getBlock(startX, startY, startZ) !== FUSE_ID) {
    return { steps: [], tnts: [] };
  }
  const seen = new Set([key(startX, startY, startZ)]);
  const seenTnt = new Set();
  const queue = [{ x: startX, y: startY, z: startZ, dist: 0 }];
  const steps = [];
  const tnts = [];

  while (queue.length && steps.length < maxSteps) {
    const cur = queue.shift();
    const delay = cur.dist * FUSE_HOP_SECONDS;
    steps.push({ x: cur.x, y: cur.y, z: cur.z, delay });
    for (const [dx, dy, dz] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy, nz = cur.z + dz;
      if (ny < 1 || ny > 63) continue;
      const id = world.getBlock(nx, ny, nz);
      const nk = key(nx, ny, nz);
      if (id === TNT_ID && !seenTnt.has(nk)) {
        seenTnt.add(nk);
        tnts.push({ x: nx, y: ny, z: nz, delay: FUSE_START_DELAY + delay + FUSE_HOP_SECONDS });
      } else if (id === FUSE_ID && !seen.has(nk)) {
        seen.add(nk);
        queue.push({ x: nx, y: ny, z: nz, dist: cur.dist + 1 });
      }
    }
  }
  return { steps, tnts };
}

export class FusePulseController {
  constructor(active) {
    this.active = active;
    this.pulses = [];
  }

  trigger(x, y, z) {
    const g = this.active?.game;
    const w = g?.world;
    if (!w || !g.canEdit?.()) return false;
    const plan = planFusePulse(w, x, y, z);
    if (!plan.steps.length) return false;
    g.unlockAudio?.();
    this.active._beep?.(620, 1480, 0.14, 0.08, 'sawtooth');
    for (let i = 0; i < 8; i++) {
      this.active.spawnParticle?.(
        x + 0.5, y + 0.65, z + 0.5,
        (Math.random() - 0.5) * 3.5, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 3.5,
        i % 2 ? 0xffe46b : 0xff7a1a, 0.45, 9,
      );
    }
    this.pulses.push({
      age: 0,
      steps: plan.steps.map(s => ({ ...s, lit: false })),
      tnts: plan.tnts.map(t => ({ ...t, fired: false })),
    });
    g.ui?.message?.(plan.tnts.length
      ? `Fuse lit! Spark racing to ${plan.tnts.length} TNT barrel${plan.tnts.length === 1 ? '' : 's'}…`
      : 'Fuse lit! Place a TNT barrel touching the fuse line.');
    return true;
  }

  update(dt) {
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.age += dt;
      let pending = false;
      for (const s of p.steps) {
        if (s.lit) continue;
        if (p.age >= s.delay) {
          s.lit = true;
          this.active._beep?.(880 + Math.random() * 240, 420, 0.05, 0.04, 'triangle');
          for (let k = 0; k < 6; k++) {
            this.active.spawnParticle?.(
              s.x + 0.5, s.y + 0.85, s.z + 0.5,
              (Math.random() - 0.5) * 2.4, 2 + Math.random() * 2.8, (Math.random() - 0.5) * 2.4,
              k % 2 ? 0xfff08a : 0xff6e1a, 0.42, 8,
            );
          }
        } else {
          pending = true;
        }
      }
      for (const t of p.tnts) {
        if (t.fired) continue;
        if (p.age >= t.delay) {
          t.fired = true;
          if (this.active.game?.world?.getBlock(t.x, t.y, t.z) === TNT_ID) {
            this.active.triggerTNT(t.x, t.y, t.z);
          }
        } else {
          pending = true;
        }
      }
      if (!pending) this.pulses.splice(i, 1);
    }
  }

  clear() {
    this.pulses.length = 0;
  }
}
