// Villagers with a job as a waiter. A player asks them; from then on they look after the tables
// where they were asked: they go round the guests, ask what each would like, fetch it and serve it.
// One works when it is quiet, and more of those hired join in as the tables fill up.
// Folk walk separately in every browser, so the dishes they carry are only drawn, never built:
// serving a meal does not fill the shared world, or the Undo list, with plates.
import { isNightAt, mealAt } from './day-clock.js';
import { TABLE_ID, foodById } from './table-blocks.js';
import { findTables, cellKey } from './table-plan.js';
import { findVoxelPath, isStandable } from './npc-pathfind.js';
import { npcRoleById } from './npc-catalogue.js';
import { walkPath } from './path-walk.js';
import { TableWay } from './table-way.js';
import { hired, wantsWaiter, endsJob, asksJob, say } from './staff-talk.js';
import { poseDiner, resetDiner, wear } from './table-props.js';

export const MAX_WAITERS = 4, GUESTS_EACH = 4;
export const waitersNeeded = (guests, night = false) => guests ? Math.min(MAX_WAITERS, Math.ceil(guests / GUESTS_EACH)) : night ? 0 : 1;
const SITE_RANGE = 48, SPREAD = 16, LOOK = .5, REBUILD = 3, HEARD = 30, EAT_TIME = 32, PATIENCE = 130; // blocks and seconds
const STORE = 'moorstead-fp-waiters-v1';
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const keyOf = p => cellKey(Math.floor(p.x), Math.floor(p.y + .05), Math.floor(p.z));
const sameSite = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]) < SPREAD && Math.abs(a[1] - b[1]) < 3;

export class TableStaff {
  constructor(folk) { this.folk = folk; this.sites = []; this.dishes = new Map(); this.look = 0; this.served = 0; this.known = null; }
  get game() { return this.folk.game; }
  say(m, kind, facts = {}, seconds = 3.2) {
    const text = say(kind, facts, this.folk.random);
    if (flat(m.pos, this.game.player.pos) < HEARD) this.game.npcChat?.speak(m, text, seconds, { speakVoice: true });
  }

  // ---- Having the job -------------------------------------------------------------------
  hired() {
    const pop = this.game.population;
    if (this.known !== pop) { this.known = pop; const kept = this.stored(); for (const m of pop.members) if (kept[m.id]) m.job = { kind: 'waiter', at: kept[m.id] }; }
    return pop.allMembers().filter(m => m.job?.kind === 'waiter');
  }
  // The server remembers the job of anybody a player made. Folk who came with the moor are not
  // on the server, so this browser remembers theirs.
  stored() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
  employ(m, at) {
    m.job = at && { kind: 'waiter', at };
    if (m.custom) this.game.activeBlocks?.traps.queue(0, () => this.game.send('npc-job', { npcId: m.id, job: at ? 'waiter' : null, at }));
    else try { const kept = this.stored(); if (at) kept[m.id] = at; else delete kept[m.id]; localStorage.setItem(STORE, JSON.stringify(kept)); } catch { /* only until the page closes */ }
    this.look = 0;
  }
  // What they say when asked to start or stop, or about the job. Null when it is about something else.
  answer(m, message, player) {
    const mine = m.job?.kind === 'waiter', place = mine ? this.siteOf(m)?.name : null;
    if (mine && endsJob(message)) { this.stop(m); this.employ(m, null); return say('ended', { player }, this.folk.random); }
    if (wantsWaiter(message)) {
      if (npcRoleById(m.role)?.mounted) return say('mounted', {}, this.folk.random);
      const at = this.nearestTable(this.game.player.pos);
      if (!at) return say('noTables', {}, this.folk.random);
      if (mine && sameSite(m.job.at, at)) return say('already', { player }, this.folk.random);
      if (this.hired().filter(o => o !== m && sameSite(o.job.at, at)).length >= MAX_WAITERS) return say('full', {}, this.folk.random);
      this.stop(m); if (m.dining) this.folk.leave(m, { rest: 1 });
      this.employ(m, at);
      const name = this.folk.waiter.placeName({ x: at[0] + .5, y: at[1], z: at[2] + .5 }, true);
      return say(this.night() ? 'hiredNight' : 'hired', { player, at: name ? ' at ' + name : '' }, this.folk.random);
    }
    if (mine && asksJob(message)) return say('job', { at: place ? ' at ' + place : '' }, this.folk.random);
    return m.serving && hired.test(message) ? say('together', {}, this.folk.random) : null;
  }
  nearestTable(pos) {
    let best = null;
    for (const at of this.game.world.overrides.find(TABLE_ID)) {
      const d = Math.hypot(at[0] + .5 - pos.x, at[2] + .5 - pos.z), up = Math.abs(at[1] - pos.y);
      if (d < SITE_RANGE && up < 16 && (!best || d + up * 3 < best.d)) best = { d: d + up * 3, at: [...at] };
    }
    return best?.at || null;
  }
  night() { return isNightAt(this.folk.time()); }

