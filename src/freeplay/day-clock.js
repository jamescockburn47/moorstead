// The shared Free Play day. The server owns the clock (deploy/free-play/worldsvc/
// freeplay_clock.py); this keeps it ticking smoothly between server messages.
// `total` counts days: the whole part is the day, the fraction the time (0 = midnight).
import { seasonStateAtPhase } from '../season.js';

export const DAY_SECONDS = 1200; // twenty minutes; must match freeplay_clock.py
export const NIGHT_ENDS = 0.18, NIGHT_STARTS = 0.82; // must match freeplay_clock.py
// The moor keeps its summer colours, but the sun follows the equinox: a midsummer
// sun would leave only three minutes of night in a twenty-minute day.
const SUN_PHASE = 0.125;

export const sunSeason = season => ({ ...(season || seasonStateAtPhase(SUN_PHASE)), yearPhase: SUN_PHASE });
export const isNightAt = time => time < NIGHT_ENDS || time >= NIGHT_STARTS;

// When villagers sit down to eat: long enough to eat, play and sing, and never at night.
export const MEALS = Object.freeze([[.21, .33, 'breakfast', 'in the morning'], [.46, .58, 'dinner', 'at midday'], [.69, .81, 'supper', 'in the evening']]);
export const mealAt = time => MEALS.find(([from, to]) => time >= from && time < to)?.[2] || null;
export const nextMeal = time => { const [, , name, when] = MEALS.find(([from]) => time < from) || MEALS[0]; return { name, when }; };

const PARTS = [
  [NIGHT_ENDS, 'Night', '🌙'], [0.25, 'Dawn', '🌅'], [0.47, 'Morning', '☀️'], [0.54, 'Midday', '☀️'],
  [0.7, 'Afternoon', '☀️'], [NIGHT_STARTS, 'Evening', '🌇'], [1, 'Night', '🌙'],
];

export function describeTime(total) {
  const time = total - Math.floor(total), night = isNightAt(time);
  const [, part, icon] = PARTS.find(([end]) => time < end);
  // Ten-minute steps: a game minute lasts under a second.
  const minutes = Math.floor(time * 144 + 1e-6) * 10 % 1440, hour = Math.floor(minutes / 60);
  const clock = (hour % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0') + (hour < 12 ? ' am' : ' pm');
  const wait = ((night ? NIGHT_ENDS : NIGHT_STARTS) - time + 1) % 1 * DAY_SECONDS;
  const left = Math.max(1, Math.round(wait / 60));
  const next = (night ? 'morning' : 'night') + ' in ' + left + (left === 1 ? ' minute' : ' minutes');
  return { time, night, part, icon, clock, next, text: `${icon} ${part} · ${clock} · ${next}` };
}

export class DayClock {
  constructor(now = () => performance.now()) {
    this.now = now; this.shared = false;
    // Until the server answers, the wall clock keeps the day moving.
    this.base = Date.now() / 1000 / DAY_SECONDS; this.at = now();
  }
  sync(total) {
    if (!Number.isFinite(total) || total < 0) return false;
    this.base = total; this.at = this.now(); this.shared = true; return true;
  }
  total() { return this.base + (this.now() - this.at) / 1000 / DAY_SECONDS; }
}
