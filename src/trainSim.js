// Centralized train schedule and articulated rake pose/wheel/rod kinematics.
// Shared across Main Worlds (Victorian 1900, Multiplayer) and Free Play so train movement,
// timetables, and mechanical wheel/rod motion stay in lockstep everywhere.
import { DWELL_T, legTime, runProfile } from './railtime.js';

export const TRAIN_RAKE_LENGTH = 34; // 31.2 to the last wagon centre + 2.65 to its tail

// Deterministic shared-clock timetable along any rail path `path.stationS`.
export function trainScheduleAt(path, now) {
  const stops = path.stationS;
  const legs = stops.slice(1).map((s, i) => ({ s0: stops[i], s1: s, len: s - stops[i], t: legTime(s - stops[i]) }));
  const oneWay = legs.reduce((total, leg) => total + leg.t, stops.length * DWELL_T);
  const dir = Math.floor(now / oneWay) % 2, forward = dir === 0;
  let time = now % oneWay;
  for (let k = 0; k < stops.length; k++) {
    const stop = forward ? k : stops.length - 1 - k;
    if (time < DWELL_T) return { s: stops[stop], dir, moving: false, speed: 0, end: k === stops.length - 1 };
    time -= DWELL_T;
    if (k === stops.length - 1) break;
    const leg = legs[forward ? k : legs.length - 1 - k];
    if (time < leg.t) {
      const run = runProfile(leg.len, time);
      return { s: forward ? leg.s0 + run.dist : leg.s1 - run.dist, dir, moving: true, speed: run.v, end: false };
    }
    time -= leg.t;
  }
  return { s: stops[0], dir: 0, moving: false, speed: 0, end: false };
}

// Pose every articulated body (loco, tender, carriages) along `path`, spinning spoked drivers
// and animating coupling rods at the train's true speed.
export function poseTrainRake(train, geo, path, state, dt, scene = null) {
  if (!train || state.s == null) return null;
  const forward = (state.dir === 0 ? 1 : -1) * (state.end ? -1 : 1);
  const lead = Math.max(TRAIN_RAKE_LENGTH, Math.min(path.length - TRAIN_RAKE_LENGTH, state.s));
  let headPose = null;
  for (const part of train.parts) {
    const p = geo.samplePosOn(path, lead + part.offset * forward);
    if (scene && !part.group.parent) scene.add(part.group);
    part.group.visible = true;
    part.group.position.set(p.x, (p.sdeck ?? p.deck) + 1, p.z);
    part.group.rotation.order = 'YXZ';
    const tx = p.stx ?? p.tx, tz = p.stz ?? p.tz;
    part.group.rotation.set(-Math.atan((p.sgrade ?? p.grade) * forward), Math.atan2(tx * forward, tz * forward), 0);
    if (state.moving) {
      for (const wheel of part.wheels || []) wheel.rotateZ(state.speed * dt / (wheel.userData.r || 0.62));
    }
    if (!headPose) headPose = p;
  }
  if (state.moving && train.loco?.rods) {
    train.rodPhase = (train.rodPhase || 0) + state.speed * dt / 0.62;
    train.loco.rods.forEach((rod, i) => {
      const phase = train.rodPhase + i * Math.PI / 2;
      rod.position.y = 0.62 + Math.sin(phase) * 0.32;
      rod.position.z = 0.2 + Math.cos(phase) * 0.32;
    });
  }
  return headPose;
}
