// The night monsters of Free Play: one row each. Append only, because `kind` numbers travel
// between browsers. The table size and MOOD must match freeplay_monsters.py on the server.
export const MONSTERS = Object.freeze([
  { id: 'boggart', name: 'Boggart', health: 2, speed: 3.1, h: 1.1, hw: .32, puff: 0x6b5a38,
    beaten: 'The boggart burst into a puddle of mud!', caught: 'Splat! A boggart got thee!' },
  { id: 'barghest', name: 'Barghest', health: 3, speed: 4.7, h: 1.2, hw: .4, puff: 0x34303c,
    beaten: 'The barghest whimpered and vanished in black smoke!', caught: 'Woof! The barghest bowled thee over!' },
  { id: 'skeleton', name: 'Skeleton', health: 3, speed: 3, h: 1.75, hw: .3, puff: 0xe8e0c8,
    beaten: 'The skeleton fell to bits. Rattle, clatter, clonk!', caught: 'Rattle rattle! A skeleton knocked thee flat!' },
  { id: 'turnip', name: 'Turnip Ghoul', health: 2, speed: 3.5, h: 1.6, hw: .32, puff: 0xb67ac0, hops: true,
    beaten: 'The Turnip Ghoul has been mashed!', caught: 'Boing! The Turnip Ghoul bounced on thee!' },
  { id: 'pudding', name: 'Pudding Beast', health: 5, speed: 2.1, h: 1.7, hw: .44, puff: 0xc98a3c,
    beaten: 'The Pudding Beast went splat. Gravy everywhere!', caught: 'Squelch! The Pudding Beast sat on thee!' },
  { id: 'ghost', name: 'Washing-Line Ghost', health: 3, speed: 3.3, h: 1.75, hw: .3, puff: 0xf4f4ff, floats: true,
    beaten: 'The Washing-Line Ghost was only a bedsheet after all!', caught: 'Whoooo! Smothered by a soggy bedsheet!' },
].map(Object.freeze));

// `hiding` is only sent by tabs older than v3.9.57; frightened ones now run away as `hurt`.
export const MOOD = Object.freeze({ wander: 0, chase: 1, hurt: 2, caged: 3, hiding: 4, beaten: 5 });
export const MAX_ROWS = 8;
export const VANISH = 1.1; // seconds a hiding or beaten monster takes to shrink away
export const canCatch = mood => mood === MOOD.wander || mood === MOOD.chase;

const whole = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const validRow = row => Array.isArray(row) && row.length === 7 && whole(row[0], 1e6)
  && whole(row[1], MONSTERS.length - 1) && row.slice(2, 6).every(Number.isFinite) && whole(row[6], 5);
export const validMonsters = m => typeof m?.pid === 'string' && m.pid.length <= 40 && typeof m.safe === 'boolean'
  && Array.isArray(m.rows) && m.rows.length <= MAX_ROWS && m.rows.every(validRow);
const round = v => Math.round(v * 100) / 100;
export const monsterRow = m => [m.n, m.kind, round(m.pos.x), round(Math.max(0, m.pos.y)), round(m.pos.z),
  round(Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw))), m.mood];

// How much each attack hurts, and how far from its centre it reaches.
const WEAPON_HURT = { plasma: 1, rocket: 4, gravity: 1, machinegun: 1, sheep: 1, scramble: 1 };
export function attackOf(transfer, bomb, weapon) {
  if (!Array.isArray(transfer?.center)) return null;
  if (transfer.kind === 'blast' && bomb) return { hurt: 10, reach: bomb.radius + 1.5 };
  if (transfer.kind === 'weapon' && weapon) return { hurt: WEAPON_HURT[weapon.id] || 1, reach: Math.max(1, weapon.radius) + 1.5 };
  return null;
}
