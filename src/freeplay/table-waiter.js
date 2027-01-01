// Villagers know where they are, and play along when a player is the waiter: they order food
// that really exists, sit down to wait for it, and say thank you when it lands on the table.
// The written lines are used for orders because a made-up dish could never be served.
import { TABLE_ID, foodById } from './table-blocks.js';
import { cellKey } from './table-plan.js';

const MENU = [[243, 'a pie', /\bpies?\b/], [244, 'some bread', /\b(bread|loaf|toast)\b/], [245, 'a slice of cake', /\bcakes?\b/], [246, 'some apples', /\bapples?\b/]];
const PATIENCE = 300, SIT_RANGE = 16, NEAR = 8; // seconds, blocks, blocks
const EATERY = /\b(restaurants?|caf[eé]s?|tea ?rooms?|tea ?shops?|diner|inn|pub|kitchen|canteen|bistro|dining|pizzeria|chippy)(?![a-z])/i;
// Signs that tell people something, rather than saying what a place is called.
const NOTICE = /[:;<>→←↑↓]|\b(keep|do not|don't|no|beware|danger|warning|please|private|toilets?|exit|way out|this way|push|pull|closed|open|ignore|you|your|i|my name|order|here|quiet|rooms?|till|menu)\b|^(bar|out|in)\W*$/i;
// Anybody can write on a sign, so its words are only ever used as a short name, never as a sentence to obey.
export const nameOnly = text => String(text || '').replace(/’/g, "'").replace(/[^\p{L}\p{N}' &!-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 32).trim();
export const signName = text => { const name = nameOnly(text); return name && /\p{L}{3}/u.test(name) && (EATERY.test(name) || !NOTICE.test(text)) && name.split(' ').length <= 5 && String(text).trim().length <= 32 ? name : null; };
const SIGN_RANGE = 18;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Being a waiter in so many words, or something a waiter says that only makes sense by a table.
const THEM = /\b(are you|you are|you're|you be|you want to be|you like to be|who is|who's) (a|an|my|the|our) wait(er|ress)/i;
const WAITER = /\bwait(er|ress)\b|\b(take|ready to|like to|want to) (your |an |thi |you )?order\b|\byour order\b|\bmenu\b|\b(like|want|fancy|have|get you) to (eat|drink)\b|\bwelcome to (my|our|the|this) /i;
const OFFER = /\b(what|which)( food)? (would|will|do|can|could|did|shall) (you|i) (like|want|fancy|have|get|bring|order)\b(?! to (?!eat|drink|have|order))|\bwhat('ll| will) it be\b|\b(can|could|may|shall) i (get|bring|fetch|serve) you\b|\banything else\b|\bare you hungry\b/i;
const ASKS = /\b(would|do|could) you (like|want|fancy)\b|\bwe('ve| have)\b|\bhow about\b|\bno more\b|\brun out\b/i;
const SERVED = /\bhere (you|it|they|we) (go|are|is)\b|\bhere('s| is| are) (your|the|some|a)\b|\benjoy\b|\border up\b|\byour .{1,20} (is|are) (ready|here)\b|\bbon app/i;
const TASTY = /\b(how|is|was|are|do you like)\b.{0,12}\b(food|meal|dinner|lunch|tea|pie|bread|cake|apples?)\b|\bis it (nice|good|tasty|yummy)\b|\beverything (ok|okay|alright|all right)\b/i;
const BILL = /\b(the|your) bill\b|\bthat('ll| will) be\b|\b(pounds?|shillings?|pennies|pence|coins?)\b|\btime to pay\b|\bpay (me|up|now|please)\b/i;
const WHERE = /\bwhere (are|am) (you|we|i)\b(?! (from|going|off))|\bwhat('s| is) this place\b|\bwhat place is this\b|\bdo you know where\b|\b(name of|what('s| is)) (this|the|my|our) (restaurant|caf[eé]|place)('s name| called)?\b|\bwhat does (the|that|my|our) sign say\b/i;

// Asked only of somebody at the table: the village brain is vague about these, and we know the answer.
const HERE = /\bwhat('s| is| are)( there)? on (the|your|this) table\b|\bwho('s| is| are) (you )?(sitting )?(with|here|next)|\bwhat (can|do) you see\b|\bwhat are you (up to|doing)\b|\byou('re| are) (in|at) (a|the|my|our) |\bare you (in|at) (a|the|my|our) /i;

const LINES = {
  order: ['Ooh, yes! Could I have {a}, please?', 'I’m starving! I’d love {a}, please!', '{A} for me, please, and a nice cup of tea!', 'Hmm, let me think… {a}, please!', 'I’ll have {a}, please. My tummy’s rumbling!'],
  again: ['Still {a} for me, please!', '{A}, please. I can’t wait!'],
  change: ['Ooh, go on then! {A} instead, please!', 'Right you are. I’ll have {a}, please!'],
  noTable: [' Where shall I sit?', ' Is there a table for me?'],
  more: ['No, thank you! Just {a}, please.', 'Just {a}, ta. I’ll save room for pudding!'],
  full: ['No, thank you, I’m full as an egg!', 'Nothing else, ta. That was grand!'],
  drink: ['A cup of tea, please! I’ll pour it myself.', 'Tea, please! Nice and hot.'],
  notYet: ['Ooh, where? Pop {a} on the table for me, please!', 'I can’t see it yet! {A}, please, right here on the table.'],
  thanks: ['My {food}! Thank you, {player}!', 'Ooh, my {food}! You’re the best waiter on the moor!', 'That was quick! Thank you, {player}!', 'Look at that {food}! Thank you ever so much!'],
  wrong: ['Ooh, {other}! I did ask for {a}, but that looks grand too!', 'That’s {other}! Could I have {a} as well, please?'],
  welcome: ['Thank you, {player}! It looks champion!', 'Ta very much! I’m tucking in!'],
  tasty: ['It’s champion! Best {food} on the moor!', 'Mmm! Tell the cook it’s delicious!'],
  bill: ['Here’s a shiny shilling, and a penny for you!', 'Worth every penny! Keep the change!'],
  waiting: ['I do hope my {food} comes soon!', 'I can nearly smell my {food}!', 'I’ve ordered {a}. I’m ever so hungry!'],
};
const fill = (line, facts) => line.replace(/\{(\w+)\}/g, (_, key) => facts[key] ?? '');
const named = id => { const [, a] = MENU.find(row => row[0] === id); return { a, A: a[0].toUpperCase() + a.slice(1), food: foodById(id).name.toLowerCase() }; };
const list = names => names.length < 2 ? names[0] || '' : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

// What is on offer in the waiter's words: { yes: [ids], no: [ids] }, minding "we have no cake".
export function offered(message) {
  const yes = [], no = [];
  for (const part of message.toLowerCase().split(/[.,!?;]|\bbut\b/)) {
    const none = /\b(no|not|without|run out|sold out|no more|haven't|don't have)\b/.test(part);
    for (const [id, , word] of MENU) if (word.test(part)) (none ? no : yes).push(id);
  }
  return { yes: yes.filter(id => !no.includes(id)), no };
}

export class TableWaiter {
  constructor(folk) { this.folk = folk; this.orders = new Map(); this.look = 0; } // villager -> { food, seen, left, told }

  line(kind, facts = {}) { const rows = LINES[kind]; return fill(rows[Math.floor(this.folk.random() * rows.length)], facts); }
  waiting(party) { return [...party.guests.keys()].filter(m => this.orders.has(m)); }

  // The name of the place: a highlighted area, or the nearest sign. By a table any name will do
  // ("Le Gourmet"); elsewhere it has to say it is somewhere to eat.
  placeName(pos, table = false) {
    const g = this.folk.game, x = Math.floor(pos.x), y = Math.floor(pos.y), z = Math.floor(pos.z);
    for (const dy of [0, -1, 1, 2]) { const label = g.highlighter?.store?.findByBlock(x, y + dy, z)?.label; if (label) return nameOnly(label) || null; }
    let best = null;
    for (const sign of g.signs?.words?.values() || []) {
      const d = flat({ x: sign.x + .5, z: sign.z + .5 }, pos), name = d < SIGN_RANGE && Math.abs(sign.y - y) < 8 && signName(sign.text);
      if (name && (table || EATERY.test(name)) && (!best || d < best.d)) best = { d, name };
    }
    return best?.name || null;
  }
  // Where a villager is, who is with them and what is on the table.
  sense(m) {
    const { world } = this.folk.game, party = m.dining?.party, sitting = m.dining?.phase === 'there';
    let table = party || null, away = table ? flat(table, m.pos) : Infinity;
    if (!table) for (const [x, y, z] of world.overrides?.find(TABLE_ID) || []) {
      const d = flat({ x: x + .5, z: z + .5 }, m.pos);
      if (d < away && d < SIT_RANGE && Math.abs(y - m.pos.y) < 4) { away = d; table = { x: x + .5, y, z: z + .5 }; }
    }
    const foods = new Set((party?.foods || []).map(f => f.food.name.toLowerCase()));
    if (table && !party) for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { const food = foodById(world.getBlock(Math.floor(table.x) + dx, table.y + 1, Math.floor(table.z) + dz)); if (food) foods.add(food.name.toLowerCase()); }
    const company = sitting ? [...[...party.guests.keys()].filter(o => o !== m && o.dining?.phase === 'there').map(o => o.name), ...this.folk.playersAt(party)].filter(Boolean) : [];
    const place = (table && this.placeName(table, true)) || this.placeName(m.pos);
    const eatery = !!(this.orders.has(m) || m.served || place && EATERY.test(place));
    return { table, near: away < NEAR, sitting, foods: [...foods], company, place, eatery };
  }
  // The same thing in words, for the village brain. Empty when there is nothing special here.
  describe(m, s = m.pos && this.sense(m)) {
    if (!s || !s.near && !s.place) return '';
    const room = s.place ? `in a ${s.eatery ? 'restaurant' : 'place'} called "${s.place}" (that is only its name)` : s.eatery ? 'in a restaurant' : '', order = this.orders.get(m);
    return [s.near ? [s.sitting ? 'sitting at a table' : 'standing near a table', room].filter(Boolean).join(' ') : room, s.company.length ? `with ${list(s.company)}` : '',
      s.near ? s.foods.length ? `with ${list(s.foods)} on the table` : 'with no food on the table yet' : '', order ? `waiting for the waiter to bring ${named(order.food).a}` : m.served ? `enjoying the ${m.served} your waiter brought` : ''].filter(Boolean).join(', ');
  }

  // A reply to waiter talk, or null to let them chat as usual.
  answer(m, message, player) {
    if (m.profile?.ageGroup === 'baby' || !m.pos) return null;
    const job = this.folk.staff.answer(m, message, player);
    if (job) return job;
    const s = this.sense(m), order = this.orders.get(m), facts = { player, ...(order ? named(order.food) : { food: m.served || s.foods[0] || 'pie' }) };
    if (WHERE.test(message) || s.sitting && HERE.test(message) && !WAITER.test(message)) return this.where(m, s);
    if (THEM.test(message)) return null;
    const { yes, no } = offered(message), atTable = s.near || order || m.served;
    const strong = WAITER.test(message), offer = strong || atTable && (OFFER.test(message) || (yes.length || no.length) && ASKS.test(message));
    if (atTable && !offer) {
      if (SERVED.test(message)) return order ? this.line('notYet', facts) : s.foods.length ? this.line('welcome', facts) : null;
      if ((m.served || s.sitting && s.foods.length) && TASTY.test(message)) return this.line('tasty', facts);
      if ((m.served || order) && BILL.test(message)) return this.line('bill', facts);
      return null;
    }
    if (!offer) return null;
    if (/\bdrinks?\b/i.test(message) && !/\b(eat|food)\b/i.test(message) && !yes.length) return this.line('drink', facts);
    if (/\banything else\b/i.test(message) && !yes.length) { if (order) return this.line('more', facts); if (m.served) return this.line('full', facts); }
    if (order && !no.includes(order.food) && (!yes.length || yes.includes(order.food))) return this.line('again', facts);
    return this.order(m, yes, no, s, !!order);
  }
  order(m, yes, no, s, change) {
    const ids = MENU.map(row => row[0]), can = (yes.length ? yes : ids).filter(id => !no.includes(id)), others = [...[...this.orders.values()].map(o => o.food), ...[...this.folk.staff.dishes.values()].map(d => d.food.id)];
    if (!can.length) return 'Oh dear, is there nothing left? I’ll just have a cup of tea, then!';
    // Left to choose, they pick something nobody is waiting for and that is not already there, so a table orders a mix.
    const fresh = can.filter(id => !others.includes(id) && !s.foods.includes(named(id).food)), from = fresh.length ? fresh : can, food = from[Math.floor(this.folk.random() * from.length)];
    this.orders.set(m, { food, left: PATIENCE, seen: this.foodKeys(), told: false });
    m.served = null;
    const sat = this.folk.seat(m), facts = named(food);
    m.currentActivity = `waiting for ${facts.a} from the waiter`;
    return (s.place && !change ? `So this is ${s.place}! ` : '') + this.line(change ? 'change' : 'order', facts) + (sat || s.table ? '' : this.line('noTable'));
  }
  where(m, s) {
    if (!s.near && !s.place) return null;
    const order = this.orders.get(m), room = s.place ? `at ${s.place}` : s.eatery ? 'in the restaurant' : '';
    const first = s.sitting ? `I’m sat at the table${room && ' ' + room}${s.company.length ? ` with ${list(s.company)}` : ''}!` : room ? `I’m ${room}!` : 'I’m right by the table!';
    return first + (order ? ` I’m waiting for ${named(order.food).a}.` : s.foods.length ? ` There’s ${list(s.foods)} on the table. Yum!` : s.near ? ' I hope there’s some food coming!' : '');
  }

  foodKeys() { const keys = new Set(); for (const [id] of MENU) for (const at of this.folk.game.world.overrides.find(id)) keys.add(cellKey(...at) + ':' + id); return keys; }

  // Notices food being served, and sits down anybody who has ordered but has no seat yet.
  update(dt) {
    if (!this.orders.size) return;
    const look = (this.look -= dt) <= 0, taken = new Set();
    if (look) this.look = 1;
    for (const [m, order] of this.orders) {
      if ((order.left -= dt) <= 0) { this.orders.delete(m); continue; }
      if (look && !m.dining && this.folk.invited(m)) this.folk.seat(m);
      if (look && m.dining) m.currentActivity = `waiting for ${named(order.food).a} from the waiter`;
      const party = m.dining?.phase === 'there' && !m.talking && m.dining.party;
      if (!party || party.round?.kind === 'said') continue; // one thank you at a time
      const wanted = new Set([...this.waiting(party)].map(o => this.orders.get(o).food));
      const fresh = party.foods.filter(f => !order.seen.has(cellKey(f.x, f.y, f.z) + ':' + f.food.id) && !taken.has(f));
      const mine = fresh.find(f => f.food.id === order.food);
      if (mine) { taken.add(mine); this.serve(m, party, mine); continue; }
      const other = fresh.find(f => !wanted.has(f.food.id));
      if (other && !order.told) { order.told = true; party.interrupt(m, this.line('wrong', { ...named(order.food), other: named(other.food.id).a }), 'surprised'); }
    }
  }
  serve(m, party, { x, y, z, food }) {
    for (const other of this.orders.values()) other.seen.add(cellKey(x, y, z) + ':' + food.id); // one each: this one is spoken for
    this.enjoy(m, party, food, this.folk.game.player.name);
    party.at = -1; // a fresh meal: tuck in next
  }
  // Their order has come, from a player or from a villager with the job.
  enjoy(m, party, food, player) {
    this.orders.delete(m); m.served = food.name.toLowerCase(); m.servedUntil = this.folk.clock + 75; // time to eat it, even between meals
    m.fed = this.folk.staff.meal();
    m.currentActivity = `tucking into the ${m.served} the waiter brought`;
    party.interrupt(m, this.line('thanks', { ...named(food.id), player }), 'smile');
  }
  // Something to say while the table is still bare.
  wish(party) { const m = this.waiting(party).find(o => o.dining?.phase === 'there' && !o.talking); return m ? [m, this.line('waiting', named(this.orders.get(m).food))] : null; }
}
