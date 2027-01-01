// Villagers and rooms with a sign: which rooms count, whose they are, walking there at night,
// sleeping until morning, and what gets them up. Real villagers in a pretend world.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import { registerSandboxBlocks, DOOR_CLOSED_ID } from '../src/freeplay/sandbox-blocks.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { FreeplayTableFolk } from '../src/freeplay/table-folk.js';
import { FreeplayBedtime } from '../src/freeplay/bedtime.js';
import { findRoom, findBeds, namedOn, keepsOut } from '../src/freeplay/bedrooms.js';
import { NpcDoorController } from '../src/freeplay/doors.js';
import { FreeplayMonsters } from '../src/freeplay/monsters.js';
import { scareFolk } from '../src/freeplay/monster-brain.js';
import { MOOD } from '../src/freeplay/monster-kinds.js';
import { mulberry32 } from '../src/noise.js';
registerSandboxBlocks();

const SIGN = 240, TABLE = 241, PIE = 243, WALL = B.PLANKS, TOP = 21, DT = 1 / 30;
// A house with inside floor x0..x1, z0..z1, a roof, and a door in the middle of the +z wall.
function house(x0, z0, x1, z1, { door = DOOR_CLOSED_ID, roof = true } = {}) {
  const rows = [], dx = Math.floor((x0 + x1) / 2);
  for (let x = x0 - 1; x <= x1 + 1; x++) for (let z = z0 - 1; z <= z1 + 1; z++) {
    if (roof) rows.push([x, TOP + 3, z, WALL]);
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1) continue;
    for (let y = TOP; y < TOP + 3; y++) rows.push([x, y, z, x === dx && z === z1 + 1 && y < TOP + 2 ? door : WALL]);
  }
  return rows;
}
function setUp({ blocks = [], signs = [], folk = [], time = .9, player = { x: 0, y: TOP, z: 12 } } = {}) {
  const overrides = new OverrideStore(), random = mulberry32(3), clock = { time }, loaded = { all: true };
  const world = { overrides, gen: { geo: { villages: [], coastT: () => 0 } }, isLoaded: x => loaded.all || x < 0, chunks: new Map(), chunkAt: () => ({ meshes: [] }),
    getBlock: (x, y, z) => overrides.getCell(x, y, z) ?? (y >= 0 && y < TOP ? B.GRASS : B.AIR), applyEdits: rows => rows.forEach(r => overrides.setCell(...r)) };
  const put = (...row) => overrides.setCell(...row), words = new Map();
  const write = (x, y, z, text) => { put(x, y, z, SIGN); if (text) words.set(`${x},${y},${z}`, { x, y, z, text }); else words.delete(`${x},${y},${z}`); };
  blocks.forEach(b => put(...b)); signs.forEach(s => write(...s));
  const said = [], game = { world, signs: { words }, ready: true, elapsed: 0, player: { name: 'Henry', pos: player }, peers: { locations: () => [] }, connection: { dayClock: { total: () => 3 + clock.time } },
    ui: { message() {} }, npcChat: { bubbles: new Map(), speak: (m, text) => said.push([m.name, text]) }, send: () => true, activeBlocks: { _beep() {}, spawnParticle() {}, traps: { queue() {} } } };
  game.doors = new NpcDoorController(game);
  const pop = game.population = new FreeplayPopulation(new THREE.Scene(), world, 7, game.doors);
  pop.tables = game.tableFolk = new FreeplayTableFolk(game, random); pop.beds = game.bedtime = new FreeplayBedtime(game, random);
  const ids = folk.map((_, i) => i.toString(16).repeat(32));
  pop.apply({ npcs: new Map(folk.map((f, i) => [ids[i], { id: ids[i], role: f.role || 'villager', name: f.name, home: f.at, profile: f.profile }])) });
  const members = ids.map(id => pop.custom.get(id));
  const run = (seconds, each) => { for (let t = 0; t < seconds; t += DT) { game.elapsed += DT; game.doors.update(); pop.update(DT, game.player.pos); if (each?.(t) === true) return t; } return null; };
  return { world, put, write, pop, game, beds: game.bedtime, members, run, said, clock, loaded };
}
const asleep = s => s.members.filter(m => m.bed?.phase === 'there');
const inside = (m, x0, z0, x1, z1) => m.pos.x > x0 && m.pos.x < x1 + 1 && m.pos.z > z0 && m.pos.z < z1 + 1;
const ada = { name: 'Ada Raw', at: [6, TOP, 8] }, ned = { name: 'Ned Medd', at: [-5, TOP, 9] }, bess = { name: 'Bess Agar', at: [2, TOP, 10] };

