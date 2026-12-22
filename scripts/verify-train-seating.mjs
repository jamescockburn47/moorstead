// Nobody shares a seat, and a rider's eye is never inside a body:
//   node scripts/verify-train-seating.mjs
// Uses the real carriage, the real Christmas passengers and the real main.js seat methods.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildTrain, partOnTrack } from '../src/train.js';
import { dressLiveChristmasCarriage } from '../src/christmasExpress.js';
import { SEATS, MIDDLE_BAY, BOOKED_SEATS, SEAT_EYE, freeSeat, seatWorld, bodiesAtEye } from '../src/trainSeats.js';
import { RosterClient, rideSlot } from '../src/roster.js';

// ---- the plan ----
assert.equal(BOOKED_SEATS.length, 16);
assert.equal(new Set([...MIDDLE_BAY, ...BOOKED_SEATS]).size, SEATS.length, 'players and booked folk never share a seat');
SEATS.forEach((a, i) => SEATS.forEach((b, j) => {
  if (i === j || a.coach !== b.coach) return;
  const gap = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(gap > (MIDDLE_BAY.includes(i) ? 1 : 0.79), 'seats keep a body apart: ' + gap);
}));
assert.equal(freeSeat(MIDDLE_BAY, new Set([1, 2]), 1), 3);
assert.equal(freeSeat(MIDDLE_BAY, new Set(MIDDLE_BAY), 1), null);

