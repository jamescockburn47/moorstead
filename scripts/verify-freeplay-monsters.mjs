// Night monsters: they spawn outdoors at night, chase, catch, open doors, can be beaten or
// trapped, leave opted-out players alone, hide at dawn and are shown to the other player.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { B } from '../src/defs.js';
import { Player } from '../src/player.js';
import { OverrideStore } from '../src/freeplay/terrain-overrides.js';
import { registerSandboxBlocks, DOOR_CLOSED_ID } from '../src/freeplay/sandbox-blocks.js';
import { ActiveBlocksController } from '../src/freeplay/active-blocks.js';
import { FreeplayPopulation } from '../src/freeplay/population.js';
import { NpcDoorController, isDoorBlock } from '../src/freeplay/doors.js';
import { SPRING_ID, STICKY_ID, CAGE_ID, BARS_ID, FIRE_CAGE_ID } from '../src/freeplay/trap-blocks.js';
import { FreeplayMonsters } from '../src/freeplay/monsters.js';
import { FreeplayConnection } from '../src/freeplay/connection.js';
import { FREEPLAY } from '../src/freeplay/config.js';
import { MONSTERS, MOOD, MAX_ROWS, monsterRow, validMonsters } from '../src/freeplay/monster-kinds.js';
import { spawnSpot } from '../src/freeplay/monster-brain.js';

registerSandboxBlocks();
const FLOOR = 20, TOP = 21, DT = 1 / 30, flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function rig({ night = true, folk = null, peers = [] } = {}) {
  const overrides = new OverrideStore(), said = [], sent = [], shared = [];
  const world = {
    overrides, gen: { geo: { villages: [], coastT: () => 0, height: () => FLOOR } }, isLoaded: () => true,
    set(x, y, z, id) { overrides.setCell(x, y, z, id); },
    applyEdits(rows) { for (const row of rows) this.set(...row); },
    getBlock(x, y, z) { return y < 0 || y > 63 ? B.AIR : overrides.getCell(x, y, z) ?? (y <= FLOOR ? B.STONE : B.AIR); },
  };
  const scene = new THREE.Scene(), player = new Player(world);
  Object.assign(player, { creative: true, god: true, pos: { x: .5, y: TOP, z: .5 }, name: 'Henry' });
  const game = {
    scene, world, player, camera: new THREE.PerspectiveCamera(), input: { keys: {} }, ready: true, paused: false, applying: null, transactions: [], settings: {},
    connection: { connected: true, stage: null, pending: null, epoch: 1, auth: { acct: 'henry' }, command() {}, monsters(safe, rows) { shared.push({ safe, rows }); return true; } },
    ui: { hud: { append() {} }, message: text => said.push(text) }, sleep: { night, abed: false }, peers: { locations: () => peers },
    unlockAudio() {}, canEdit: () => true, fly() { player.flying = !player.flying; }, homes: 0, home() { this.homes++; player.pos = { x: 200.5, y: TOP, z: .5 }; },
    send(type, fields) { sent.push({ type, ...fields }); world.applyEdits(fields.edits || []); return true; },
  };
  game.doors = new NpcDoorController(game); game.population = new FreeplayPopulation(scene, world, 1, game.doors);
  if (folk) game.population.apply({ npcs: new Map([['a'.repeat(32), { id: 'a'.repeat(32), role: folk, name: 'Daisy', home: [6, TOP, 0] }]]) });
  const active = game.activeBlocks = new ActiveBlocksController(game);
  // Only the hearts need a page; name plates check for one, so take it away again.
  globalThis.document = { createElement: () => ({ setAttribute() {}, remove() {} }) };
  const monsters = game.monsters = new FreeplayMonsters(game); delete globalThis.document;
  const run = (seconds, until) => {
    for (let t = 0; t < seconds; t += DT) {
      game.elapsed = (game.elapsed || 0) + DT; active.update(DT); game.doors.update(); game.population.update(DT, player.pos); monsters.update(DT);
      if (until?.()) return true;
    }
    return !until;
  };
  const kind = id => MONSTERS.findIndex(row => row.id === id);
  const put = (id, x, z = .5) => monsters.add(kind(id), { x, y: TOP, z });
  const noMore = () => { monsters.wait = 1e9; };
  return { game, world, player, monsters, active, run, put, noMore, said, sent, shared };
}