// Wherever somebody puts the sign, it means the room.
{
  const spots = { inside: [0, TOP + 1, 0], 'in the wall': [-3, TOP + 1, 0], 'outside by the door': [1, TOP + 1, 4], 'over the door': [0, TOP + 2, 4], 'on the roof': [0, TOP + 4, 0] };
  for (const [where, at] of Object.entries(spots)) {
    const s = setUp({ blocks: house(-2, -2, 2, 2), signs: [[...at, 'Bedroom']] }), room = findRoom(s.world, { x: at[0], y: at[1], z: at[2] });
    assert(room, 'a sign ' + where); assert(room.cells.size >= 24, where); assert.equal(room.doors.length, 1);
  }
  const lone = (blocks, at = [0, TOP + 1, 0]) => findRoom(setUp({ blocks }).world, { x: at[0], y: at[1], z: at[2] });
  assert.equal(lone([]), null, 'a sign in a field'); assert.equal(lone(house(-2, -2, 2, 2, { roof: false })), null, 'no roof');
  assert(lone(house(-2, -2, 2, 2, { door: B.AIR })), 'a doorway with no door in it');
  assert.equal(lone([[-1, TOP + 3, 0, WALL], [0, TOP + 3, 0, WALL], [1, TOP + 3, 0, WALL]]), null, 'a bit of roof with no walls');
  const s = setUp({ blocks: house(-2, -2, 2, 2) }); s.loaded.all = false;
  assert.equal(findRoom(s.world, { x: -1, y: TOP + 1, z: 0 }), undefined, 'half of it has not loaded: wait and see');
}
// Off a corridor, a sign by a bedroom door means the bedroom.
{
  const blocks = house(-8, -2, 8, 4); // one long house, then a wall with a door to a small room at its end
  for (let z = -3; z <= 5; z++) for (let y = TOP; y < TOP + 3; y++) blocks.push([4, y, z, z === 1 && y < TOP + 2 ? DOOR_CLOSED_ID : WALL]);
  const s = setUp({ blocks }), room = findRoom(s.world, { x: 3, y: TOP + 1, z: 2 });
  assert.equal(room.cells.size, 4 * 7);
}
// Beds: nobody shares, nobody lies in the doorway while there is space, and a cupboard still works.
{
  const s = setUp({ blocks: house(-2, -2, 2, 2) }), room = findRoom(s.world, { x: 0, y: TOP + 2, z: 4 }), beds = findBeds(s.world, room), used = beds.flatMap(b => b.keys);
  assert(beds.length >= 9); assert.equal(new Set(used).size, used.length); assert(!beds[0].keys.includes(`0,${TOP},2`));
  assert(!findBeds(s.world, room, new Set(beds[0].keys)).some(b => b.keys.some(k => beds[0].keys.includes(k))));
  const tiny = setUp({ blocks: house(0, 0, 0, 0) }), small = findRoom(tiny.world, { x: 1, y: TOP + 1, z: 2 });
  assert.deepEqual(findBeds(tiny.world, small).map(b => b.lie), [false]);
}
// Names on signs.
{
  const folk = ['Ada Raw', 'Ada Pickle', 'Ned Medd', 'Dr Bess Agar', 'Old Tom'].map(name => ({ name })), on = text => namedOn(text, folk).map(m => m.name).join();
  for (const [text, want] of [["Ada's room", 'Ada Raw,Ada Pickle'], ['ADA RAW', 'Ada Raw'], ['Ada Raw’s bedroom', 'Ada Raw'], ['Neds room', 'Ned Medd'], ['Ned and\nBess', 'Ned Medd,Dr Bess Agar'],
    ['Bedroom', ''], ['The Old Barn', ''], ['Tom', 'Old Tom'], ['Needed here', ''], ['', ''], ['🛏️', '']]) assert.equal(on(text), want, text);
  assert(keepsOut('KEEP OUT!') && keepsOut("Don't come in") && !keepsOut('Sleepy Inn'));
}
// A whole night: walk in through the door, lie down apart, stay all night, get up in the morning.
{
  const s = setUp({ blocks: house(-2, -2, 2, 2), signs: [[1, TOP + 1, 4, 'Sleepy Inn']], folk: [ada, ned, bess], time: .7 });
  s.run(10); assert(s.members.every(m => !m.bed), 'not in the daytime');
  s.clock.time = .83; assert(s.run(60, () => asleep(s).length === 3) != null, 'all three in bed'); s.run(2);
  const from = s.members.map(m => m.pos.clone());
  assert.equal(new Set(s.members.flatMap(m => m.bed.spot.keys)).size, 6, 'a place each');
  for (const m of s.members) { assert(inside(m, -2, -2, 2, 2)); assert(Math.abs(m.rig.inner.rotation.x + Math.PI / 2) < .01 && m.rig.held?.kind === 'bed', 'lying down under a blanket'); assert(m.rig.group.position.y < TOP + .1); }
  s.clock.time = .1; s.run(200); s.members.forEach((m, i) => assert(m.bed && m.pos.distanceTo(from[i]) < .1, 'still there'));
  assert(s.said.some(r => /zz|snoo|shoo/i.test(r[1])), 'snoring');
  const body = s.members[0].rig; s.clock.time = .2; assert(s.run(8, () => !s.beds.sleepers().length) != null, 'up in the morning');
  for (const m of s.members) assert(!m.rig.held && Math.abs(m.rig.inner.rotation.x) < .01 && m.pos.y < TOP + .2, 'on their feet, hands empty');
  assert(Math.abs(body.inner.rotation.x) < .01); s.run(20); assert(s.members.every(m => !m.bed));
}
// Somebody's own room: only for them, even from further off than others would come.
{
  const s = setUp({ blocks: [...house(-2, -2, 2, 2), ...house(8, -2, 12, 2)], signs: [[1, TOP + 1, 4, "Ada's room"], [11, TOP + 1, 4, 'Anybody']], folk: [{ ...ada, at: [-20, TOP, -30] }, ned, bess] });
  assert(s.run(110, () => asleep(s).length === 3) != null);
  assert(inside(s.members[0], -2, -2, 2, 2)); for (const m of s.members.slice(1)) assert(inside(m, 8, -2, 12, 2), m.name + ' is next door');
  s.write(11, TOP + 1, 4, "Ned's room"); s.write(0, TOP + 1, -3, 'Ada and Bess'); // new signs in the night
  assert(s.run(60, () => asleep(s).length === 3 && inside(s.members[2], -2, -2, 2, 2)) != null, 'Bess moves'); assert(inside(s.members[1], 8, -2, 12, 2));
}
// Rooms nobody beds down in: one with a dining table, and one that says to keep out.
{
  const s = setUp({ blocks: [...house(-2, -2, 2, 2), [0, TOP, 0, TABLE], ...house(8, -2, 12, 2)], signs: [[1, TOP + 1, 4, 'Le Gourmet'], [11, TOP + 1, 4, 'Keep out!']], folk: [ada, ned] });
  s.run(20); assert(s.members.every(m => !m.bed));
  s.write(1, TOP + 1, 4, 'Ada'); assert(s.run(40, () => asleep(s).length === 1) != null, 'but it can still be her own room');
  s.write(11, TOP + 1, 4, ''); assert(s.run(40, () => asleep(s).length === 2) != null, 'a blank sign is for anybody');
}
// Food out at night does not keep anybody up, or wake them, unless the waiter asks for them.
{
  const s = setUp({ blocks: [...house(-2, -2, 2, 2), [0, TOP, 9, TABLE], [0, TOP + 1, 9, PIE]], signs: [[1, TOP + 1, 4, 'Bedroom']], folk: [ada, ned] });
  assert(s.run(60, () => { assert(s.members.every(m => !m.dining)); return asleep(s).length === 2; }) != null);
  s.game.tableFolk.waiter.orders.set(s.members[0], { food: PIE, left: 300, seen: new Set(), told: false });
  assert(s.game.tableFolk.seat(s.members[0])); assert(!s.members[0].bed && s.members[0].dining); s.run(20); assert.equal(s.members[0].dining?.phase, 'there', 'a customer may eat at night');
  s.game.tableFolk.waiter.orders.clear(); assert(s.run(110, () => asleep(s).length === 2) != null, 'then back to bed');
}
// A whole day with food always on the table: three meals, the village in between, and bed.
{
  const s = setUp({ blocks: [...house(-2, -2, 2, 2), [0, TOP, 9, TABLE], ...[0, 1, 2].map(i => [i, TOP, 12, TABLE]), ...[0, 1, 2].map(i => [i, TOP + 1, 12, PIE]), [0, TOP + 1, 9, PIE]], signs: [[1, TOP + 1, 4, 'Bedroom']], folk: [ada, ned, bess] });
  for (const [time, doing] of [[.19, 'about'], [.22, 'eat'], [.34, 'about'], [.44, 'about'], [.48, 'eat'], [.58, 'about'], [.68, 'about'], [.71, 'eat'], [.815, 'about'], [.83, 'bed'], [.99, 'bed'], [.1, 'bed'], [.19, 'about']]) {
    s.clock.time = time; s.run(doing === 'about' ? 7 : 45, () => doing === 'eat' && s.members.every(m => m.dining?.phase === 'there') || doing === 'bed' && asleep(s).length === 3);
    for (const m of s.members) assert.equal(m.dining ? 'eat' : m.bed ? 'bed' : 'about', doing, `${m.name} at ${time}`);
  }
}
// Monsters leave sleepers alone; a blast, a request or a missing wall gets them up.
{
  const s = setUp({ blocks: house(-2, -2, 2, 2), signs: [[1, TOP + 1, 4, 'Bedroom']], folk: [ada, ned] });
  s.run(60, () => asleep(s).length === 2); assert.equal(asleep(s).length, 2);
  const boggart = { mood: MOOD.chase, pos: s.members[0].pos.clone() }; s.run(5, () => { scareFolk(s.game, [boggart], s.game.elapsed); }); assert.equal(asleep(s).length, 2);
  const chase = () => FreeplayMonsters.prototype.targets.call({ game: s.game, victim: { safe: () => true }, others: new Map() }).length;
  assert.equal(chase(), 0); s.members[1].goal = { x: 0, y: TOP, z: 10 }; s.run(.1); assert(!s.members[1].bed); assert.equal(chase(), 1);
  s.pop.blast({ x: 0, y: TOP, z: 0, radius: 6, id: 'b' }); assert(s.members[0].launch); s.run(.2); assert(!s.members[0].bed && !s.members[0].rig.held);
  assert(s.run(120, () => asleep(s).length === 2) != null, 'and back to bed afterwards');
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) s.put(x, TOP + 3, z, B.AIR);
  s.run(3); assert.equal(s.beds.sleepers().length, 0, 'no roof, no bedroom');
}
// A baby sleeps on its grown-up, and stays there.
{
  const s = setUp({ blocks: house(-2, -2, 2, 2), signs: [[1, TOP + 1, 4, 'Bedroom']], folk: [ada, { name: 'Tiny Raw', at: [6, TOP, 9], profile: { ageGroup: 'baby', age: 1, parents: 'Ada Raw' } }] });
  s.run(60, () => asleep(s).length === 1); const [mum, baby] = s.members; s.run(60, () => { if (mum.bed?.phase === 'there') assert(baby.pos.distanceTo(mum.pos) < 1); });
  assert(baby.carriedBy === 'Ada Raw' && baby.rig.inner.rotation.x < -1);
}
// A door on the far side, and no way in at all.
{
  const s = setUp({ blocks: house(-2, -2, 2, 2), signs: [[1, TOP + 1, 4, 'Bedroom']], folk: [{ ...ada, at: [0, TOP, -22] }] });
  assert(s.run(60, () => asleep(s).length === 1) != null, 'round to the door');
  const shut = setUp({ blocks: house(-2, -2, 2, 2, { door: WALL }), signs: [[1, TOP + 1, 4, 'Bedroom']], folk: [ada] }); shut.run(40); assert.equal(asleep(shut).length, 0);
}
console.log('PASS freeplay bedtime: signed rooms, names, a whole night, and what gets villagers up');
