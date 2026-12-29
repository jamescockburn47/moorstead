import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAY_SECONDS, NIGHT_ENDS, NIGHT_STARTS, DayClock, describeTime, isNightAt, sunSeason } from '../src/freeplay/day-clock.js';
import { FreeplayConnection } from '../src/freeplay/connection.js';
import { FreeplaySleep } from '../src/freeplay/sleep.js';
import { FREEPLAY } from '../src/freeplay/config.js';
import { villageClock, villageTime } from '../src/freeplay/npc-brain.js';
import { solarState } from '../src/sky.js';

// Client and server must agree on the length of a day and on when it is night.
const py = readFileSync(new URL('../deploy/free-play/worldsvc/freeplay_clock.py', import.meta.url), 'utf8');
assert.equal(DAY_SECONDS, 1200);
assert.equal(+py.match(/^DAY_SECONDS = (\d+)/m)[1], DAY_SECONDS);
assert.deepEqual(py.match(/^NIGHT_ENDS, NIGHT_STARTS = ([\d.]+), ([\d.]+)/m).slice(1).map(Number), [NIGHT_ENDS, NIGHT_STARTS]);

// The words match the sky: dark at "Night", full light from morning to afternoon.
const phase = sunSeason(null).yearPhase;
for (let t = .0025; t < 1; t += .005) {
  const { part, night } = describeTime(5 + t), light = solarState(t, phase).dayness;
  assert.equal(night, isNightAt(t)); assert.equal(part === 'Night', night);
  if (night) assert.equal(light, 0, `dark at ${t}`);
  if (['Midday', 'Afternoon'].includes(part)) assert(light > .5, `light at ${t}`);
}
assert.match(describeTime(3).clock, /^12:00 am$/); assert.match(describeTime(3.5).clock, /^12:00 pm$/);
assert.equal(describeTime(7.75).clock, '6:00 pm'); assert.match(describeTime(7.5).text, /Midday · 12:00 pm · night in 6 minutes/);
assert.match(describeTime(7.17).text, /morning in 1 minute$/);

let now = 1000;
const clock = new DayClock(() => now);
assert(!clock.sync(NaN) && !clock.sync(-1) && !clock.shared); assert(clock.sync(40.5));
now += 600000; assert.equal(clock.total(), 41, 'half a day passes in ten minutes');

const periods = [.2, .5, .65, .8, .99].map(t => villageTime(villageClock(9 + t)));
assert.deepEqual(periods.map(row => row.period), ['morning', 'midday', 'afternoon', 'evening', 'evening']);
assert.equal(villageTime(villageClock(10.1)).day, periods[0].day, 'after midnight is still the same evening');
assert.equal(villageTime(villageClock(10.2)).day, periods[0].day + 1);

// Older servers send bare pongs; released clients must survive sleep news.
const net = new FreeplayConnection({ acct: 'henry', token: 'synthetic-token', name: 'Henry', room: FREEPLAY.room }, {});
net.receive({ type: 'pong' }); assert.equal(net.dayClock.shared, false); assert.equal(net.sleep(true), false);
net.receive({ type: 'pong', clock: 12.9, sleepers: [], players: 1 }); assert.equal(Math.floor(net.dayClock.total() * 10), 129);

// Sleep: only at night, held dark until morning is ready, and always escapable.
globalThis.document = { createElement: () => ({ setAttribute() {}, append() {}, focus() {}, remove() {}, classList: { add() {}, remove() {} } }), exitPointerLock() {} };
const said = [], sent = [];
const game = { ready: true, paused: false, connection: { dayClock: new DayClock(() => now), auth: { acct: 'henry' }, sleep(v) { sent.push(v); return true; } },
  ui: { root: { append() {} }, canvas: { focus() {} }, panel: { open: false }, sleep: {}, message: text => said.push(text) },
  peers: { locations: () => [{ pid: 'ajames', name: 'James' }] }, pause(v) { this.paused = v; } };
game.connection.dayClock.sync(20.5);
const sleep = new FreeplaySleep(game);
assert.equal(game.ui.sleep.hidden, true); sleep.toggle(); assert.equal(sleep.abed, false); assert.match(said.at(-1), /only sleep at night/);
sleep.event({ clock: 20.9 }); sleep.update(.1); assert.equal(game.ui.sleep.hidden, false); assert.match(said.at(-1), /Press N/);
sleep.event({ clock: 20.9, sleepers: ['ajames'], players: 2 }); assert.match(said.at(-1), /James is in bed/);
game.battle = { me: {} }; sleep.toggle(); assert.equal(sleep.abed, false); game.battle = null;
sleep.toggle(); assert(sleep.abed && game.paused); sleep.toggle(); assert(!sleep.abed && !game.paused); assert.deepEqual(sent, [true, false]);
sleep.toggle(); sleep.event({ clock: 21.27, sleepers: [], players: 2, woke: true });
assert(isNightAt(game.connection.dayClock.total() % 1), 'still dark while nodding off');
sleep.event({ clock: 21.271 }); sleep.update(1); assert(sleep.abed); sleep.update(1);
assert(!sleep.abed && !game.paused); assert(Math.abs(game.connection.dayClock.total() - 21.271) < 1e-6);
sleep.event({ clock: 21.9 }); sleep.update(.1); sleep.toggle(); sleep.disconnected(); assert(!sleep.abed && !game.paused);
delete globalThis.document;
console.log('Free-play day and night: PASS (20-minute day, named times, shared clock, villagers, sleep votes).');
