// Villagers with a job as a waiter: asked by a player, they go round the guests, take orders,
// fetch the food and serve it, with more of them working as the tables fill up.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import { registerSandboxBlocks } from '../src/freeplay/sandbox-blocks.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { FreeplayTableFolk } from '../src/freeplay/table-folk.js';
import { FreeplayNpcChat } from '../src/freeplay/npc-chat.js';
import { TABLE_BLOCKS } from '../src/freeplay/table-blocks.js';
import { validNpc } from '../src/freeplay/npc-catalogue.js';
import { waitersNeeded, MAX_WAITERS } from '../src/freeplay/table-staff.js';
import { wantsWaiter, endsJob, asksJob } from '../src/freeplay/staff-talk.js';
import { signName } from '../src/freeplay/table-waiter.js';
import { isStandable } from '../src/freeplay/npc-pathfind.js';
import { mulberry32 } from '../src/noise.js';
registerSandboxBlocks();
globalThis.fetch = async () => { throw new Error('asleep'); };

const TABLE = 241, CHAIR = 242, PIE = 243, TOP = 21, DT = 1 / 30, ASK = 'Will you be a waiter, please?';
const FOODS = TABLE_BLOCKS.filter(row => row.food).map(row => row.id);
function setUp({ tables = 1, folk = [], time = .47, seed = 2, blocks = [], player = { x: 4, y: TOP, z: 6 } } = {}) {
  const overrides = new OverrideStore(), random = mulberry32(seed), put = (x, y, z, id) => overrides.setCell(x, y, z, id);
  const world = { overrides, gen: { geo: { villages: [], coastT: () => 0 } }, isLoaded: () => true, chunks: new Map(),
    getBlock: (x, y, z) => overrides.getCell(x, y, z) ?? (y >= 0 && y < TOP ? B.GRASS : B.AIR), chunkAt: () => ({ meshes: [] }) };
  // Each table is two blocks long with four chairs.
  for (let i = 0; i < tables; i++) { const x = (i % 2) * 6, z = Math.floor(i / 2) * 5; for (const dx of [0, 1]) { put(x + dx, TOP, z, TABLE); put(x + dx, TOP, z + 1, CHAIR); put(x + dx, TOP, z - 1, CHAIR); } }
  for (const b of blocks) put(...b);
  const pop = new FreeplayPopulation(new THREE.Scene(), world, 7), said = [], sent = [];
  const game = { world, population: pop, ready: true, player: { name: 'Henry', pos: player }, peers: { locations: () => [] }, clock: 3 + time, connection: { dayClock: { total: () => game.clock } },
    signs: { words: new Map([['a', { x: 3, y: TOP + 1, z: -3, text: 'Le Gourmet' }], ['b', { x: 1, y: TOP + 1, z: -2, text: 'ORDER HERE' }]]) },
    ui: { message() {} }, send(type, fields) { sent.push([type, fields]); return true; }, activeBlocks: { _beep() {}, spawnParticle() {}, traps: { queue: (delay, run) => run() } } };
  game.npcChat = new FreeplayNpcChat(game); game.npcChat.speak = (m, text) => said.push([m.name, text]); game.npcChat.banter = async () => {};
  const tablesFolk = pop.tables = game.tableFolk = new FreeplayTableFolk(game, random), staff = tablesFolk.staff;
  const ids = folk.map((_, i) => i.toString(16).padStart(2, '0').repeat(16));
  pop.apply({ npcs: new Map(folk.map((f, i) => [ids[i], { id: ids[i], role: f.role || 'villager', name: f.name || 'Guest' + i, home: f.at, profile: f.profile, job: f.job }])) });
  const members = ids.map(id => pop.custom.get(id));
  const run = (seconds, each) => { for (let t = 0; t < seconds; t += DT) { pop.update(DT, game.player.pos); if (each?.(t) === true) return t; } return null; };
  const ask = async (m, text = ASK) => { m.talking = true; game.npcChat.brainFailedUntil = Infinity; const answer = await game.npcChat.reply(m, text, 'Henry'); m.talking = false; return answer; };
  run(.1);
  return { world, put, pop, game, folk: tablesFolk, staff, members, run, ask, said, sent };
}
const crowd = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ at: [-9 + (i % 6) * 4, TOP, 12 + Math.floor(i / 6) * 2], name: 'Guest' + (from + i) }));
const job = { kind: 'waiter', at: [0, TOP, 0] };
const team = n => Array.from({ length: n }, (_, i) => ({ at: [-4 - i, TOP, 4], name: 'Waiter' + i, job }));

