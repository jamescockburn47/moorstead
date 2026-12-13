// src/era.js — Single source of truth for Moorstead's Dual-Era engine:
//   '1900'   — Victorian North York Moors (c. 1900): NER steam trains, inns, shillings.
//   'viking' — Peak Viking Age Danelaw / Kingdom of Jórvík (c. 900 AD): coastal
//              longships, timber longhouses, mead halls, runestones, hacksilver.
// Pure module (no THREE, no DOM) so worldgen, UI, entities, economy, and Node verify
// scripts all read the exact same gazetteer, seeds, and era rules.
import { strSeed } from './noise.js';

export const ERA_1900 = '1900';
export const ERA_VIKING = 'viking';

export const SEED_1900 = strSeed('t-moors-1900');
export const SEED_VIKING = strSeed('t-moors-0900');

export function isVikingSeed(seed) {
  return (seed | 0) === (SEED_VIKING | 0);
}

export function eraForSeed(seed) {
  return isVikingSeed(seed) ? ERA_VIKING : ERA_1900;
}

export function seedForEra(era) {
  return era === ERA_VIKING ? SEED_VIKING : SEED_1900;
}

// Historically grounded Old Norse / Anglo-Scandinavian names for the 22 OS settlements
// in data/moors-data.json (many modern Yorkshire names descend directly from these).
export const VIKING_TOWNS = Object.freeze({
  Whitby: 'Hvítrbýr',
  Danby: 'Danabýr',
  Staithes: 'Stǫð',
  Pickering: 'Piceringas',
  'Rosedale Abbey': 'Hrossadalr',
  Lealholm: 'Lealhólmr',
  Osmotherley: 'Ásmundarló',
  Ravenscar: 'Hrafnaskor',
  "Robin Hood's Bay": 'Fylingavíkr',
  Grosmont: 'Eskmót',
  Goathland: 'Góðland',
  Castleton: 'Kastalatún',
  Kirkbymoorside: 'Kirkjubýr',
  'Great Ayton': 'Átún',
  Guisborough: 'Gísaborg',
  Egton: 'Eggjatún',
  Glaisdale: 'Glæsdalr',
  Levisham: 'Leofshám',
  Sleights: 'Slétta',
  Sandsend: 'Sandendi',
  Ruswarp: 'Hryggsværp',
  'Hutton-le-Hole': 'Hóltún',
  'Beck Hole': 'Bekkjarhól',
});

export const VIKING_LANDMARKS = Object.freeze({
  'Whitby Abbey': 'Streoneshalh Ruins',
  'Roseberry Topping': 'Óðinsberg',
  'Young Ralph Cross': 'Ráðúlfr’s Runestone',
  'Fat Betty': 'Völva’s Cairn',
  'Lilla Cross': 'Lilla’s Barrow Stone',
  "Wade's Causeway": 'Wada’s Stone-Way',
  'Whitby East Cliff': 'Hvítrbýr Signal Cliff',
});

export const VIKING_HALL_NAMES = Object.freeze({
  Grosmont: 'Eskmót Longhall',
  Lealholm: 'Hólmr Mead Hall',
  Danby: 'The Raven’s Hall',
  'Beck Hole': 'Birch-Beck Hall',
  Pickering: 'The Boar & Shield',
  Egton: 'Eggja’s Hearth',
  Whitby: 'The Sea-Wolf’s Hall',
});

export function eraTownName(name, era) {
  if (era !== ERA_VIKING || !name) return name;
  return VIKING_TOWNS[name] || name;
}

export function eraLandmarkName(name, era) {
  if (era !== ERA_VIKING || !name) return name;
  return VIKING_LANDMARKS[name] || VIKING_TOWNS[name] || name;
}

export function eraHallName(villageName, defaultInnName, era) {
  if (era !== ERA_VIKING) return defaultInnName;
  return VIKING_HALL_NAMES[villageName] || `${eraTownName(villageName, era)} Hall`;
}

export function formatCurrency(amount, era = ERA_1900) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  return era === ERA_VIKING ? `⚖ ${n} øre` : `¤ ${n}s`;
}

export function eraRoomName(baseRoom, era) {
  const r = baseRoom || 'moor';
  if (era !== ERA_VIKING) return r;
  return r.endsWith('-viking') ? r : `${r}-viking`;
}

export function eraSaveKey(era) {
  return era === ERA_VIKING ? 'moorstead-save-viking-v1' : null;
}