{ // Every kind builds, on few draw calls, and its numbers match the server's.
  const server = readFileSync(new URL('../deploy/free-play/worldsvc/freeplay_monsters.py', import.meta.url), 'utf8');
  const limits = server.match(/KINDS, MOODS, MAX_ROWS = (\d+), (\d+), (\d+)/).slice(1).map(Number);
  assert.deepEqual(limits, [MONSTERS.length, Object.keys(MOOD).length, MAX_ROWS]);
  const r = rig();
  for (const { id, h } of MONSTERS) {
    const m = r.put(id, 9), size = new THREE.Box3().setFromObject(m.rig.group);
    let meshes = 0; m.rig.group.traverse(node => { if (node.isMesh) meshes++; });
    assert(meshes <= 6, `${id} is cheap to draw`);
    assert(size.min.y > TOP - .1 && size.max.y > TOP + h * .8 && size.max.y < TOP + 2.2, `${id} stands on the ground`);
  }
  r.monsters.dispose(); assert.equal(r.monsters.group.children.length, 0);
}

{ // Night brings a few, outdoors and out of reach; day brings none.
  const day = rig({ night: false }); day.run(20); assert.equal(day.monsters.own.length, 0);
  const r = rig(); r.game.settings.monsterSafe = true; r.run(90);
  assert(r.monsters.own.length >= 3 && r.monsters.own.length <= 6, 'a few at a time');
  assert(new Set(r.monsters.own.map(m => m.kind)).size >= 3, 'a mixture');
  for (let i = 0; i < 20; i++) { const s = spawnSpot(r.world, r.player.pos); assert(flat(s, r.player.pos) > 20 && s.y === TOP); }
  for (let x = -45; x < 45; x++) for (let z = -45; z < 45; z++) r.world.set(x, FLOOR + 6, z, B.PLANKS);
  assert.equal(spawnSpot(r.world, r.player.pos), null, 'never on a roof or indoors');
  r.game.sleep.night = false; r.run(40);
  assert.equal(r.monsters.own.length, 0, 'all run away in the morning');
}

{ // Each kind chases, catches, knocks over and takes one heart at a time, until the faint.
  for (const { id } of MONSTERS) {
    const r = rig(); r.noMore(); r.put(id, 12);
    assert(r.run(12, () => r.monsters.victim.hearts < 5), `${id} catches a player standing still`);
    assert(r.player.vel.y > 5 && r.monsters.victim.tumble > 0, 'knocked over');
    r.monsters.victim.camera(); r.run(.5); assert.equal(r.monsters.victim.hearts, 4, 'a moment to get away');
  }
  const r = rig(); r.noMore(); r.put('skeleton', 4);
  assert(r.run(40, () => r.game.homes), 'five catches: faint'); assert.equal(r.monsters.victim.hearts, 5);
  assert.equal(r.player.health, 20, 'Free Play health itself is never touched');
  const hurt = rig(); hurt.noMore(); hurt.monsters.victim.caught({ kind: 0, pos: { x: 1, z: 0 } }); hurt.run(9); assert.equal(hurt.monsters.victim.hearts, 5, 'hearts grow back');
}

