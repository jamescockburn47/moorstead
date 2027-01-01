// What goes on at one table: tucking in, tea and cheers, chatting in turns, a game with a
// winner, and a song. Each of these is a list of moments in time, so they are easy to change.
import { SONGS, noticeNearby } from './table-talk.js';
import { TableTop } from './table-props.js';

const TURN = 3.4, HEARD = 30;
// After the last of these the party looks at the table again, and goes home if the food has gone.
export const ROUNDS = ['eat', 'tea', 'chat', 'game', 'chat', 'eat', 'natter', 'song'];
const TUNE = [392, 440, 494, 392, 494, 523, 587, 494];

export class TableParty {
  constructor(folk, table) {
    this.folk = folk; this.guests = new Map(); // villager -> place key
    this.top = new TableTop(folk.game.population.group);
    this.brought = 0; this.turn = 0; this.games = 0; this.at = -1; this.round = null;
    this.set(table);
  }
  set(table) { Object.assign(this, table); }

  sitting() { return [...this.guests.keys()].filter(m => m.dining?.phase === 'there' && !m.talking); }
  near() { const p = this.folk.game.player.pos; return Math.hypot(p.x - this.x, p.z - this.z); }

  facts() {
    const g = this.folk.game, pick = list => list[Math.floor(this.folk.random() * list.length)];
    const away = g.population.allMembers().filter(m => m.rig && !m.animal && !m.spawner && !this.guests.has(m) && m.profile?.ageGroup !== 'baby');
    const monsters = (g.monsters?.list || []).some(m => m.pos && Math.hypot(m.pos.x - this.x, m.pos.z - this.z) < 30);
    const time = (g.connection?.dayClock?.total?.() ?? .5) % 1;
    // Still waiting for the food to come: nobody says how nice it is.
    const bare = !this.foods.length && (this.folk.waiter.waiting(this).length || this.folk.staff.expecting(this));
    return { food: bare ? '' : (this.foods[0]?.food.name || this.lastFood || 'pie').toLowerCase().replace('apples', 'apple'), player: pick(this.folk.playersAt(this)) || g.player.name,
      who: pick(away)?.name.replace(/^(PC|Dr|Sir|Jarl) /, '').split(' ')[0], monsters, night: time < .18 || time >= .82, vehicle: !!g.vehicles?.vehicles?.size };
  }

  say(m, text, feeling = null, seconds = TURN + .4) {
    if (!m || !text || !this.guests.has(m)) return;
    if (this.speaker && this.speaker !== m) this.folk.game.npcChat?.clearBubble?.(this.speaker.id); // one voice at a time
    this.speaker = m; this.said = text;
    if (feeling) this.feel(m, feeling);
    if (this.near() < HEARD) this.folk.game.npcChat?.speak(m, text, seconds, { speakVoice: true });
  }
  feel(m, feeling) { if (m.mood !== 'grumpy' || feeling !== 'smile') { m.expression = feeling; m.exprTimer = 4; } }
  act(who, act) { for (const m of who) if (m.dining) { m.dining.act = act; m.dining.t = 0; this.top.show(m, !['drink', 'cheers'].includes(act)); } }
  sound(from, to, seconds, volume, type = 'sine') {
    const loud = volume * Math.max(0, 1 - this.near() / 26);
    if (loud > .004) this.folk.game.activeBlocks?._beep(from, to, seconds, loud, type);
  }
  crumbs(m, colour = 0xd99a45) {
    if (this.near() > HEARD) return;
    for (let i = 0; i < 3; i++) this.folk.game.activeBlocks?.spawnParticle(m.pos.x + Math.sin(m.yaw) * .4, this.y + 1.2, m.pos.z + Math.cos(m.yaw) * .4, (Math.random() - .5), .8 + Math.random(), (Math.random() - .5), colour, .5);
  }