// How a job is offered, and what is not an offer.
for (const text of [ASK, 'Would you like to be a waiter?', 'You are a waiter now', "You're the new waiter!", 'Can you be my waiter', 'Please be a waitress', 'I need a waiter', 'I want you to be a waiter in my restaurant', "Why don't you be a waiter?", 'Be one of the waiters please', 'Do you want to work as a waiter at Le Gourmet?', 'Can you work here as a waiter?'])
  assert(wantsWaiter(text), text);
for (const text of ["Hello, I'm your waiter. What would you like today?", 'I am the waiter', 'I will be your waiter today', 'Are you a waiter?', 'Who is the waiter?', 'Do you like the waiter?', 'You are not a waiter', 'What would you like?', "I'm going to be a waiter", 'Let me be your waiter', 'When will you be a waiter?'])
  assert(!wantsWaiter(text), text);
for (const text of ['You can stop being a waiter now. Thank you!', "You're fired", "I don't need a waiter any more", 'You are not a waiter now', 'Take the day off']) assert(endsJob(text), text);
for (const text of [ASK, 'Hello waiter', "Why don't you be a waiter?", 'You are a good waiter']) assert(!endsJob(text), text);
assert(asksJob('Are you a waiter?') && asksJob('What is your job?') && !asksJob('What is your name?'));
for (const text of ['ORDER HERE', 'BAR', 'QUIET  ROOM', 'A 7', 'I']) assert.equal(signName(text), null, text);
assert.equal(signName('LE GOURMET'), 'LE GOURMET'); assert.equal(signName('The Tea Room'), 'The Tea Room');
assert.deepEqual([0, 1, 4, 5, 8, 9, 13, 40].map(n => waitersNeeded(n)), [1, 1, 1, 2, 2, 3, 4, 4]); assert.equal(waitersNeeded(0, true), 0);

// Asked, they take the job; it is sent once for everybody, and a whole meal goes round.
{
  const s = setUp({ folk: [{ at: [-4, TOP, 4], name: 'Ada Raw' }, ...crowd(3)] }), [ada, ...guests] = s.members;
  s.run(5); assert(s.members.every(m => !m.dining), 'bare tables and no waiter: nobody comes'); assert.equal(s.sent.length, 0);
  assert(/waiter|apron/.test(await s.ask(ada)));
  assert.equal(s.sent.length, 1); assert.deepEqual([s.sent[0][0], s.sent[0][1].npcId, s.sent[0][1].job], ['npc-job', ada.id, 'waiter']); assert.equal(s.world.getBlock(...s.sent[0][1].at), TABLE);
  assert(/already/.test(await s.ask(ada))); assert.equal(s.sent.length, 1);
  const ordered = new Map(), ate = new Map(), steps = new Set(), carried = new Set(); let plates = 0, jump = 0, last = null;
  s.run(75, () => {
    for (const [m, o] of s.folk.waiter.orders) { assert(o.staff); ordered.set(m, o.food); }
    for (const [m, d] of s.staff.dishes) ate.set(m, d.food.id);
    if (ada.serving?.task) steps.add(ada.serving.task.step); if (ada.serving?.carry) { carried.add(ada.serving.carry); assert.equal(ada.rig.held?.kind, ada.serving.carry, 'seen in their hands'); }
    plates = Math.max(plates, s.folk.parties[0]?.top.dishes.size || 0);
    if (last) jump = Math.max(jump, Math.hypot(ada.pos.x - last.x, ada.pos.z - last.z)); last = { x: ada.pos.x, z: ada.pos.z };
    assert(ada.pos.y < TOP + .3, 'never up on the furniture');
  });
  assert.deepEqual([...steps], ['ask', 'fetch', 'serve']); assert.equal(ordered.size, 3, 'everybody was asked'); assert.deepEqual(ate, ordered, 'and got what they ordered');
  assert(new Set(ordered.values()).size === 3 && [...carried].every(id => FOODS.includes(id))); assert(plates >= 1); assert(jump < .2, 'walking all the way: ' + jump);
  assert.equal(s.staff.served, 3); assert(s.said.some(([n, t]) => n === 'Ada Raw' && /like today|get you|ready to order|apples\?/.test(t)));
  for (const g of guests) assert(s.said.some(([n, t]) => n === g.name && /thank|best waiter|quick/i.test(t)), g.name + ' says thank you');
  assert(s.said.some(([, t]) => /Ada!|best waiter/.test(t))); assert(s.said.every(([, t]) => !/[{}]|undefined|null/.test(t)));
  assert.equal(s.sent.length, 1, 'serving changes nothing in the shared world');
  assert(ada.rig.worn?.kind === 'apron' && guests.every(g => !g.rig.worn));
  s.run(150); assert.equal(s.staff.served, 3, 'one each at every meal'); assert.equal(s.staff.dishes.size, 0);
  assert(guests.every(g => !g.dining), 'then home'); assert(ada.serving && !ada.serving.task, 'and the waiter stays on');
  s.game.clock = 3.7; assert(s.run(60, () => s.staff.served > 3) != null, 'supper is another meal');
  s.game.clock = 3.9; s.run(90); assert(!ada.serving, 'off duty at night');
  s.game.clock = 4.3; assert(s.run(20, () => !!ada.serving) != null, 'back in the morning');
  assert(/apron|done/.test(await s.ask(ada, 'You can stop being a waiter now. Thank you!'))); s.run(1);
  assert(!ada.job && !ada.serving && !ada.rig.worn); assert.deepEqual(s.sent.at(-1), ['npc-job', { npcId: ada.id, job: null, at: null }]);
}

