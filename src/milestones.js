// First-hour milestones for t' bairns' world. Each fires once, celebrates wi' a
// toast an' a chime, an' nudges t' next step — so earning feels like getting
// somewhere, not a grind. T' last rungs hand off to t' village quests.
//
// State lives on t' player (milestonesDone / milestonesSteered), so it rides t'
// normal save — through IndexedDB an' t' relay per-player save alike. T' bairns'
// world gets t' full ladder; every other world gets a light touch — just t'
// first three rungs (log → planks → bench) an' one notice-board steer, so a
// grown-up newcomer finds their feet wi'out being walked round by t' hand.
import { B, I } from './defs.js';

const MILESTONES = {
  first_log:    'Tha’s felled thi first tree! Make some planks frae t’ log (open thi pack wi’ <b>E</b>).',
  first_planks: 'Planks! Build wi’ these — or make sticks, then a joiner’s bench.',
  first_bench:  'A joiner’s bench — now tha can make proper tools. Stand near it an’ craft.',
  first_pick:   'Thi first pick! Now stone’s thine for t’ taking — dig down a bit.',
  into_stone:   'Tha’s hewing stone now. Cobble makes tougher tools than wood.',
  stone_tools:  'Gritstone tools — they’ll last thee a deal longer than wood.',
  first_light:  'A light! T’ dark things keep their distance frae a flame — grand at neet.',
  hot_scran:    'Summat warm in thi belly — cooked scran keeps thi strength up.',
  iron_won:     'Ironstone! Smelt it at t’ range an’ tha’s on thi way to iron tools.',
  iron_tools:   'Iron tools — top o’ t’ toolbox. Tha’s earned that, that tha has.',
  stood_ground: 'Tha saw it off! T’ moor’s a bit safer for thi pluck.',
  first_neet:   'Tha’s seen a neet through on t’ moors. Not bad, that — not bad at all.',
  flock_penned:    'Tha’s penned thi first stock! Keep 5 head in a fold an’ tha can register a farm at t’ Moorstead notice board.',
  farm_registered: 'Tha’s a registered farmer now! T’ parish has thi fold on t’ books.',
  first_drove:     'Tha droved a flock to market! That’s t’ best brass on t’ moor — an’ tha can do it again.',
};
const MILESTONES_VIKING = {
  first_log:    'Timber felled! Press <b>E</b> to open your pack and craft <b>Planks</b>.',
  first_planks: 'Hewn planks ready! Craft <b>Sticks</b> and a <b>Timber Workbench</b> next.',
  first_bench:  'Timber Workbench crafted — place it with <b>Right-Click</b>, stand beside it, and press <b>E</b> to forge tools.',
  first_pick:   'First pick crafted! Hew stone from the crags to forge tougher blades and picks.',
  into_stone:   'Stone hewn! Craft sturdy gritstone tools at your workbench.',
  stone_tools:  'Stone tools forged — strong enough for iron-rich seams.',
  first_light:  'Fire kindled! Night-terrors keep clear of live flame.',
  hot_scran:    'Hearth-cooked meat ready — restores your strength for the long trail.',
  iron_won:     'Iron ore won! Smelt it at a hearth firepit to forge true iron tools.',
  iron_tools:   'Iron tools forged — worthy of a Northumbrian jarl.',
  stood_ground: 'Foe vanquished! The moor is safer for your blade.',
  first_neet:   'You have seen a Northumbrian night through until dawn.',
  flock_penned:    'First livestock penned inside your fold!',
  farm_registered: 'Your steading is recognized across the Danelaw.',
  first_drove:     'Livestock traded at market — good hacksilver earned!',
};
const STEERS = new Set(['iron_tools', 'first_neet']);
const STEER_TEXT = 'T’ village folk have jobs for them as’ll do ’em — find a <b>notice board</b>, or have a word wi’ a villager who looks like they’ve summat on their mind.';
const STEER_TEXT_VIKING = 'Speak to Norse settlers with <b>T</b> for errands and rumours, or head to <b>Hvítrbýr</b> to sail the coastal longships (<b>F</b>).';
// t' grown-up worlds' short ladder: enough to reach a bench, then t' steer hands off
const ADULT_LITE = new Set(['first_log', 'first_planks', 'first_bench']);

export class Milestones {
  constructor(game) { this.game = game; }

  // t' bairns' world runs t' full ladder; everywhere else only t' lite rungs fire
  active(id) { return this.game.bairnLocked() || ADULT_LITE.has(id); }

  // when does t' one-off notice-board steer ride along? bairns: after t' late rungs;
  // adults: straight after t' bench, since that's t' end o' their ladder
  steersAfter(id) { return this.game.bairnLocked() ? STEERS.has(id) : id === 'first_bench'; }

  fire(id) {
    const p = this.game.player;
    if (!this.active(id) || !p) return;
    if (!p.milestonesDone) p.milestonesDone = [];
    if (p.milestonesDone.includes(id)) return;
    const vk = this.game && this.game.era === 'viking';
    const text = (vk && MILESTONES_VIKING[id]) || MILESTONES[id];
    if (!text) return;
    p.milestonesDone.push(id);
    // space celebrations out: chopping a log an' crafting planks in t' same breath
    // used to stack three toasts ower t' HUD — queue 'em ~5s apart instead
    const now = performance.now();
    const at = Math.max(now, this._nextToastAt || 0);
    this._nextToastAt = at + 5000;
    const show = () => {
      this.game.ui.toast('⭐ <b>' + text + '</b>', 7000, 'milestone');
      const a = this.game.audio;
      if (a) { if (a.craft) a.craft(); else if (a.pickup) a.pickup(); }
    };
    if (at - now < 50) show(); else setTimeout(show, at - now);
    if (this.steersAfter(id) && !p.milestonesSteered) {
      p.milestonesSteered = true;
      this._nextToastAt += 4500;
      setTimeout(() => this.game.ui.toast(vk ? STEER_TEXT_VIKING : STEER_TEXT, 9000, 'tip'), (at - now) + 4500);
    }
    if (this.game.saveNow) this.game.saveNow(false);
  }

  // ---- event mappings, called frae t' break / place / craft / smelt / kill paths ----
  onBreak(id) {
    if (id === B.LOG) this.fire('first_log');
    else if (id === B.STONE) this.fire('into_stone');
    else if (id === B.IRON_ORE) this.fire('iron_won');
  }
  onPlace(id) {
    if (id === B.TORCH || id === B.LANTERN) this.fire('first_light');
  }
  onCraft(out) {
    if (out === B.PLANKS) this.fire('first_planks');
    else if (out === B.BENCH) this.fire('first_bench');
    else if (out === I.W_PICK) this.fire('first_pick');
    else if (out === I.S_PICK || out === I.S_AXE || out === I.S_SHOVEL || out === I.S_SWORD) this.fire('stone_tools');
    else if (out === I.I_PICK || out === I.I_AXE || out === I.I_SHOVEL || out === I.I_SWORD) this.fire('iron_tools');
  }
  onSmelt(out) {
    if (out === I.IRON_INGOT) this.fire('iron_won');
    else if (out === I.COOKED_MUTTON || out === I.COOKED_GROUSE || out === I.COOKED_BEEF || out === I.COOKED_FISH) this.fire('hot_scran');
  }
  onKill(type) {
    if (type === 'barghest' || type === 'boggart' || type === 'greatbarghest') this.fire('stood_ground');
  }
  nightSurvived() { this.fire('first_neet'); }
}