// Item display-name reskin for c. 900 AD (numeric IDs stay identical so saves/chunks never break)
const VIKING_ITEM_LABELS = Object.freeze({
  'Iron Sword': 'Ulfberht Sword',
  'Iron Axe': 'Bearded Battle-Axe',
  'Iron Pickaxe': 'Bog-Iron Pick',
  'Iron Shovel': 'Oak-Haft Spade',
  'Iron Ingot': 'Bog-Iron Bar',
  'Iron Ore': 'Bog-Iron Ore',
  'Coal Lump': 'Charcoal',
  'Storm Lantern': 'Iron Fire-Pot',
  'Lantern': 'Hanging Brazier',
  'Safety Lamp': 'Tallow Lamp',
  'Pork Pie': 'Smoked Herring & Bannock',
  'Mutton': 'Salted Mutton',
  'Yorkshire Ale': 'Honey Mead',
  'Whitby Jet': 'Jet Thor’s Hammer',
  'Coble': 'Viking Faering',
  'Notice Board': 'Carved Rune-Post',
  'Slate Roof': 'Turf & Thatch Roof',
  'Red Brick': 'Wattle & Daub',
  'Stone Bricks': 'Carved Runestone',
  'Cottage Window': 'Timber Shutter Slit',
  'Cast-Iron Range': 'Mead-Hall Firepit',
});

export function eraItemLabel(label, era) {
  if (era !== ERA_VIKING || !label) return label;
  return VIKING_ITEM_LABELS[label] || label;
}

export const VIKING_CAST = Object.freeze([
  { id: 'v-haldan', name: 'Jarl Haldan', role: 'jarl', village: 'Danby', roam: false },
  { id: 'v-astrid', name: 'Völva Astrid', role: 'seeress', village: 'Whitby', roam: false },
  { id: 'v-bjorn', name: 'Smiðr Björn', role: 'blacksmith', village: 'Rosedale Abbey', roam: true },
  { id: 'v-ulf', name: 'Skipper Ulf', role: 'shipwright', village: 'Staithes', roam: true },
  { id: 'v-sigurd', name: 'Skald Sigurd', role: 'skald', village: 'Grosmont', roam: true },
  { id: 'v-ingrid', name: 'Kaupmaðr Ingrid', role: 'trader', village: 'Pickering', roam: true },
  { id: 'v-torsten', name: 'Huscarl Torsten', role: 'huscarl', village: 'Castleton', roam: true },
  { id: 'v-freya', name: 'Mead-wife Freya', role: 'innkeeper', village: 'Lealholm', roam: false },
  { id: 'v-erik', name: 'Raider Erik', role: 'rider', village: 'Goathland', roam: true },
  { id: 'v-solveig', name: 'Weaver Solveig', role: 'weaver', village: 'Egton', roam: false },
  { id: 'v-ragnar', name: 'Runecarver Ragnar', role: 'runecarver', village: 'Kirkbymoorside', roam: true },
  { id: 'v-helga', name: 'Herbwife Helga', role: 'herbwife', village: 'Glaisdale', roam: true },
]);

export const VIKING_LORE = Object.freeze([
  'In 867 the Great Heathen Army took Jórvík, and by 876 Halfdan shared out Northumbria’s dales — giving Danabýr, Stǫð, and Ásmundarló their Norse names.',
  'Roseberry Topping is known across the dales as Óðinsberg — Odin’s Hill — where travellers look for ravens before a sea crossing.',
  'High on Hvítrbýr’s East Cliff stand the burned stones of Streoneshalh, St Hilda’s old monastery, while longships beach on the sands below.',
  'In Hrossadalr (Horse Valley), smiths dig bog-iron from rusty peat streams and smelt it in clay bloomeries fired with oak charcoal.',
  'Silver is weighed in øre and cut into hacksilver on balance scales — a man’s word at the Thing-moot is worth more than a chest of coin.',
  'On clear winter nights the Bifrost fire dances green across the northern sky over the sea, and barrow-wights stir near old burial howes.',
]);

