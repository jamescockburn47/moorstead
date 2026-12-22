// trainSeats.js — the ONE seat plan for every passenger coach, and who may sit where.
// Seats are in coach-local coordinates and match the benches in train.js buildCarriage
// (three bays at z -2.2/0/2.2, a bench 0.85 either side of each table).
//
//   0..3   coach 1, middle bay: players and the local folk of trainfolk.js
//   4..19  the ends of coach 1 and all of coach 2: roster folk on booked journeys (roster.js)
//
// The two groups never share a seat, so a booked passenger cannot land on a player.
import * as THREE from 'three';

export const SEAT_FLOOR = 1.15;  // carriage carpet: where a passenger's model stands
export const SEAT_EYE = 2.2;     // a seated rider's eye
// Both the rendered coaches and fallback passenger positions use these centres.
export const COACH_BACK = [11.2, 19];

const seat = (coach, x, z, face) => ({ coach, x, z, face });
const pair = (coach, z, face) => [seat(coach, 0.55, z, face), seat(coach, -0.55, z, face)];
// Neighbouring bays sit back to back, so booked folk perch 0.15 toward their table to keep
// a body's width between them.
const bay = (coach, zc) => [...pair(coach, zc - 0.7, 1), ...pair(coach, zc + 0.7, -1)];
export const SEATS = [
  ...pair(0, -0.85, 1), ...pair(0, 0.85, -1),
  ...pair(0, -2.9, 1), ...pair(0, 2.9, -1), // the benches right behind the players stay empty
  ...bay(1, 0), ...bay(1, -2.2), ...bay(1, 2.2),
];
export const MIDDLE_BAY = [0, 1, 2, 3];
export const BOOKED_SEATS = SEATS.map((_, i) => i).filter(i => i > 3);

// First free seat, trying `preferred` first and then walking round. null when full.
export function freeSeat(seats, taken, preferred = seats[0]) {
  const start = Math.max(0, seats.indexOf(preferred));
  for (let k = 0; k < seats.length; k++) {
    const i = seats[(start + k) % seats.length];
    if (!taken.has(i)) return i;
  }
  return null;
}

// Metres behind the loco lead: the fallback while a coach isn't in the scene.
export function seatBack(i) { return COACH_BACK[SEATS[i].coach] - SEATS[i].z; }

const _v = new THREE.Vector3();
// World position from the coach's REAL pose, so the seat stays fixed to its bench through
// curves, gradients and a turn at the terminus. `yaw` faces the way the bench faces.
export function seatWorld(coachGroup, i, height = SEAT_FLOOR) {
  const s = SEATS[i];
  _v.set(s.x, height, s.z).applyQuaternion(coachGroup.quaternion).add(coachGroup.position);
  return { x: _v.x, y: _v.y, z: _v.z, yaw: coachGroup.rotation.y + (s.face > 0 ? 0 : Math.PI) };
}

// Last line of defence. Other players' positions arrive over the network a few times a
// second, so on a moving train they trail their seats and can drift through a rider's eye.
// Returns the model groups the eye is inside; the caller skips drawing them that frame.
export function bodiesAtEye(eye, mobs, radius = 0.62) {
  const out = [];
  for (const m of mobs) {
    const g = m.model && m.model.group;
    if (!g || !g.visible) continue;
    const dy = eye.y - g.position.y;
    if (dy > -0.2 && dy < 2.3 && Math.hypot(eye.x - g.position.x, eye.z - g.position.z) < radius) out.push(g);
  }
  return out;
}
