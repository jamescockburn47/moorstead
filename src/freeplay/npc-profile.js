// Free Play custom NPC & animal profile schema, validation, personality analysis,
// mood/reaction classification, and local companion persistence for backwards compatibility.
const STORAGE_KEY = 'moorstead-fp-npc-profiles-v1';

export const AGE_GROUPS = Object.freeze([
  { id: 'baby', label: 'Baby', min: 0, max: 2, defaultAge: 1, scale: 0.48 },
  { id: 'child', label: 'Child', min: 3, max: 15, defaultAge: 9, scale: 0.74 },
  { id: 'adult', label: 'Adult', min: 16, max: 64, defaultAge: 32, scale: 1.0 },
  { id: 'elderly', label: 'Elderly', min: 65, max: 110, defaultAge: 74, scale: 0.95 },
]);

export const AGE_GROUP_BY_ID = new Map(AGE_GROUPS.map(g => [g.id, g]));
export const UNISEX_HAIR_STYLES = Object.freeze(['Classic', 'Curly', 'Wavy', 'Cropped']);

const cleanText = (v, max = 80) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

export function normalizeAgeGroup(value, role = '') {
  const s = String(value || '').toLowerCase().trim();
  if (AGE_GROUP_BY_ID.has(s)) return s;
  return role === 'child' ? 'child' : 'adult';
}

export function normalizeGender(value) {
  const s = String(value || '').toLowerCase().trim();
  if (s === 'girl' || s === 'female' || s === 'f' || s === 'woman' || s === 'she') return 'girl';
  if (s === 'boy' || s === 'male' || s === 'm' || s === 'man' || s === 'he') return 'boy';
  return 'boy';
}

export function normalizeProfile(raw, role = '') {
  if (!raw || typeof raw !== 'object') return null;
  const ageGroup = normalizeAgeGroup(raw.ageGroup, role);
  const meta = AGE_GROUP_BY_ID.get(ageGroup) || AGE_GROUP_BY_ID.get('adult');
  const parsedAge = Number.parseInt(raw.age, 10);
  const age = Number.isFinite(parsedAge)
    ? Math.max(0, Math.min(110, parsedAge))
    : meta.defaultAge;
  const routinesIn = raw.routines && typeof raw.routines === 'object' ? raw.routines : {};
  const friends = Array.isArray(raw.friends)
    ? raw.friends.map(f => cleanText(f, 36)).filter(Boolean).slice(0, 8)
    : [];
  const clothesSeed = Number.isSafeInteger(raw.clothesSeed) && raw.clothesSeed >= 0
    ? raw.clothesSeed % 1000000000
    : Math.floor(Math.random() * 999999999);
  const hairStyle = Number.isSafeInteger(raw.hairStyle)
    ? Math.abs(raw.hairStyle) % UNISEX_HAIR_STYLES.length
    : clothesSeed % UNISEX_HAIR_STYLES.length;
  return {
    ageGroup,
    age,
    gender: normalizeGender(raw.gender),
    parents: cleanText(raw.parents, 80),
    friends,
    family: cleanText(raw.family, 100),
    dream: cleanText(raw.dream, 80),
    hobby: cleanText(raw.hobby, 80),
    personality: cleanText(raw.personality, 160),
    routines: {
      morning: cleanText(routinesIn.morning, 80),
      midday: cleanText(routinesIn.midday, 80),
      afternoon: cleanText(routinesIn.afternoon, 80),
      evening: cleanText(routinesIn.evening, 80),
    },
    animalPersonality: cleanText(raw.animalPersonality, 100),
    clothesSeed,
    hairStyle,
    spawner: !!raw.spawner,
  };
}

export function validNpcProfile(raw) {
  if (raw == null) return true;
  if (typeof raw !== 'object' || Array.isArray(raw)) return false;
  try {
    if (JSON.stringify(raw).length > 2200) return false;
  } catch { return false; }
  if (raw.ageGroup != null && !AGE_GROUP_BY_ID.has(String(raw.ageGroup))) return false;
  if (raw.age != null && (!Number.isSafeInteger(raw.age) || raw.age < 0 || raw.age > 110)) return false;
  if (raw.gender != null && !['boy', 'girl'].includes(String(raw.gender))) return false;
  if (raw.friends != null && (!Array.isArray(raw.friends) || raw.friends.length > 8 || !raw.friends.every(f => typeof f === 'string' && f.length <= 36))) return false;
  return true;
}

const KW = {
  chatty: /\b(chatty|talkative|friendly|gossip|loud|outgoing|bubbly|social|cheerful|happy|lively|excitable)\b/i,
  shy: /\b(shy|quiet|timid|nervous|gentle|calm|peaceful|reserved|bashful|introvert|soft)\b/i,
  cheeky: /\b(cheeky|naughty|silly|mischievous|playful|wild|adventurous|curious|funny|prank|chaotic|rebel|daft|goofy|clumsy)\b/i,
  grumpy: /\b(grumpy|moody|strict|bossy|serious|cranky|stubborn|fierce|stern|dramatic|cross|grouchy|mean)\b/i,
  kind: /\b(kind|sweet|caring|helpful|loving|polite|warm|generous|nice|thoughtful|patient)\b/i,
  sensible: /\b(sensible|hardworking|tidy|neat|careful|sensible|organised|organized|obedient|quiet|polite|well-behaved)\b/i,
  sleepy: /\b(sleepy|lazy|tired|nap|snoozy|slow|relaxed|chill)\b/i,
  greedy: /\b(greedy|hungry|food|snack|eat|grazing|pie|bread|cake|scone)\b/i,
};