// Busy: more join in, never more than four. Quiet: one. Hired one: nobody else steps in.
for (const [hire, guests, most] of [[4, 14, 4], [4, 7, 2], [1, 14, 1], [4, 0, 1]]) {
  const s = setUp({ tables: 4, folk: [...team(hire), ...crowd(guests)] }); let peak = 0; const claims = [];
  const crew = () => s.members.filter(m => m.serving);
  s.run(120, () => { peak = Math.max(peak, crew().length); const g = crew().map(m => m.serving.task?.guest).filter(Boolean); if (new Set(g).size < g.length) claims.push(g); });
  assert.equal(peak, most, `${hire} hired, ${guests} guests`); assert.equal(claims.length, 0, 'two waiters never ask the same guest');
  assert(crew().every(m => m.job)); if (guests) assert(s.staff.served >= Math.min(guests, hire * 5), `served ${s.staff.served} of ${guests}`);
  assert(new Set(crew().map(m => m.serving.spot)).size === crew().length, 'a place each to wait');
}
{ // A fifth is turned away, and another restaurant has its own four.
  const s = setUp({ folk: [...team(4), { at: [6, TOP, 6], name: 'Fifth' }] }), fifth = s.members[4]; s.run(1);
  assert(/four waiters/.test(await s.ask(fifth))); assert(!fifth.job);
  s.put(40, TOP, 0, TABLE); s.game.player.pos = { x: 38, y: TOP, z: 2 }; assert(!/four/.test(await s.ask(fifth))); assert.deepEqual(fifth.job.at, [40, TOP, 0]); assert.equal(MAX_WAITERS, 4);
}
{ // A player can still be the waiter, beside villagers who have the job.
  const s = setUp({ folk: [...team(1), ...crowd(2)] }), [ada, ned, tom] = s.members; ada.staffRest = 1e9; ada.job = null; 
  const hello = "Hello, I'm your waiter. What would you like today?";
  await s.ask(ned, hello); const want = s.folk.waiter.orders.get(ned).food; assert(!s.folk.waiter.orders.get(ned).staff);
  ada.job = job; ada.staffRest = 0; s.run(45); assert.equal(s.folk.waiter.orders.get(ned)?.food, want, 'left for the player'); assert(!s.staff.dishes.has(ned)); assert(tom.served, 'others are looked after');
  const { party } = ned.dining, [x, y, z] = party.clear[0]; s.put(x, y, z, want); s.run(6); assert(!s.folk.waiter.orders.has(ned)); assert(s.said.some(([n, t]) => n === ned.name && /thank|waiter/i.test(t)));
  assert(/waiter too|together/.test(await s.ask(ada, hello)), 'the waiter does not order from you');
}
{ // A player who serves first: the waiter does not bring a second one.
  const s = setUp({ folk: [...team(1), ...crowd(1)] }), [ada, ned] = s.members;
  assert(s.run(60, () => ada.serving?.task?.step === 'fetch' && !!ada.serving.trip) != null); const { party } = ned.dining, [x, y, z] = party.clear[0];
  s.put(x, y, z, s.folk.waiter.orders.get(ned).food); s.run(8); assert.equal(s.staff.served, 0); assert(!ada.serving.carry && !ada.rig.held);
}
// Interrupted: nothing is left in their hands, and somebody gets served in the end.
for (const [name, upset] of Object.entries({ trap: (s, m) => { m.recovery = 1; }, monster: (s, m) => { Object.assign(m, { goal: { x: -12, y: TOP, z: 2 }, state: 'stroll', timer: 2 }); }, blast: (s, m) => s.pop.blast({ id: 'x', x: m.pos.x, y: TOP, z: m.pos.z, radius: 2 }),
  guestGone: (s, m, g) => s.folk.leave(g, { rest: 1 }), tablesGone: s => { for (const at of [...s.world.overrides.find(TABLE)]) s.put(...at, 0); } })) {
  const s = setUp({ folk: [...team(1), ...crowd(2)] }), [ada] = s.members;
  assert(s.run(60, () => !!ada.serving?.carry) != null, name); upset(s, ada, ada.serving.task.guest); s.run(.3); assert(!ada.rig.held, name + ' empties their hands');
  if (name !== 'tablesGone') assert(s.run(90, () => s.staff.served >= 1) != null, name + ': carries on afterwards'); else { s.run(2); assert(!ada.serving); }
}
{ // Upstairs, behind a bar, hired from across the moor: they still turn up for work.
  const floor = []; for (let x = -3; x <= 10; x++) for (let z = -4; z <= 6; z++) floor.push([x, TOP + 6, z, B.STONE]);
  const up = TOP + 7, bar = [0, 1, 2, 3].map(x => [x, up, -2, TABLE]), seats = [[6, up, 3, TABLE], [6, up, 4, CHAIR], [7, up, 3, CHAIR]];
  const s = setUp({ tables: 0, blocks: [...floor, ...bar, ...seats], folk: [{ at: [60, TOP, 60], name: 'Far Off', job: { kind: 'waiter', at: [6, up, 3] } }], player: { x: 5, y: up, z: 0 } }), [far] = s.members;
  s.run(5); assert(far.serving && Math.abs(far.pos.y - up) < .1, 'at work upstairs'); const { spot } = far.serving;
  assert(isStandable(s.world, Math.floor(spot.x), up, Math.floor(spot.z))); assert(Math.abs(spot.z - -1.5) < 1.1, 'waits by the bar');
}
{ // A restaurant up winding stairs: guests come from the street below, and nobody bumps their head.
  const up = TOP + 6, floor = [], stairs = []; for (let x = 0; x <= 12; x++) for (let z = -6; z <= 6; z++) if (!(z >= 4 && x < 9)) floor.push([x, up - 1, z, B.STONE]);
  for (let i = 0; i < 6; i++) for (let y = TOP; y <= TOP + i; y++) stairs.push([2 + i, y, 5, B.STONE]);
  for (let y = TOP; y < up - 1; y++) for (let k = -6; k <= 6; k++) stairs.push([12, y, k, B.STONE]); stairs.push([8, up - 1, 5, B.STONE]);
  const s = setUp({ tables: 0, blocks: [...floor, ...stairs, [5, up, 0, TABLE], [5, up, 1, CHAIR], [6, up, 0, CHAIR]], folk: [{ at: [-6, TOP, -8], name: 'Ada Raw', job: { kind: 'waiter', at: [5, up, 0] } }, { at: [-8, TOP, 3], name: 'Ned Medd' }], player: { x: 9, y: up, z: 0 } }), [, ned] = s.members;
  assert(s.run(100, () => s.staff.dishes.has(ned)) != null, 'served upstairs'); assert(Math.abs(ned.pos.y - up) < .3);
}
{ // Who cannot, and what the browser accepts from the server.
  const s = setUp({ tables: 0, folk: [{ at: [2, TOP, 4] }, { at: [4, TOP, 4], role: 'rider' }, { at: [5, TOP, 4], profile: { ageGroup: 'baby', age: 1, gender: 'girl', clothesSeed: 1 } }] });
  assert(/tables/.test(await s.ask(s.members[0]))); s.put(0, TOP, 0, TABLE); await s.ask(s.members[1]); await s.ask(s.members[2]); assert(s.members.every(m => !m.job)); assert.equal(s.sent.length, 0);
  const row = { id: '0'.repeat(32), role: 'villager', name: 'A', home: [1, 2, 3] };
  assert(validNpc(row) && validNpc({ ...row, job }) && validNpc({ ...row, job: null }) && !validNpc({ ...row, job: { kind: 'waiter', at: [1, 2] } }));
  s.pop.apply({ npcs: new Map([[s.members[0].id, { ...row, id: s.members[0].id, job }]]) }); assert.deepEqual(s.members[0].job, job, 'another player hired them');
}
console.log('PASS freeplay staff: villagers asked to be waiters take orders, serve, share the work and go home at night');