  // ---- The places they look after ------------------------------------------------------
  siteOf(m) { return this.sites.find(site => site.team.includes(m)); }
  siteAt(table) { return this.sites.find(site => [...table.cells.keys()].some(k => site.cells.has(k))); }
  // True when somebody is at work here, so guests may sit down at a bare table.
  covers(table) { return !!this.siteAt(table)?.crew.length; }
  meal() { const name = mealAt(this.folk.time()); return name && Math.floor(this.game.connection.dayClock.total()) + name; }
  wantsAsking(g) { return !this.folk.waiter.orders.has(g) && !g.served && !(g.noServe > this.folk.clock); }
  // Guests who have not been asked yet: the table waits for them, though not for ever.
  expecting(party) {
    return this.covers(party) && [...party.guests.keys()].some(g => g.dining && this.wantsAsking(g) && this.folk.clock - (g.dining.since ??= this.folk.clock) < PATIENCE);
  }
  parties(site) { return this.folk.parties.filter(p => this.siteAt(p) === site); }
  guests(site) { return this.parties(site).flatMap(p => [...p.guests.keys()]); }

  lookAround(pos) {
    const old = this.sites, { world } = this.game; this.sites = [];
    for (const m of this.hired()) {
      const { at } = m.job;
      if (Math.hypot(at[0] - pos.x, at[2] - pos.z) > SITE_RANGE) continue;
      const shared = this.sites.find(site => sameSite(site.at, at));
      if (shared) { if (shared.team.length < MAX_WAITERS) shared.team.push(m); continue; }
      const site = old.find(s => sameSite(s.at, at)) || { at, built: -Infinity, way: new TableWay() };
      site.team = [m]; this.sites.push(site);
    }
    for (const site of this.sites) {
      if (this.folk.clock - site.built > REBUILD) this.plan(site, world);
      site.crew = site.team.filter(m => m.serving);
    }
    for (const m of this.hired()) if (m.serving && !this.siteOf(m)?.cells.size) this.stop(m);
    this.sites = this.sites.filter(site => site.cells.size && site.spots.length);
    this.rota();
  }
  // The floor round the tables, and where to wait and fetch food: a counter without chairs if
  // there is one, otherwise a little way from the tables.
  plan(site, world) {
    const [ax, ay, az] = site.at; site.built = this.folk.clock;
    site.cells = new Map([...world.overrides.find(TABLE_ID)].filter(([x, y, z]) => Math.hypot(x - ax, z - az) < SPREAD && Math.abs(y - ay) < 3).map(at => [cellKey(...at), at]));
    const tables = findTables(world, { x: ax, y: ay, z: az }, 0, [site]), places = tables.flatMap(t => [...t.places.values()]);
    const floor = new Map(), add = (x, y, z) => { const k = cellKey(x, y, z); if (!floor.has(k) && isStandable(world, x, y, z)) { floor.set(k, { x: x + .5, y, z: z + .5 }); return true; } return floor.has(k); };
    for (const place of places) { const way = place.ways[0]; add(Math.floor(way.x), way.y, Math.floor(way.z)); }
    for (const p of floor.values()) { // a Map also visits what is added on the way
      if (floor.size > 900) break;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = Math.floor(p.x) + dx, z = Math.floor(p.z) + dz;
        if (Math.hypot(x - ax, z - az) < SPREAD + 3) for (const dy of [0, 1, -1]) if (Math.abs(p.y + dy - ay) < 4 && add(x, p.y + dy, z)) break;
      }
    }
    site.floor = floor;
    site.taken = new Set(places.flatMap(p => p.seat ? p.ways.map(keyOf) : [keyOf(p)]));
    const seats = places.filter(p => p.seat), all = [...site.cells.values()].map(([x, , z]) => ({ x: x + .5, z: z + .5 }));
    site.middle = all.reduce((s, c) => ({ x: s.x + c.x / all.length, z: s.z + c.z / all.length }), { x: 0, z: 0 });
    const counters = tables.filter(t => { const n = [...t.places.values()].filter(p => p.seat).length; return !n || t.cells.size >= n * 6; }).flatMap(t => [...t.cells.values()].map(([x, , z]) => ({ x: x + .5, z: z + .5 })));
    const busy = [...seats, ...all], gap = p => Math.min(...busy.map(b => flat(b, p))), far = p => Math.min(...seats.map(s => flat(s, p)), 9);
    const open = [...floor.entries()].filter(([k]) => !places.some(p => p.seat && p.ways.some(w => keyOf(w) === k))).map(([, p]) => ({ ...p, bar: seats.length > 0 && counters.some(c => flat(c, p) < 1.2), gap: gap(p), far: far(p) }));
    open.sort((a, b) => b.bar - a.bar || (a.bar ? b.far - a.far : Math.abs(a.gap - 3) - Math.abs(b.gap - 3)) || a.x - b.x || a.z - b.z);
    site.spots = [];
    for (const p of open) if (site.spots.length < MAX_WAITERS && site.spots.every(s => flat(s, p) > 1.2)) site.spots.push(p);
    const { x, z } = site.middle; site.name = this.folk.waiter.placeName({ x, y: ay, z }, true);
  }

  // Who should be working just now.
  rota() {
    for (const site of this.sites) {
      const need = waitersNeeded(this.guests(site).length, this.night());
      if (site.crew.length > need) { const idle = site.crew.find(m => !m.serving.task && m.serving.idle > 8); if (idle) { this.stop(idle, 4); site.crew = site.crew.filter(m => m !== idle); } }
      if (site.crew.length >= need) continue;
      const ready = site.team.filter(m => this.ready(m)).sort((a, b) => flat(a.pos || a.home, site.middle) - flat(b.pos || b.home, site.middle))[0];
      if (ready) this.start(ready, site);
    }
  }
  ready(m) {
    return !m.serving && !m.spawner && !m.launch && !m.recovery && !m.talking && !m.bed && !(m.huffTimer > 0) && !(m.staffRest > this.folk.clock) && !this.folk.waiter.orders.has(m) && !(m.served && m.dining);
  }
  start(m, site) {
    const used = new Set(site.crew.map(o => o.serving.spot)), spot = site.spots.find(s => !used.has(s)) || site.spots[0];
    if (m.dining) this.folk.leave(m);
    // Somebody far away, or with no way in on foot, comes in through the kitchen.
    if (!m.rig) {
      m.pos = { x: spot.x, y: spot.y, z: spot.z }; this.game.population.refresh = 0; return; // drawn there next, and then starts
    }
    m.goal = m.path = m.partner = m.routeQueue = null; m.state = 'pause'; m.timer = 1;
    m.serving = { site, spot, task: null, trip: null, next: null, wait: 0, after: null, carry: null, act: null, idle: 0, look: null, t: 0 };
    site.crew.push(m); m.currentActivity = `working as a waiter${site.name ? ' at ' + site.name : ''}`;
    if (!this.go(m, spot, null, this.wayIn(site, m.pos, spot))) this.appear(m, spot);
  }
  // From the street to one spot inside: the shared way as far as the restaurant, then across the floor.
  wayIn(site, pos, to) {
    const near = flat(pos, to) < 26 && Math.abs(pos.y - to.y) < 3 && this.reach(pos, to);
    if (near) return near;
    const way = site.way.from(pos), last = way && this.reach(way.at(-1), to);
    return last ? [...way, ...last] : null;
  }
  reach(pos, to) { const path = findVoxelPath(this.game.world, pos, to, { allowDoors: true, maxNodes: 1000 }); return path && flat(path.at(-1), to) < .1 ? path : null; }
  appear(m, spot) { m.pos.x = spot.x; m.pos.y = spot.y; m.pos.z = spot.z; m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true; }
  stop(m, rest = 0) {
    if (!m.serving) return;
    m.serving = null; m.staffRest = this.folk.clock + rest; m.socialCool = 6; resetDiner(m.rig);
    m.currentActivity = 'having a rest from waiting at tables';
    if (!m.goal && !m.launch) { m.state = 'pause'; m.timer = .5 + this.folk.random(); }
  }

  // Runs before everybody walks.
  update(dt, pos) {
    if ((this.look -= dt) <= 0) { this.look = LOOK; if (!this.game.applying) this.lookAround(pos); this.badges(); }
    for (const site of this.sites) if (site.crew.length) site.way.update(dt, this.game.world, site);
    for (const m of this.sites.flatMap(s => s.crew)) if (m.serving && (!m.rig || m.launch)) this.stop(m, 6);
    for (const [g, dish] of this.dishes) {
      if (g.dining?.party !== dish.party) { this.dishes.delete(g); continue; }
      if (g.talking) continue;
      if ((dish.crumb -= dt) <= 0) { dish.crumb = 2.2; if (!g.dining.act) dish.party.crumbs(g, dish.food.crumbs); }
      if ((dish.left -= dt) > 0) continue;
      this.dishes.delete(g); dish.party.top.clearDish(g);
      if (!dish.party.round || dish.party.round.kind === 'said') dish.party.say(g, say('finished', { food: dish.food.name.toLowerCase() }, this.folk.random), 'smile');
    }
  }
  // Waiters say so over their heads, on every player's screen.
  badges() {
    const { models } = this.game.population;
    for (const m of this.game.population.allMembers()) if (m.rig && !m.animal && !!m.rig.badged !== !!m.job) {
      const spec = npcRoleById(m.role); m.rig.badged = !!m.job;
      models.retag(m.rig, m.name, m.job ? 'Waiter' : spec?.name || m.role);
    }
  }

  // ---- At work --------------------------------------------------------------------------
  go(m, to, next, path = this.reach(m.pos, to)) {
    if (!path) return false;
    Object.assign(m.serving, { trip: { path, left: 40 + path.length, spot: { ...m.pos }, still: 0 }, next, to: keyOf(to), look: null }); return true;
  }
  // A free bit of floor beside this guest.
  beside(m, g) {
    const s = m.serving, others = new Set(s.site.crew.filter(o => o !== m).map(o => o.serving?.to)), here = keyOf(g.pos);
    const near = [...s.site.floor.entries()].filter(([k, p]) => k !== here && !others.has(k) && flat(p, g.pos) < 1.9 && Math.abs(p.y - g.pos.y) < 1.1)
      .map(([k, p]) => ({ p, cost: flat(p, m.pos) + flat(p, g.pos) * 2 + (s.site.taken.has(k) && !g.dining.party.places.get(g.dining.party.guests.get(g))?.seat ? 3 : 0) }));
    return near.sort((a, b) => a.cost - b.cost).slice(0, 3).map(row => row.p);
  }
  visit(m, g, next) { return this.beside(m, g).some(p => this.go(m, p, next)); }
  // Carry on with a task only while it still makes sense: guests get up, and players serve people too.
  sound(m) {
    const { task } = m.serving, g = task?.guest, order = this.folk.waiter.orders.get(g);
    return !!g?.dining && g.dining.party === task.party && g.dining.phase === 'there' && (task.step === 'ask' ? !order : order?.staff === true && order.food === task.food);
  }
  drop(m) { const s = m.serving; Object.assign(s, { task: null, trip: null, next: null, after: null, carry: null, act: null, wait: .6, look: null }); resetDiner(m.rig); }
  pause(m, seconds, after, look = null) { Object.assign(m.serving, { wait: seconds, after, look }); }

  // True while work is looking after this villager, so nothing else should move them.
  step(m, dt) {
    const s = m.serving;
    if (!s) return false;
    // A monster, a trap, hurt feelings or a player's request all come before work.
    if (m.recovery > 0 || m.huffTimer > 0 || m.goal) { this.stop(m, 15); return false; }
    if (m.talking) return false;
    s.t += dt;
    if (s.task && !this.sound(m)) this.drop(m);
    if (s.trip) {
      const went = walkPath(this.game, m, s.trip, dt);
      if (went === 'going') return true;
      s.trip = null;
      if (went === 'there') { const { next } = s; s.next = null; next?.(); }
      else if (s.task) { s.task.guest.noServe = this.folk.clock + 20; this.drop(m); }
      else this.appear(m, s.spot); // stuck on the way back: start again from the kitchen
      return true;
    }
    m.vel.x = m.vel.y = m.vel.z = 0; m.onGround = true;
    const face = s.look?.pos || s.look;
    if (face) { const gap = Math.atan2(face.x - m.pos.x, face.z - m.pos.z) - m.yaw; m.yaw += Math.atan2(Math.sin(gap), Math.cos(gap)) * Math.min(1, dt * 7); }
    if (s.wait > 0) { if ((s.wait -= dt) <= 0) { const { after } = s; s.after = null; after?.(); } return true; }
    if (s.task) this.carryOn(m, s); else this.choose(m, s, dt);
    return true;
  }
  choose(m, s, dt) {
    const claimed = new Set(s.site.crew.map(o => o.serving?.task?.guest)), { orders } = this.folk.waiter;
    const free = this.parties(s.site).flatMap(party => [...party.guests.keys()].filter(g => g.dining?.phase === 'there' && !g.talking && !claimed.has(g)).map(g => ({ g, party })));
    const near = (a, b) => flat(a.g.pos, m.pos) - flat(b.g.pos, m.pos);
    const left = free.filter(({ g }) => orders.get(g)?.staff).sort(near)[0], next = left || free.filter(({ g }) => this.wantsAsking(g)).sort(near)[0];
    if (next) { s.idle = 0; s.task = { guest: next.g, party: next.party, step: left ? 'fetch' : 'ask', food: orders.get(next.g)?.food }; return this.carryOn(m, s); }
    s.idle += dt;
    if (flat(m.pos, s.spot) > .5) { if (!this.go(m, s.spot, null)) this.appear(m, s.spot); return; }
    s.look = s.site.middle;
    const { player } = this.game;
    if (flat(player.pos, m.pos) < 6 && Math.abs(player.pos.y - m.pos.y) < 3) { s.look = player; if (!(s.site.greeted > this.folk.clock)) { s.site.greeted = this.folk.clock + 120; this.say(m, 'welcome', { to: s.site.name ? ' to ' + s.site.name : '', player: player.name }, 4); } }
  }
  carryOn(m, s) {
    const { task } = s, g = task.guest;
    const start = task.step === 'ask' ? this.visit(m, g, () => this.ask(m, s, g)) : task.step === 'fetch' ? this.go(m, s.spot, () => this.pause(m, .9, () => { s.carry = task.food; task.step = 'serve'; }))
      : this.visit(m, g, () => this.pause(m, .5, () => this.serve(m, s, g), g));
    if (!start) { g.noServe = this.folk.clock + 20; this.folk.waiter.orders.delete(g); this.drop(m); }
  }
  ask(m, s, g) {
    const { party } = s.task; party.stop(); party.speaker = m; s.act = 'note'; s.t = 0;
    party.round = { kind: 'said', all: party.sitting(), t: 0, beats: [[3]] }; // the table listens
    this.say(m, 'ask', { guest: g.name?.replace(/^(PC|Dr|Sir|Jarl) /, '').split(' ')[0] || 'love', at: s.site.name ? ' to ' + s.site.name : '' });
    this.pause(m, 2.8, () => {
      const { waiter } = this.folk, text = waiter.order(g, [], [], { ...waiter.sense(g), place: null }, false), order = waiter.orders.get(g);
      order.staff = true; s.task.step = 'fetch'; s.task.food = order.food; party.interrupt(g, text, 'smile');
      this.pause(m, 2.8, () => { s.act = null; resetDiner(m.rig); this.say(m, 'coming', { food: foodById(order.food).name.toLowerCase() }, 2.6); }, g);
    }, g);
  }
  serve(m, s, g) {
    const { party } = s.task, food = foodById(s.carry), { waiter } = this.folk, place = party.places.get(party.guests.get(g));
    s.carry = null; s.task = null; resetDiner(m.rig); this.served++;
    if (place) party.top.dish(g, place, party.y + 1, food.id);
    this.dishes.set(g, { party, food, left: EAT_TIME, crumb: 1 });
    waiter.enjoy(g, party, food, m.name?.replace(/^(PC|Dr|Sir|Jarl) /, '').split(' ')[0] || 'waiter');
    party.sound(300, 180, .08, .06, 'triangle'); this.pause(m, 1.6, null, g);
  }

  // After the ordinary walking pose.
  pose(m) {
    wear(m.rig, m.job ? 'apron' : null);
    const s = m.serving; if (s && (s.carry || s.act)) poseDiner(m.rig, { seat: false, act: s.act, t: s.t, carry: s.carry });
  }
  stats() {
    return { served: this.served, dishes: this.dishes.size, sites: this.sites.map(s => ({ name: s.name, team: s.team.map(m => m.name), spots: s.spots.map(({ x, y, z }) => ({ x, y, z })), guests: this.guests(s).length,
      crew: s.crew.filter(m => m.serving).map(m => ({ name: m.name, step: m.serving.task?.step || null, guest: m.serving.task?.guest.name || null, carry: m.serving.carry, x: m.pos.x, y: m.pos.y, z: m.pos.z })) })) };
  }
  clear() { for (const m of this.game.population?.allMembers() || []) this.stop(m); this.sites = []; this.dishes.clear(); this.look = 0; }
}
