// Free Play spawnable town folk, animals, pen spawners, validation, and period-fitted names.
import { mulberry32, strSeed } from '../noise.js';
import { validNpcProfile } from './npc-profile.js';

export const MAX_NPCS = 100;

export const NPC_CATALOGUE = Object.freeze([
  { id: 'villager', name: 'Villager', category: 'folk', wardrobe: 'villager', speed: 1.55, radius: 22,
    description: 'Friendly townsfolk who strolls your streets, admires buildings, and chats with neighbours.' },
  { id: 'farmer', name: 'Farmer', category: 'folk', wardrobe: 'farmer', speed: 1.5, radius: 26,
    description: 'Tends fields and livestock around your town, always keeping an eye on the weather.' },
  { id: 'blacksmith', name: 'Blacksmith', category: 'folk', wardrobe: 'blacksmith', speed: 1.45, radius: 18,
    description: 'Sturdy ironworker who inspects stonework, workshops, and iron gates.' },
  { id: 'baker', name: 'Baker', category: 'folk', wardrobe: 'baker', speed: 1.45, radius: 18,
    description: 'Cheerful shopkeeper welcoming passers-by with warm bread and town gossip.' },
  { id: 'innkeeper', name: 'Innkeeper', category: 'folk', wardrobe: 'innkeeper', speed: 1.4, radius: 18,
    description: 'Warm host full of stories, tall tales, and news of the moor.' },
  { id: 'constable', name: 'Constable', category: 'folk', wardrobe: 'constable', speed: 1.85, radius: 36,
    description: 'Patrols your town streets briskly and keeps everything lawful and orderly.' },
  { id: 'stationmaster', name: 'Stationmaster', category: 'folk', wardrobe: 'station-master', speed: 1.5, radius: 22,
    description: 'Proud railwayman who watches the tracks, timetables, and passing trains.' },
  { id: 'doctor', name: 'Doctor', category: 'folk', wardrobe: 'doctor', speed: 1.6, radius: 26,
    description: 'Kind village doctor making rounds to check up on everyone in town.' },
  { id: 'knight', name: 'Knight', category: 'folk', wardrobe: 'constable', knight: true, speed: 1.75, radius: 32,
    description: 'Brave armoured knight who guards the village and goes on bold adventures.' },
  { id: 'child', name: 'Youngster', category: 'folk', wardrobe: 'child', speed: 2.15, radius: 26,
    description: 'Playful town kid who dashes around courtyards and marvels at cool builds.' },
  { id: 'rider', name: 'Horse Rider', category: 'folk', wardrobe: 'drover', mounted: true, speed: 3.4, radius: 44,
    description: 'Rides a moorland pony down your streets and roads at a lively trot.' },
  { id: 'guard', name: 'Castle Guard', category: 'folk', wardrobe: 'gamekeeper', speed: 1.75, radius: 30,
    description: 'Watchful sentinel who patrols castle walls, gates, and fortifications.' },
  { id: 'jarl', name: 'Viking Jarl', category: 'folk', wardrobe: 'jarl', speed: 1.6, radius: 24, viking: true,
    description: 'Norse chieftain in fur cloak and helm who holds court over your longhouses.' },
  { id: 'huscarl', name: 'Viking Huscarl', category: 'folk', wardrobe: 'huscarl', speed: 1.85, radius: 34, viking: true,
    description: 'Oath-sworn Norse warrior patrolling gates, timber walls, and harbours.' },
  { id: 'shieldmaiden', name: 'Shieldmaiden', category: 'folk', wardrobe: 'huscarl', speed: 1.9, radius: 34, viking: true,
    description: 'Fearless Norse shield-warrior keeping sharp watch over town and coast.' },
  { id: 'skald', name: 'Norse Skald', category: 'folk', wardrobe: 'skald', speed: 1.55, radius: 26, viking: true,
    description: 'Travelling Viking poet singing sagas of sea voyages and great halls.' },
  { id: 'seeress', name: 'Völva Seeress', category: 'folk', wardrobe: 'seeress', speed: 1.4, radius: 22, viking: true,
    description: 'Wise Norse rune-reader who speaks in riddles of ravens and the northern lights.' },
  { id: 'pony', name: 'Moorland Pony', category: 'animal', animal: true, speed: 2.1, radius: 30,
    description: 'Stocky bay Yorkshire pony that trots around pastures and stables.' },
  { id: 'sheep', name: 'Swaledale Sheep', category: 'animal', animal: true, speed: 1.15, radius: 22,
    description: 'Horned moorland ewe that grazes calmly in flocks.' },
  { id: 'cow', name: 'Yorkshire Cow', category: 'animal', animal: true, speed: 1.0, radius: 20,
    description: 'Gentle brown-and-white dairy cow for farms and meadows.' },
  { id: 'dog', name: 'Sheepdog', category: 'animal', animal: true, speed: 2.4, radius: 28,
    description: 'Energetic collie who trots alongside townsfolk and chases around the green.' },
  { id: 'spawner-sheep', name: 'Sheep Pen Spawner', category: 'spawner', spawner: true, animal: true, animalKind: 'sheep', speed: 0, radius: 6,
    description: 'Place inside a pen — spawns Swaledale sheep right inside the pen!' },
  { id: 'spawner-cow', name: 'Cow Pen Spawner', category: 'spawner', spawner: true, animal: true, animalKind: 'cow', speed: 0, radius: 6,
    description: 'Place inside a pen — spawns Yorkshire cows right inside the pen!' },
  { id: 'spawner-pony', name: 'Pony Pen Spawner', category: 'spawner', spawner: true, animal: true, animalKind: 'pony', speed: 0, radius: 6,
    description: 'Place inside a pen — spawns Moorland ponies right inside the pen!' },
  { id: 'spawner-dog', name: 'Dog Pen Spawner', category: 'spawner', spawner: true, animal: true, animalKind: 'dog', speed: 0, radius: 6,
    description: 'Place inside a pen — spawns Sheepdogs right inside the pen!' },
]);