const train = buildTrain();
assert.equal(train.coaches.length, 2);
for (let i=1;i<train.parts.length;i++) {
  const a=train.parts[i-1], b=train.parts[i];
  assert.ok(a.offset-b.offset >= (a.length+b.length)/2, 'adjacent bodies must not overlap');
}
for (const part of train.parts.slice(4)) {
  assert.ok(!partOnTrack(part,22.4+part.offset,500));
  assert.ok(!partOnTrack(part,500-22.4-part.offset,500));
  assert.ok(partOnTrack(part,200+part.offset,500));
}
for (const a of SEATS) for (const b of SEATS) if (a.coach!==b.coach) {
  const z=s=>train.parts.find(p=>p.group===train.coaches[s.coach].group).offset+s.z;
  assert.ok(Math.hypot(a.x-b.x,z(a)-z(b))>.8,'end seats on neighbouring coaches must stay separate');
}
assert.deepEqual(train.seat.toArray(), [SEATS[0].x, SEAT_EYE, SEATS[0].z]);
// every seat has a cushion beneath it and room above
const ray = new THREE.Raycaster();
for (const s of SEATS) {
  const g = train.coaches[s.coach].group; g.updateMatrixWorld(true);
  ray.set(new THREE.Vector3(s.x, SEAT_EYE, s.z), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(g, true)[0];
  assert.ok(hit && Math.abs(hit.point.y - 1.58) < 0.02, 'seat sits on a bench cushion');
}

// ---- the Express: the eye against every visible mesh of every passenger ----
const car = train.carriage.group;
const plain = new Set(car.children);
dressLiveChristmasCarriage(car);
const cast = car.children.filter(o => !plain.has(o) && o.isGroup && Math.abs(o.position.y - 1.15) < 0.01);
assert.equal(cast.length, 3);
for (const yaw of [0, 1.1, Math.PI, -2.4]) for (const pitch of [0, 0.06, -0.06]) {
  car.rotation.order = 'YXZ'; car.rotation.set(pitch, yaw, 0); car.position.set(812, 41, -377);
  car.updateMatrixWorld(true);
  const eye = seatWorld(car, 0, SEAT_EYE), at = new THREE.Vector3(eye.x, eye.y, eye.z);
  assert.ok(car.worldToLocal(at.clone()).distanceTo(train.seat) < 1e-6, 'the eye stays in its seat whatever the coach does');
  for (const body of cast) body.traverse(o => {
    if (!o.isMesh) return;
    assert.ok(new THREE.Box3().setFromObject(o).distanceToPoint(at) > 0.5, 'no head, hat or sleeve near the eye');
  });
}

// ---- main.js: run the actual methods, headless ----
const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const method = name => {
  const from = src.search(new RegExp('^  ' + name + '\\(.*\\) \\{$', 'm'));
  assert.ok(from > 0, name + ' exists');
  return src.slice(from, src.indexOf('\n  }\n', from) + 4);
};
const names = ['trainSeatWorld', 'mySeat', 'seatsOfOthers', 'claimSeat', 'freeFolkSeat', 'removeTrainMob', 'seatTrainFolk', 'boardTrainFolk'];
const Harness = new Function('MIDDLE_BAY', 'freeSeat', 'seatWorld', 'boardingFolk', 'npc',
  `return class { ${names.map(method).join('\n')} }`)(MIDDLE_BAY, freeSeat, seatWorld,
  () => ({ name: 'Tom', canned: [] }), { FALLBACK_ROSTER: [] });
const scene = new THREE.Scene(); scene.add(car);
const game = (pid, extra = {}) => Object.assign(new Harness(), {
  train, scene, trainFolk: [], playerSeat: null, state: 'playing', devicePid: () => pid,
  world: { gen: { geo: { railway: () => [{ name: 'A' }, { name: 'B' }] } } },
  entities: { mobs: [], spawnVillager(id, name, x, y, z) {
    const mob = { pos: { x, y, z }, chatLog: [], model: { group: new THREE.Group() } };
    this.mobs.push(mob); return mob;
  } }, ...extra });
const random = Math.random; Math.random = () => 0.9; // somebody always boards
try {
  for (const pid of ['a', 'b', 'c', 'd']) {   // one for each hashed seat
    const g = game(pid), mine = g.mySeat();
    for (let i = 0; i < 6; i++) g.boardTrainFolk(0);     // they board FIRST, with the player on the platform
    assert.equal(g.trainFolk.length, 2);
    g.claimSeat(train); g.state = 'riding';
    assert.equal(g.playerSeat, mine);
    assert.equal(new Set([mine, ...g.trainFolk.map(f => f.seatIdx)]).size, 3, 'three bodies, three seats');
    const eye = seatWorld(car, mine, SEAT_EYE);
    for (const f of g.trainFolk) assert.ok(Math.hypot(f.mob.pos.x - eye.x, f.mob.pos.z - eye.z) > 0.9);
  }
  // another player already in my seat: I take the next one and the local there makes way
  const g = game('a'), mine = g.mySeat(), w = seatWorld(car, mine);
  g.boardTrainFolk(0); g.boardTrainFolk(0);
  g.net = { remotes: new Map([['p', { target: { x: w.x, y: w.y, z: w.z } }]]) };
  g.claimSeat(train);
  assert.notEqual(g.playerSeat, mine);
  assert.ok(!g.trainFolk.some(f => f.seatIdx === g.playerSeat));
  // a full bay takes nobody
  const full = game('a', { net: { remotes: new Map(MIDDLE_BAY.map(i => [i, { target: seatWorld(car, i) }])) } });
  full.boardTrainFolk(0);
  assert.equal(full.trainFolk.length, 0);
  const express = game('b', { christmasMode: true });
  express.boardTrainFolk(0);
  assert.equal(express.trainFolk.length, 0, 'the Express carries only its own passengers');
  assert.equal(express.mySeat(), 0);
} finally { Math.random = random; }

// ---- booked roster folk: one to a bench, even when their ids want the same one ----
{
  const id = 'pop-0', same = [id];
  for (let i = 1; same.length < 3; i++) if (rideSlot('pop-' + i) === rideSlot(id)) same.push('pop-' + i);
  const others = Array.from({ length: 15 }, (_, i) => 'x-' + i);
  const client = Object.create(RosterClient.prototype);
  client.npcs = new Map([...same, ...others].map(i => [i, { data: { id: i }, ride: { phase: 'aboard', line: 'L', t: 0 },
    mob: { pos: {}, model: { group: { visible: true } } } }]));
  client._visibleTrain = () => ({ path: { length: 999 }, chainage: 100, dir: 0, coaches: train.coaches });
  scene.add(train.coaches[1].group);
  for (const e of client.npcs.values()) client._driveRail(e, e.mob, 0.016, null);
  const seated = [...client.npcs.values()].filter(e => e.ride.slot != null);
  assert.equal(seated.length, BOOKED_SEATS.length);
  assert.equal(new Set(seated.map(e => e.ride.slot)).size, BOOKED_SEATS.length);
  assert.equal([...client.npcs.values()].filter(e => !e.mob.model.group.visible).length, 2, 'the overflow is not drawn');
}

// ---- the safety net for bodies the network moves ----
{
  const body = (x, z) => { const group = new THREE.Group(); group.position.set(x, 0, z); return { model: { group } }; };
  const inside = body(0.2, 0.1), beside = body(1.1, 0), across = body(0, 1.7);
  assert.deepEqual(bodiesAtEye({ x: 0, y: 1.6, z: 0 }, [inside, beside, across]), [inside.model.group]);
}
console.log('PASS train seating: one plan, one body a seat, a fixed eye and a clear view');