const _personalityCache = new Map();

export function analyzePersonality(text = '') {
  const s = String(text || '');
  const cached = _personalityCache.get(s);
  if (cached) return cached;
  const has = k => KW[k].test(s);
  const cheeky = has('cheeky') ? 0.85 : has('sensible') ? 0.15 : 0.42;
  const chatty = has('chatty') ? 0.88 : has('shy') ? 0.2 : 0.55;
  const shy = has('shy') ? 0.82 : has('chatty') ? 0.12 : 0.25;
  const grumpy = has('grumpy') ? 0.82 : has('kind') ? 0.1 : 0.2;
  const kind = has('kind') ? 0.88 : has('grumpy') ? 0.22 : 0.6;
  const res = Object.freeze({
    chatty, shy, cheeky, grumpy, kind,
    sleepy: has('sleepy') ? 0.85 : 0.2,
    greedy: has('greedy') ? 0.85 : 0.2,
    sensible: has('sensible') ? 0.85 : 0.35,
  });
  if (_personalityCache.size >= 256) _personalityCache.delete(_personalityCache.keys().next().value);
  _personalityCache.set(s, res);
  return res;
}

export function personalitiesClash(textA = '', textB = '') {
  const a = analyzePersonality(textA), b = analyzePersonality(textB);
  if ((a.grumpy > 0.6 && b.cheeky > 0.6) || (b.grumpy > 0.6 && a.cheeky > 0.6)) return true;
  if ((a.grumpy > 0.6 && b.chatty > 0.7) || (b.grumpy > 0.6 && a.chatty > 0.7)) return true;
  if ((a.shy > 0.65 && b.cheeky > 0.7) || (b.shy > 0.65 && a.cheeky > 0.7)) return true;
  if (a.grumpy > 0.6 && b.grumpy > 0.6) return true;
  return false;
}

const UNKIND_RE = /\b(stupid|ugly|hate|horrible|boring|go away|shut up|idiot|silly head|mean|dumb|smelly|rubbish|worst|terrible|annoying|loser|stink|bad person|don't like you|dont like you|nasty|rude|gross|useless|weirdo)\b/i;
const HARSH_RE = /\b(hate you|go away|shut up|get lost|you're horrible|you are horrible|stupid|ugly|worst)\b/i;
const APOLOGY_RE = /\b(sorry|apologise|apologize|forgive|didn't mean|didnt mean|my bad|friends again|make up)\b/i;
const KIND_RE = /\b(nice|kind|love|like you|awesome|cool|great|wonderful|brilliant|amazing|pretty|handsome|clever|good job|thank you|thanks|well done|lovely|sweet|best|friend|happy|cheer up|smile)\b/i;
const FUNNY_RE = /\b(joke|knock knock|haha|hehe|funny|tickle|silly|fart|banana|monkey|clown|cheese|wobbly|boing)\b/i;
const SURPRISE_RE = /\b(boo|surprise|guess what|whoa|explosion|dragon|alien|monster|ghost|secret|flying|bomb|look out|magic|treasure)\b/i;
const QUESTION_RE = /(\?|\b(what|who|where|when|why|how|do you|are you|can you|have you|tell me)\b)/i;

export function classifyPlayerMessage(text = '') {
  const s = String(text || '').trim();
  const isQuestion = QUESTION_RE.test(s);
  if (APOLOGY_RE.test(s)) return { tone: 'apology', expression: 'smile', isQuestion, huff: false };
  if (UNKIND_RE.test(s)) return { tone: 'unkind', expression: 'frown', isQuestion, huff: HARSH_RE.test(s) };
  if (FUNNY_RE.test(s)) return { tone: 'funny', expression: 'laugh', isQuestion, huff: false };
  if (SURPRISE_RE.test(s)) return { tone: 'surprise', expression: 'surprised', isQuestion, huff: false };
  if (KIND_RE.test(s)) return { tone: 'kind', expression: 'smile', isQuestion, huff: false };
  return { tone: 'neutral', expression: isQuestion ? 'neutral' : 'smile', isQuestion, huff: false };
}

// Local companion store: preserves rich profiles even if connected to an older worldsvc
function loadMap(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {};
  try {
    const raw = JSON.parse(storage.getItem(STORAGE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

function saveMap(map, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    const keys = Object.keys(map);
    if (keys.length > 160) for (const k of keys.slice(0, keys.length - 160)) delete map[k];
    storage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

export function rememberLocalProfile({ id = '', role = '', name = '', home = null, profile }, storage) {
  if (!profile) return;
  const map = loadMap(storage);
  const clean = normalizeProfile(profile, role);
  if (!clean) return;
  if (id) map[`id:${id}`] = clean;
  if (Array.isArray(home) && home.length === 3) {
    map[`pos:${home[0]},${home[1]},${home[2]}:${String(name || '').toLowerCase()}`] = clean;
  }
  saveMap(map, storage);
}

export function lookupLocalProfile({ id = '', role = '', name = '', home = null }, storage) {
  const map = loadMap(storage);
  if (id && map[`id:${id}`]) return normalizeProfile(map[`id:${id}`], role);
  if (Array.isArray(home) && home.length === 3) {
    const key = `pos:${home[0]},${home[1]},${home[2]}:${String(name || '').toLowerCase()}`;
    if (map[key]) return normalizeProfile(map[key], role);
  }
  return null;
}