{ // "Leave me alone", bed, menus and flying keep a player safe; everyone else is still chased.
  for (const safe of [g => { g.settings.monsterSafe = true; }, g => { g.sleep.abed = true; }, g => { g.paused = true; }, g => { g.vehicles = { driving: true }; }, g => { g.player.pos.y += 9; }]) {
    const r = rig(); r.noMore(); safe(r.game); const m = r.put('barghest', 3); r.run(6);
    assert.equal(r.monsters.victim.hearts, 5); assert.notEqual(m.mood, MOOD.chase);
  }
  const peer = { pid: 'ajames', name: 'James', x: 14, y: TOP, z: .5 }, r = rig({ peers: [peer] });
  r.game.settings.monsterSafe = true; r.noMore(); const m = r.put('boggart', 4);
  r.run(2); assert.notEqual(m.mood, MOOD.chase, 'an older tab cannot be caught, so it is not chased');
  r.monsters.receive({ pid: 'ajames', safe: false, rows: [] }); r.run(1); assert.equal(m.mood, MOOD.chase);
  r.monsters.receive({ pid: 'ajames', safe: true, rows: [] }); r.run(1); assert.notEqual(m.mood, MOOD.chase);
}

{ // Walls stop them and stay whole; doors do not stop them.
  const room = r => { for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 0; y < 4; y++) if (y === 3 || Math.abs(x) === 3 || Math.abs(z) === 3) r.world.set(x, TOP + y, z, B.STONE); };
  const shut = rig(); shut.noMore(); room(shut); const before = shut.world.overrides.size;
  for (const { id } of MONSTERS) shut.put(id, 8, MONSTERS.findIndex(k => k.id === id) - 2); shut.run(20);
  assert.equal(shut.monsters.victim.hearts, 5, 'safe behind walls'); assert.equal(shut.world.overrides.size, before); assert.equal(shut.sent.length, 0);
  const open = rig(); open.noMore(); room(open);
  for (const y of [0, 1]) open.world.set(3, TOP + y, 0, DOOR_CLOSED_ID);
  open.put('skeleton', 9); assert(open.run(20, () => open.monsters.victim.hearts < 5), 'through the door');
  assert(isDoorBlock(open.world.getBlock(3, TOP, 0)), 'the door is still there'); assert.equal(open.world.getBlock(3, TOP, 1), B.STONE);
}

{ // Folk run away and are bowled over, then recover.
  for (const role of ['farmer', 'sheep']) {
    const r = rig({ folk: role }); r.noMore(); r.game.settings.monsterSafe = true; r.run(1.2);
    const f = r.game.population.customList()[0]; r.put('barghest', f.pos.x + 7, f.pos.z);
    assert(r.run(15, () => f.launch || f.recovery), `${role} is caught`); r.monsters.clear(); r.run(5); assert(!f.launch && !f.recovery && f.pos.y === TOP);
  }
}

{ // Weapons and bombs beat them, whoever fired; the crosshair finds them.
  const r = rig(); r.noMore(); r.game.settings.monsterSafe = true;
  const m = r.put('skeleton', 10), hit = (kind, fields) => r.monsters.struck({ kind, center: [Math.floor(m.pos.x), TOP, 0], ...fields });
  const eye = { x: .5, y: TOP + 1.6, z: .5 }, dir = new THREE.Vector3(m.pos.x - eye.x, TOP + .9 - eye.y, m.pos.z - eye.z).normalize();
  assert.equal(r.monsters.aim(eye, dir, 50).y, FLOOR); assert.equal(r.monsters.aim(eye, dir, 5), null); assert.equal(r.monsters.aim(eye, { x: 0, y: 0, z: 1 }, 50), null);
  hit('weapon', { weapon: 'plasma', snapshot: true }); hit('edit', {}); r.monsters.struck({ kind: 'weapon', weapon: 'plasma', center: [40, TOP, 0] }); assert.equal(m.health, 3);
  hit('weapon', { weapon: 'plasma' }); hit('weapon', { weapon: 'machinegun' }); assert.equal(m.mood, MOOD.hurt);
  hit('weapon', { weapon: 'plasma' }); assert.equal(m.mood, MOOD.beaten); r.run(2); assert.equal(r.monsters.own.length, 0); assert(r.said.some(t => t.includes('fell to bits')));
  const p = r.put('pudding', 10); r.monsters.struck({ kind: 'weapon', weapon: 'gravity', center: [12, TOP, 0] }); assert(p.launch, 'flung'); r.run(4); assert.equal(p.pos.y, TOP);
  r.monsters.struck({ kind: 'blast', bomb: 'grenade', center: [Math.floor(p.pos.x), TOP, Math.floor(p.pos.z)] }); assert.equal(p.mood, MOOD.beaten);
}