const BY_ID = new Map(NPC_CATALOGUE.map(row => [row.id, row]));
export function npcRoleById(id) { return BY_ID.get(id) || null; }

// Fallback role if an older worldsvc rejects newly added role IDs
export function legacyRoleFor(role) {
  if (role === 'knight') return 'guard';
  if (role.startsWith('spawner-')) return role.slice('spawner-'.length);
  return role;
}

const FIRST_M = ['Amos', 'Bram', 'Caleb', 'Enoch', 'Ezra', 'Gideon', 'Jonty', 'Ned', 'Reuben', 'Silas', 'Tom', 'Walter', 'Wilf'];
const FIRST_F = ['Ada', 'Bess', 'Dora', 'Edith', 'Esther', 'Florrie', 'Grace', 'Hannah', 'Lottie', 'Martha', 'Mary', 'Nelly', 'Ruth'];
const CHILD_M = ['Alfie', 'Billy', 'Eddie', 'Jack', 'Pip', 'Robin', 'Tommy', 'Sam'];
const CHILD_F = ['Daisy', 'Dot', 'Evie', 'Lily', 'Tilly', 'Poppy', 'Ruby', 'Maisie'];
const SURNAMES = ['Agar', 'Atkinson', 'Boyes', 'Burnett', 'Calvert', 'Coverdale', 'Dinsdale', 'Featherstone', 'Garbutt', 'Harland', 'Hartley', 'Hodgson', 'Medd', 'Pennock', 'Raw', 'Stonehouse', 'Thornton', 'Verrill', 'Wetherill'];
const FEMALE_PREFERRED = new Set(['baker', 'innkeeper', 'shieldmaiden', 'seeress']);
const NORSE_M = ['Björn', 'Erik', 'Gunnar', 'Haldan', 'Ivar', 'Leif', 'Ragnar', 'Sigurd', 'Torsten', 'Ulf'];
const NORSE_F = ['Astrid', 'Freya', 'Gudrun', 'Helga', 'Ingrid', 'Lagertha', 'Ragnhild', 'Sigrid', 'Solveig', 'Thyra'];
const NORSE_BY = ['Ironside', 'Bloodaxe', 'Oar-Breaker', 'Forkbeard', 'Raven-Eye', 'Storm-Born', 'Shield-Bearer', 'Wolf-Heart'];

