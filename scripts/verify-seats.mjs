// Booked rail journeys: dep-aware waiting (just-in-time platform arrival, no ranked
// lottery) and a 16-passenger rake across the two coaches.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { railWaitMode, RAIL_WAIT_LEAD, rideSlot } from '../src/roster.js';
import { BOOKED_SEATS, MIDDLE_BAY, SEATS, seatBack } from '../src/trainSeats.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// dep-aware wait: potter until the lead window, then approach; null dep -> legacy path
ok(railWaitMode(1000, null) === null, 'no booking -> caller falls back to ranked legacy');
ok(railWaitMode(1000, 1000 + RAIL_WAIT_LEAD + 1) === 'potter', 'early -> potter in town');
ok(railWaitMode(1000, 1000 + RAIL_WAIT_LEAD) === 'approach', 'inside the lead -> walk in');
ok(railWaitMode(1000, 900) === 'approach', 'train due/dwelling -> stay on the platform');
ok(RAIL_WAIT_LEAD >= 60 && RAIL_WAIT_LEAD <= 90, 'arrive roughly a minute early, per spec');

// 16 booked seats on real benches (trainSeats.js), none of them in the players' bay.
// verify-train-seating.mjs covers who gets which when several want the same one.
const slots = new Set();
for (let i = 0; i < 400; i++) slots.add(rideSlot('pop-whitby-' + i));
ok(slots.size === 16, `full sixteen distinct seats used (got ${slots.size})`);
for (const s of slots) {
  ok(BOOKED_SEATS.includes(s) && !MIDDLE_BAY.includes(s), `seat ${s} is a booked seat`);
  const b = seatBack(s), centre = SEATS[s].coach ? 19 : 11.2;
  ok(Math.abs(b - centre) < 3.4, `seat ${s} sits inside its coach (back=${b})`);
}
ok(new Set([...slots].map(s => seatBack(s) + ',' + SEATS[s].x)).size === 16, 'no two share a seat position');
ok(rideSlot('pop-whitby-7') === rideSlot('pop-whitby-7'), 'the preferred seat is stable per NPC');

// wiring: _driveRail consults the booking before the ranked lottery
const src = readFileSync(new URL('../src/roster.js', import.meta.url), 'utf8');
// text of the _driveRail method body: everything after its definition (the last
// '_driveRail' token, past the two earlier call sites) — that is where the call lives.
ok(/railWaitMode\(/.test(src.split('_driveRail').at(-1) || ''), '_driveRail uses railWaitMode');
ok(/ride\.dep/.test(src), 'ride carries the booked departure');

console.log(`verify-seats: ${n} assertions OK`);