{ // Traps catch them.
  for (const [trap, check] of [[SPRING_ID, m => m.launch && m.health === 3], [STICKY_ID, m => m.recovery > 2 && m.health === 4]]) {
    const r = rig(); r.noMore(); r.active.traps.quiet = 0; for (let z = -4; z <= 4; z++) r.world.set(5, FLOOR, z, trap);
    const m = r.put('pudding', 9); assert(r.run(15, () => check(m)), `trap ${trap} works`);
  }
  const r = rig(); r.noMore(); for (let z = -4; z <= 4; z++) r.world.set(5, FLOOR, z, CAGE_ID);
  const m = r.put('boggart', 9); assert(r.run(15, () => m.mood === MOOD.caged), 'caged'); r.run(10);
  assert.equal(m.mood, MOOD.caged); assert.equal(r.monsters.victim.hearts, 5); assert.equal(r.world.getBlock(Math.floor(m.pos.x) + 1, TOP, Math.floor(m.pos.z)), BARS_ID);
}

{ // A fire cage sets a monster alight, then burns away: it chases again by night and hides by day.
  const r = rig(); r.noMore(); for (let z = -4; z <= 4; z++) r.world.set(5, FLOOR, z, FIRE_CAGE_ID);
  const m = r.put('boggart', 9); assert(r.run(15, () => m.mood === MOOD.caged)); r.run(.5);
  assert(r.active.traps.fire.alight.has(m)); assert(r.run(8, () => m.mood !== MOOD.caged), 'let go'); assert.equal(m.health, 2);
  r.game.sleep.night = false; r.run(30); assert.equal(r.monsters.own.length, 0);
}

{ // Caught ones stay caught: through the morning, from far away, and after coming back.
  const stored = new Map(); globalThis.localStorage = { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
  const walls = (r, x0, size, high, id, floor = TOP) => { for (let x = 0; x <= size; x++) for (let z = 0; z <= size; z++) if (x % size === 0 || z % size === 0) for (let y = 0; y < high; y++) r.world.set(x0 + x, floor + y, z - 2, id); };
  const bars = (r, x) => { for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) r.world.set(x + dx, TOP, dz, BARS_ID); };
  const r = rig(); r.noMore(); r.game.settings.monsterSafe = true; for (let z = -4; z <= 4; z++) r.world.set(5, FLOOR, z, CAGE_ID);
  r.game.settings.monsterSafe = false; const caged = r.put('boggart', 9); assert(r.run(15, () => caged.mood === MOOD.caged), 'caged'); r.game.settings.monsterSafe = true;
  walls(r, 20, 5, 2, B.STONE); const jailed = r.put('pudding', 22.5); // a home-made jail
  for (let x = 30; x < 33; x++) for (let z = -1; z < 2; z++) for (let y = 0; y < 3; y++) r.world.set(x, FLOOR - y, z, B.AIR);
  const pit = r.put('ghost', 31.5); pit.pos.y = FLOOR - 2; // a pit
  walls(r, -20, 5, 1, B.STONE); const loose = r.put('skeleton', -17.5); // low walls hold nothing
  walls(r, -30, 5, 2, B.STONE); for (const y of [0, 1]) r.world.set(-25, TOP + y, 0, DOOR_CLOSED_ID); const doored = r.put('turnip', -27.5);
  r.run(2); r.game.sleep.night = false; r.run(60);
  assert.deepEqual(r.monsters.own.map(m => m.n), [caged, jailed, pit].map(m => m.n), 'only the caught ones are left'); assert(!loose.rig && !doored.rig);
  assert(r.monsters.own.every(m => m.mood === MOOD.caged));
  r.player.pos.x = 300; r.run(3); assert.equal(r.monsters.own.length, 3, 'they wait while their catcher is away'); r.player.pos.x = .5; r.run(1);

  const back = rig({ night: false }); back.noMore(); back.game.settings.monsterSafe = true; back.world.applyEdits([...r.world.overrides.cells()]); back.run(20);
  assert.deepEqual(back.monsters.own.map(m => m.kind), [caged, jailed, pit].map(m => m.kind), 'back after closing the page');
  back.monsters.clear(); back.run(5); assert.equal(back.monsters.own.length, 3, 'back after reconnecting');
  const b = back.monsters.own[0]; back.world.set(Math.floor(b.pos.x) + 1, TOP, Math.floor(b.pos.z), B.AIR); back.run(60);
  assert.equal(back.monsters.own.length, 2, 'broken out by day: it runs away');
  back.monsters.clear(); back.game.connection.epoch = 2; back.run(2); assert.equal(back.monsters.own.length, 0, 'a fresh moor has none'); stored.clear();

  const full = rig(); full.game.settings.monsterSafe = true; full.noMore();
  for (let i = 0; i < 12; i++) { bars(full, 10 + i * 3); full.put('boggart', 10.5 + i * 3); }
  full.run(2); full.monsters.wait = 0; full.run(90);
  assert(full.monsters.own.filter(m => !m.held).length >= 3, 'a full jail does not stop new ones coming');
  assert(full.monsters.own.filter(m => m.held).length >= 12); // another may climb into one of these low cages
  assert(full.shared.every(s => s.rows.length <= MAX_ROWS));
  delete globalThis.localStorage;
}

