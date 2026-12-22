// Free Play trains — delegates schedule & wheel/rod kinematics to centralized src/trainSim.js.
import { collideTrain } from '../trainCollision.js';
import { buildTrain } from '../train.js';
import { trainScheduleAt, poseTrainRake, TRAIN_RAKE_LENGTH } from '../trainSim.js';
import { isWithinMeshedView } from '../environmentFrame.js';
import { trackSupported } from './scenery-support.js';

export const scheduleAt = trainScheduleAt;

// The whole articulated rake must stand on track. A blast also suspends its route,
// including offscreen, so reconnecting cannot teleport a train across a missing bridge.
export function safeTrainBerth(world, path) {
  const gap = path.pts.find(p => !trackSupported(world, p.x, p.z, p.deck));
  if (!gap) return { blocked: false, s: null };
  for (let s = gap.s - 8; s >= TRAIN_RAKE_LENGTH; s -= 8) {
    let safe = true;
    for (let offset = 0; offset <= TRAIN_RAKE_LENGTH; offset += 2) {
      const p = world.gen.geo.samplePosOn(path, s - offset);
      if (!trackSupported(world, p.x, p.z, p.deck)) { safe = false; break; }
    }
    if (safe) return { blocked: true, s };
  }
  return { blocked: true, s: null };
}

export class FreeplayTrains {
  constructor(game, now = () => Date.now() / 1000) {
    this.game = game; this.now = now; this.revision = -1;
    this.routes = game.world.gen.geo.railPaths().filter(route => route.kind !== 'freight')
      .map(route => ({ ...route, train: null, berth: { blocked: false, s: null } }));
  }

  update(dt) {
    const { world, player, scene } = this.game, geo = world.gen.geo;
    if (this.revision !== world.revision) {
      this.revision = world.revision;
      for (const route of this.routes) route.berth = safeTrainBerth(world, route.path);
    }
    for (const route of this.routes) {
      const { path, berth } = route;
      const scheduled = trainScheduleAt(path, this.now());
      const state = berth.blocked ? { s: berth.s, dir: 0, speed: 0, moving: false, end: false } : scheduled;
      if (state.s === null) { this.hide(route); continue; }
      const lead = Math.max(TRAIN_RAKE_LENGTH, Math.min(path.length - TRAIN_RAKE_LENGTH, state.s));
      const position = geo.samplePosOn(path, lead);
      if (!isWithinMeshedView(world, position.x, position.z, player.pos, 16)) {
        this.hide(route); continue;
      }
      if (!route.train) {
        route.train = buildTrain();
        for (const part of route.train.parts) part.group.traverse(object => { if (object.isLight) object.visible = false; });
      }
      poseTrainRake(route.train, geo, path, state, dt, scene);
      if (!this.game.vehicles?.driving && !this.game.paused && this.game.ready) {
        collideTrain(world, player, this.game._prevPos, route.train);
      }
    }
  }

  hide(route) { for (const part of route.train?.parts || []) part.group.visible = false; }

  dispose() {
    const geometries = new Set(), materials = new Set();
    for (const route of this.routes) for (const part of route.train?.parts || []) {
      part.group.removeFromParent();
      part.group.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material) materials.add(material);
        }
      });
    }
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
  }
}