// Deterministic c. 900 AD Norse / Anglo-Scandinavian persona translator for streamed roster NPCs
// so ZERO Victorian names ("Dore Theaker", "Stationmaster Briggs") or 1900 trades appear in 900 AD.
const NORSE_MALE_FIRST = [
  'Björn', 'Erik', 'Gunnar', 'Haldan', 'Harald', 'Hakon', 'Ivar', 'Ketil',
  'Leif', 'Olaf', 'Orm', 'Ragnar', 'Sigurd', 'Snorri', 'Sven', 'Thorgrim',
  'Thorkell', 'Torsten', 'Ulf', 'Viggo',
];
const NORSE_FEMALE_FIRST = [
  'Astrid', 'Brynja', 'Eira', 'Freya', 'Gudrun', 'Gunnhild', 'Helga', 'Hilda',
  'Ingrid', 'Jorunn', 'Liv', 'Ragnhild', 'Runa', 'Signe', 'Sigrid', 'Solveig',
  'Thyra', 'Tove', 'Ylva', 'Åsa',
];
const NORSE_FATHERS = [
  'Halfdan', 'Björn', 'Erik', 'Ulf', 'Ragnar', 'Orm', 'Ketil', 'Sigurd',
  'Thorgrim', 'Harald', 'Ivar', 'Hakon', 'Gunnar', 'Sven', 'Leif', 'Torsten',
];
const FEMALE_ROLE_HINT = new Set([
  'fishwife', 'herbwife', 'postmistress', 'midwife', 'washerwoman', 'widow',
  'seamstress', 'schoolmistress', 'alewife', 'weaver', 'seeress', 'shieldmaiden', 'baker', 'innkeeper',
]);
const VIKING_ROLE_MAP = Object.freeze({
  railway: 'shipwright', stationmaster: 'shipwright', platelayer: 'shipwright',
  porter: 'shipwright', signalman: 'shipwright', enginedriver: 'shipwright',
  fireman: 'shipwright', driver: 'shipwright', ganger: 'shipwright',
  constable: 'huscarl', policeman: 'huscarl', sergeant: 'huscarl', bobby: 'huscarl',
  parson: 'runecarver', vicar: 'runecarver', curate: 'runecarver', priest: 'runecarver', monk: 'runecarver',
  gentry: 'jarl', squire: 'jarl', magistrate: 'jarl', doctor: 'seeress',
  postmistress: 'weaver', seamstress: 'weaver', schoolmistress: 'weaver',
  fishwife: 'weaver', fisherman: 'shipwright', cobleman: 'shipwright', harbourhand: 'shipwright',
  miner: 'blacksmith', ironstoneminer: 'blacksmith', collier: 'blacksmith', kilnman: 'blacksmith',
  jetcutter: 'runecarver', jetcarver: 'runecarver',
  innkeeper: 'weaver', publican: 'weaver', alewife: 'weaver', landlord: 'skald',
  markettrader: 'trader', butcher: 'trader', baker: 'weaver', grocer: 'trader', pedlar: 'trader',
  drover: 'huscarl', carter: 'trader', carrier: 'trader', ostler: 'huscarl',
  farmer: 'farmer', shepherd: 'shepherd', gamekeeper: 'huscarl', herbwife: 'seeress',
  child: 'child', lad: 'child', lass: 'child',
});

function fnvHash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function vikingPersonaFor(id, rawRole = '', rawVillage = '') {
  const h = fnvHash('vk|' + String(id || ''));
  const normRole = String(rawRole || '').toLowerCase().replace(/[^a-z]/g, '');
  const role = VIKING_ROLE_MAP[normRole] || (['jarl', 'huscarl', 'seeress', 'skald', 'shipwright', 'runecarver', 'weaver', 'trader', 'blacksmith', 'farmer', 'shepherd', 'child'].includes(normRole) ? normRole : ['farmer', 'weaver', 'huscarl', 'trader', 'skald', 'shipwright', 'runecarver'][h % 7]);
  const female = FEMALE_ROLE_HINT.has(normRole) || role === 'weaver' || role === 'seeress'
    ? ((h >>> 4) % 10) < 9
    : ((h >>> 4) % 2) === 1;
  const first = female
    ? NORSE_FEMALE_FIRST[(h >>> 8) % NORSE_FEMALE_FIRST.length]
    : NORSE_MALE_FIRST[(h >>> 8) % NORSE_MALE_FIRST.length];
  const father = NORSE_FATHERS[(h >>> 16) % NORSE_FATHERS.length];
  const pat = female ? `${father}sdottir` : `${father}sson`;
  const name = role === 'child' ? first : `${first} ${pat}`;
  const village = eraTownName(rawVillage, ERA_VIKING);
  return { name, role, village };
}

export function vikingActivityText(text) {
  if (!text) return text;
  let out = String(text);
  for (const [eng, norse] of Object.entries(VIKING_TOWNS)) {
    if (out.includes(eng)) out = out.split(eng).join(norse);
  }
  out = out
    .replace(/\b(the|a) train\b/gi, 'a longship')
    .replace(/\brailway|station|platform\b/gi, 'landing')
    .replace(/\bpub|tavern\b/gi, 'mead hall')
    .replace(/\bhaving a quiet pint\b/gi, 'drinking honey mead by the hearth')
    .replace(/\bpassing the time of day\b/gi, 'speaking with a neighbour');
  return out;
}