{ // Morning: nobody dies or vanishes in view. Each one runs until it is out of sight.
  for (const { id } of MONSTERS) {
    const r = rig(); r.noMore(); const m = r.put(id, 5); r.run(.2); r.game.sleep.night = false;
    let last = 0; const puffs = []; r.monsters.puff = () => puffs.push(1);
    assert(r.run(30, () => { if (m.rig) { last = flat(m.pos, r.player.pos); assert(m.mood < MOOD.hiding); assert.equal(m.rig.inner.scale.y, 1); } return !m.rig; }), `${id} gets away`);
    assert(last > 55, `${id} was far away before it went`); assert.equal(puffs.length, 0); assert.equal(r.monsters.victim.hearts, 5, 'too scared to catch anybody');
  }
  // It keeps clear of the other player too, and does not go while they can see it.
  const peer = { pid: 'ajames', name: 'James', x: 50, y: TOP, z: .5 }, two = rig({ peers: [peer] }); two.noMore(); two.game.settings.monsterSafe = true;
  const t = two.put('boggart', 20); two.game.sleep.night = false;
  assert(two.run(60, () => { if (t.rig) two.near = Math.min(flat(t.pos, peer), flat(t.pos, two.player.pos)); return !t.rig; }), 'slips out from between two people'); assert(two.near > 55, 'out of sight of both');
}