export function defaultNpcName(role, seedStr, gender = null, ageGroup = null) {
  const rng = mulberry32(strSeed(`${role}:${seedStr}`));
  const pick = list => list[Math.floor(rng() * list.length)];
  const spec = npcRoleById(role);
  if (spec?.animal) return spec.name;
  const female = gender === 'girl' ? true : gender === 'boy' ? false : (FEMALE_PREFERRED.has(role) ? rng() < 0.72 : rng() < 0.45);
  if (spec?.viking) {
    const prefix = role === 'jarl' ? 'Jarl ' : role === 'seeress' ? 'Völva ' : role === 'skald' ? 'Skald ' : '';
    return `${prefix}${pick(female ? NORSE_F : NORSE_M)} ${pick(NORSE_BY)}`.slice(0, 32);
  }
  if (ageGroup === 'baby' || ageGroup === 'child' || role === 'child') {
    return `${pick(female ? CHILD_F : CHILD_M)} ${pick(SURNAMES)}`;
  }
  const first = pick(female ? FIRST_F : FIRST_M);
  const title = role === 'constable' ? 'PC ' : role === 'doctor' ? 'Dr ' : role === 'knight' ? 'Sir ' : '';
  return `${title}${first} ${pick(SURNAMES)}`;
}

const REMARKS = {
  villager: ["Grand spot tha's built here!", "Now then! Lovely day for a stroll round town.", "This place is comin' on right nicely."],
  farmer: ["Fine bit o' pasture round these parts.", "Sky's lookin' fair for t' hay today.", "Keep an eye on them sheep, mind."],
  blacksmith: ["Solid stonework — built to last a hundred years!", "Forge is hot and t' hammer's ready.", "Now that's proper craftsmanship."],
  baker: ["Fresh loaves out o' t' oven any minute!", "Smells like scones down this lane, doesn't it?", "Pop in if tha's feeling peckish!"],
  innkeeper: ["Warm hearth and a good tale always waiting!", "Folk are already talkin' about this grand new town.", "Come rest thi boots whenever tha likes."],
  constable: ["All quiet on patrol — keep it lawful now!", "Fine tidy streets tha's laid out here.", "Everything shipshape and proper."],
  stationmaster: ["Right on time, like a North Eastern Railway clock!", "Grand place for a railway stop, this.", "Mind t' platform edge when she steams in."],
  doctor: ["Fresh moorland air does wonders for everybody.", "Good health to thee and all thi neighbours!", "Just doin' my afternoon rounds."],
  knight: ["Fear not, villager! My shield defends this fair town!", "A noble castle deserves a noble knight!", "I swear by my helm to keep every street safe!"],
  child: ["Whoa, look how tall that building is!", "Bet I can race thee to t' corner!", "This is the coolest town on the whole moor!"],
  rider: ["Whoa there, steady lass! Grand lane for a trot.", "Nothing beats seeing the town from horseback!", "Clip-clop, off down the road we go!"],
  guard: ["Walls are holding strong — nobody sneaks past me!", "Keeping sharp watch over the battlements.", "All clear on the perimeter, captain!"],
  jarl: ["A mighty hall thou hast raised upon these moors!", "Raise the horn — let all the Danelaw know this steading!", "By Thor's hammer, fine timber and strong stone here."],
  huscarl: ["Shield-wall holds fast — no raider breaches these gates!", "My bearded axe is keen and ready, Jarl.", "Good vantage over the dale from these walls."],
  shieldmaiden: ["Sharp eyes on the ridge and steady hand on the shield!", "These walls could hold back a fleet of longships!", "Skål, builder — a stronghold worthy of song!"],
  skald: ["I shall weave this great hall into my finest saga!", "Hear me! Even in Jórvík they will sing of these towers!", "Every timber here cries out for a verse of praise."],
  seeress: ["Two ravens circled thy roof at dawn — a good omen.", "The runes whisper of silver, sea-wind, and lasting fame.", "Tread wisely where the northern lights kiss the heather."],
  blasted: ["By 'eck! That shook me boots off!", "Whoa! Didn't expect to fly today!", "Blimey — glad I landed on my feet!"],
};

export function fallbackRemark(role, rng, blasted = false) {
  const pool = blasted ? REMARKS.blasted : (REMARKS[role] || REMARKS.villager);
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

export function validNpc(value) {
  return !!value && typeof value === 'object'
    && typeof value.id === 'string' && /^[0-9a-f]{32}$/.test(value.id)
    && typeof value.role === 'string' && BY_ID.has(value.role)
    && typeof value.name === 'string' && value.name.length <= 32
    && Array.isArray(value.home) && value.home.length === 3
    && value.home.every(n => Number.isSafeInteger(n))
    && value.home[1] >= 1 && value.home[1] <= 63
    && (value.job == null || typeof value.job.kind === 'string' && Array.isArray(value.job.at) && value.job.at.length === 3 && value.job.at.every(Number.isSafeInteger))
    && validNpcProfile(value.profile);
}