  // Each returns a list of [seconds, what happens], ending with [seconds] alone.
  plan(kind, all) {
    const { talk, random } = this.folk, facts = this.facts(), from = this.turn++ % all.length;
    const next = i => all[(from + i) % all.length], beats = [], at = (time, run) => beats.push([time, run]);
    let time = 0;
    if (kind === 'eat') {
      const last = this.at > 0;
      at(0, () => this.act(all, 'eat')); at(.3, () => this.say(next(0), talk.say('eat', facts), 'smile'));
      for (const t of [.6, 2.3, 4]) at(t, () => all.forEach(m => this.crumbs(m, this.foods[0]?.food.crumbs)));
      if (last) at(4.6, () => { const ate = this.foods.slice(0, all.length > 4 ? 2 : 1); this.say(next(1), ate.length ? talk.say('finish', { food: ate[0].food.name.toLowerCase() }) : 'Yum!', 'smile'); ate.forEach(food => this.folk.eatUp(this, food, next(1))); });
      at(5.2, () => this.act(all, null)); time = last ? 8 : 5.6;
    } else if (kind === 'tea') {
      at(0, () => { this.act([next(0)], 'pour'); this.say(next(0), talk.say('pour', facts)); });
      all.forEach((m, i) => at(.8 + i * .45, () => { const place = this.places.get(this.guests.get(m)); if (place) this.top.mug(m, place, this.y + 1); this.sound(700 - i * 30, 500, .22, .05, 'triangle'); }));
      const poured = 1.4 + all.length * .45;
      at(poured, () => this.act([next(0)], null));
      at(poured + 1.4, () => { this.act(all, 'cheers'); this.say(next(1), talk.say('cheers', facts), 'smile'); });
      at(poured + 2.3, () => { for (const pitch of [2100, 2600]) this.sound(pitch, pitch * .8, .25, .06); if (all.length > 1) this.say(next(2), talk.say('reply', facts), 'smile'); });
      at(poured + 3.8, () => this.act(all, 'drink')); at(poured + 6.1, () => this.act(all, null)); time = poured + 6.6;
    } else if (kind === 'chat' || kind === 'natter') {
      if (all.length < 2) { at(0, () => this.say(next(0), talk.alone(facts))); return [...beats, [TURN + 2]]; }
      const thing = noticeNearby(this.folk.game.world, this, random), chat = talk.chat({ ...facts, thing });
      chat?.lines.forEach((line, i) => at(i * TURN, () => {
        // A joke is told by one and answered by another, then the teller has the last word.
        const last = i === chat.lines.length - 1, m = next(chat.kind === 'news' || all.length < 3 && !last ? i : i % 2);
        this.say(m, line, last ? 'laugh' : 'smile');
        if (last && chat.kind !== 'news') all.forEach(other => this.feel(other, 'laugh'));
      }));
      time = (chat?.lines.length || 0) * TURN + 1.4;
    } else if (kind === 'game') {
      if (all.length < 2) return [[.1]];
      const cell = this.clear.find(([x, , z]) => !this.foods.some(f => f.x === x && f.z === z));
      const dominoes = cell && this.games++ % 2 === 1, name = dominoes ? 'dominoes' : 'cards', hands = dominoes ? null : 'cards', goes = Math.min(12, Math.max(6, all.length * 2));
      at(0, () => this.say(next(0), talk.say(name, facts), 'smile')); at(2.2, () => this.act(all, hands));
      for (let i = 0; i < goes; i++) {
        at(3.2 + i, () => { this.act([next(i)], 'play'); if (cell) this.top.play(name, cell); this.sound(dominoes ? 900 : 380, dominoes ? 300 : 200, .05, .06, 'triangle'); if (i % 3 === 2) this.say(next(i + 1), talk.say('during', facts), null, 2.4); });
        at(4.1 + i, () => this.act([next(i)], hands));
      }
      const over = 3.6 + goes, winner = Math.floor(random() * all.length);
      at(over, () => { this.winner = all[winner]; this.act(all, null); this.say(all[winner], talk.say(dominoes ? 'winDominoes' : 'winCards', facts), 'laugh'); this.act([all[winner]], 'wave'); this.sound(520, 1040, .3, .06, 'triangle');
        all.forEach((m, i) => { if (i !== winner) this.feel(m, i % 2 ? 'surprised' : 'smile'); }); });
      at(over + 2.4, () => { this.act([all[winner]], null); this.say(all[(winner + 1) % all.length], talk.say('lose', facts)); });
      at(over + 4.6, () => this.top.clearGame()); time = over + 5;
    } else if (kind === 'song') {
      const song = talk.draw(SONGS, rows => this.foods.length || !/pie/.test(rows[0]));
      at(0, () => this.say(next(0), talk.say('sing', facts), 'smile')); at(2, () => this.act(all, 'bang'));
      song.forEach((line, i) => at(2.2 + i * 2.8, () => { this.say(next(i), line, 'laugh', 3); all.forEach(m => this.feel(m, 'laugh')); }));
      for (let i = 0; i < 32; i++) at(2.2 + i * .35, () => { const note = TUNE[(i + (i >> 3) * 3) % 8]; this.sound(note, note, .3, .035, 'triangle'); if (i % 2 === 0) this.sound(120, 60, .09, .09); });
      time = 2.2 + song.length * 2.8 + .6; at(time - .4, () => this.act(all, null));
    }
    return [...beats, [time]].sort((a, b) => a[0] - b[0]);
  }

  start(kind, all) { this.round = { kind, all, t: 0, beats: this.plan(kind, all) }; }
  // One thing said straight away, before the table carries on.
  interrupt(m, text, feeling) { this.stop(); this.round = { kind: 'said', all: this.sitting(), t: 0, beats: [[0, () => this.say(m, text, feeling)], [TURN + .2]] }; }
  // Somebody left or joined, or the food went: finish tidily and carry on with the next thing.
  stop() { if (this.round) this.act(this.round.all, null); this.top.clearGame(); this.round = null; }

  update(dt) {
    const all = this.sitting();
    if (this.foods.length) this.lastFood = this.foods[0].food.name;
    if (this.round && !this.round.all.every(m => this.guests.has(m) && !m.talking)) this.stop();
    if (this.round) {
      const r = this.round; r.t += dt;
      while (this.round === r && r.beats.length && r.beats[0][0] <= r.t) { const [, run] = r.beats.shift(); run?.(); }
      if (this.round === r && !r.beats.length) this.round = null;
      return;
    }
    if (!all.length) return;
    this.at++;
    if (this.at >= ROUNDS.length) this.at = 0;
    // The food has gone, and everybody has had their tea, game and song: time to go.
    if (this.at === 0 && !this.foods.length && !this.folk.waiter.waiting(this).length && !this.folk.staff.expecting(this) && !this.top.dishes.size) { this.folk.goHome(this); return; }
    const kind = ROUNDS[this.at];
    if (kind === 'eat' && !this.foods.length) { const wish = this.folk.waiter.wish(this); if (wish) this.interrupt(...wish, 'smile'); return; }
    if (kind === 'natter' && this.folk.natter(this, all)) return;
    this.start(kind, all);
  }
  dispose() { this.top.dispose(); }
}