{ // One that cannot get away stays, even if everyone leaves and comes back, and goes when it can.
  const r = rig(); r.noMore(); r.game.settings.monsterSafe = true;
  for (let x = 4; x <= 24; x++) for (let z = -10; z <= 10; z++) if (x === 4 || x === 24 || Math.abs(z) === 10) for (let y = 0; y < 3; y++) r.world.set(x, TOP + y, z, B.STONE);
  const m = r.put('skeleton', 14); r.run(1); r.game.sleep.night = false; r.run(90);
  assert(r.monsters.own.length === 1 && m.rig, 'still there'); assert(!m.held, 'the yard is too big to count as a cage'); assert(m.pos.x > 4 && m.pos.x < 24 && Math.abs(m.pos.z) < 10);
  assert(r.run(60, () => m.fleeing.rest > 5)); const at = { ...m.pos }; r.run(4); assert(flat(at, m.pos) < .1, 'stands still');
  r.player.pos.x = 300; r.run(20); r.player.pos.x = .5; r.run(1); assert(r.monsters.own.length === 1 && m.rig, 'still there afterwards');
  for (let y = 0; y < 3; y++) for (let z = -2; z <= 2; z++) r.world.set(24, TOP + y, z, B.AIR);
  assert(r.run(120, () => !m.rig), 'finds the gap');
  const again = rig(); again.noMore(); const n = again.put('boggart', 9); again.game.sleep.night = false; again.run(1); again.game.sleep.night = true; again.run(1); assert.equal(n.mood, MOOD.chase, 'brave again at night');

  // Shut in a house with the player outside its only door: it uses the door.
  const h = rig(); h.noMore(); h.game.settings.monsterSafe = true;
  for (let x = 6; x <= 12; x++) for (let z = -3; z <= 3; z++) for (let y = 0; y < 4; y++) if (y === 3 || x === 6 || x === 12 || Math.abs(z) === 3) h.world.set(x, TOP + y, z, B.STONE);
  for (const y of [0, 1]) h.world.set(6, TOP + y, 0, DOOR_CLOSED_ID);
  const i = h.put('turnip', 9.5); h.game.sleep.night = false; assert(h.run(120, () => !i.rig), 'out of the door and away');
}

{ // The other player sees them, and silence or nonsense removes or ignores them.
  const a = rig(), b = rig(); a.noMore(); b.noMore(); a.game.settings.monsterSafe = true;
  const m = a.put('ghost', 9); a.run(1); const news = a.shared.at(-1); assert.equal(news.safe, true); assert.deepEqual(news.rows[0].slice(0, 2), [m.n, m.kind]); assert.equal(monsterRow(m).length, 7);
  const from = rows => ({ pid: 'ajames', safe: false, rows });
  b.monsters.receive(from(news.rows)); assert.equal(b.monsters.list.length, 1);
  b.player.pos.x = m.pos.x; b.player.pos.z = m.pos.z; b.run(.2); assert.equal(b.monsters.victim.hearts, 4, 'and can be caught by them');
  b.run(4); assert.equal(b.monsters.list.length, 0, 'dropped after silence');
  for (const bad of [from([[1, 99, 0, 0, 0, 0, 0]]), from([[1, 1, NaN, 0, 0, 0, 0]]), from(Array(9).fill(news.rows[0])), { pid: 3, safe: true, rows: [] }, null]) assert(!validMonsters(bad));
}

{ // Only sent to a server that offers it, so an older server never complains.
  class Socket { constructor() { this.readyState = 1; this.sent = []; Socket.last = this; } send(text) { this.sent.push(JSON.parse(text)); } close() {} }
  const got = [], auth = { acct: 'abc123', name: 'Henry', room: FREEPLAY.room, token: 'synthetic-fixture-token' };
  const c = new FreeplayConnection(auth, { state() {}, error(e) { throw Error(e); }, transaction() {}, monsters: v => got.push(v) }, Socket);
  for (const monsters of [undefined, true]) {
    c.connect();
    c.receive({ type: 'init', protocol: 1, contentVersion: 8, minContentVersion: 8, freeplay: true, room: FREEPLAY.room, seed: FREEPLAY.seed, epoch: 1, revision: 0, count: 0, vehicleCount: 0, npcCount: 0, history: [], players: [], clock: 1, monsters });
    c.receive({ type: 'ready', epoch: 1, revision: 0 });
    assert.equal(c.monsters(false, []), !!monsters);
  }
  assert.deepEqual(Socket.last.sent.at(-1), { type: 'monsters', epoch: 1, safe: false, rows: [] });
  c.receive({ type: 'monsters', epoch: 1, pid: 'ax', safe: true, rows: [] }); c.receive({ type: 'monsters', epoch: 2, pid: 'ax', safe: true, rows: [] }); assert.equal(got.length, 1);
  c.dispose();
}
console.log('Free-play monsters: PASS (spawning, chasing, hearts, opting out, doors and walls, folk, weapons, traps, sharing, dawn, staying caught).');
