// Free Play People Creator & Town Roster UI:
// Routines, Lives (clickable village map), Age (Baby/Child/Adult/Elderly + exact age + parents),
// Gender (boy/girl), Friends (same age category), Family, Hopes & Dreams, Personality (free-type),
// Outfit & Job (random clothes colours, unisex hair, occasional daily outfit swaps),
// Animals & Pen Spawners tab, and permanent villagers (cannot edit after creation).
import { NPC_CATALOGUE, MAX_NPCS, npcRoleById } from './npc-catalogue.js';
import { AGE_GROUPS, AGE_GROUP_BY_ID, normalizeGender, normalizeProfile } from './npc-profile.js';
import { MOOD_LABELS } from './npc-expressions.js';
import { mountVillageHomePicker } from './npc-creator-map.js';
import { renderAnimalsTab } from './npc-animals-ui.js';
import { element } from './ui.js';
export { renderTalkPanel } from './npc-talk-ui.js';

function btn(parent, text, fn, cls = '') {
  const el = element('button', cls, text, parent);
  el.type = 'button';
  el.addEventListener('click', fn);
  return el;
}

function makeDraft() {
  return {
    name: '', role: 'villager', home: null,
    ageGroup: '', age: '', parents: '', gender: 'boy',
    friends: [], family: '', dream: '', hobby: '', personality: '',
    routines: { morning: '', midday: '', afternoon: '', evening: '' },
    clothesSeed: Math.floor(Math.random() * 999999999),
    hairStyle: Math.floor(Math.random() * 4),
  };
}

function existingPeople(game) {
  return (game.population?.customList?.() || []).filter(m => !m.animal && !m.spawner);
}

function renderCreatorTab(parent, game, draft) {
  let activeSection = draft._section || 'routines';

  const nameRow = element('label', 'fp-npc-name-row', 'Person\'s name ', parent);
  const nameIn = element('input', '', null, nameRow);
  nameIn.type = 'text'; nameIn.maxLength = 32; nameIn.value = draft.name || '';
  nameIn.placeholder = 'Type their name here (e.g. Charlie)';

  const sections = [
    ['routines', '🕒 Routines'],
    ['lives', '🗺️ Lives'],
    ['age', '🎂 Age'],
    ['gender', '👤 Gender'],
    ['friends', '🤝 Friends'],
    ['family', '👪 Family'],
    ['dreams', '✨ Hopes & Dreams'],
    ['personality', '💭 Personality'],
    ['outfit', '🧥 Outfit & Job'],
  ];
  const nav = element('div', 'fp-creator-nav', null, parent);
  const navBtns = new Map();
  const stage = element('div', 'fp-creator-stage', null, parent);

  const summary = element('p', 'fp-creator-summary', '', parent);
  const updateSummary = () => {
    draft.name = nameIn.value;
    const roleName = npcRoleById(draft.role)?.name || draft.role;
    const ageBit = draft.ageGroup ? `${AGE_GROUP_BY_ID.get(draft.ageGroup)?.label}${draft.age !== '' ? ` (${draft.age})` : ''}` : 'Age not set yet';
    const homeBit = draft.home ? `Lives at (${draft.home[0]}, ${draft.home[2]})` : 'Lives right next to you';
    summary.textContent = `${draft.name.trim() || 'No name yet'} · ${roleName} · ${ageBit} · ${normalizeGender(draft.gender)} · ${homeBit}`;
    for (const [key, b] of navBtns) b.setAttribute('aria-pressed', String(key === activeSection));
  };
  nameIn.addEventListener('input', updateSummary);
  nameIn.addEventListener('change', updateSummary);

  const field = (box, label, val, placeholder, max, onInput) => {
    const wrap = element('label', 'fp-creator-field', label, box);
    const inp = element('input', '', null, wrap);
    inp.type = 'text'; inp.maxLength = max; inp.value = val; inp.placeholder = placeholder;
    inp.addEventListener('input', () => { onInput(inp.value); updateSummary(); });
    return inp;
  };

  const renderSection = () => {
    stage.replaceChildren();
    if (activeSection === 'routines') {
      element('h3', '', 'Daily Routines', stage);
      element('p', 'fp-creator-hint', 'Type what they do in the morning, midday, afternoon, and evening! (Watch out — they will still sometimes surprise you!)', stage);
      for (const [slot, title, ph] of [
        ['morning', 'Morning', 'e.g. Bake bread, walk by the river, feed the sheep…'],
        ['midday', 'Midday', 'e.g. Eat lunch at home, chat in the village square…'],
        ['afternoon', 'Afternoon', 'e.g. Visit friends, work at the forge, play outside…'],
        ['evening', 'Evening', 'e.g. Go home for tea, stargaze, tell stories…'],
      ]) {
        field(stage, title, draft.routines[slot], ph, 80, v => { draft.routines[slot] = v; });
      }
    } else if (activeSection === 'lives') {
      element('h3', '', 'Where Do They Live?', stage);
      mountVillageHomePicker(stage, game, draft, () => updateSummary());
    } else if (activeSection === 'age') {
      element('h3', '', 'Choose Age Category', stage);
      const bar = element('div', 'fp-age-bar', null, stage);
      for (const g of AGE_GROUPS) {
        const b = btn(bar, g.label, () => {
          draft.ageGroup = g.id;
          draft.age = String(g.defaultAge);
          draft.friends = [];
          renderSection(); updateSummary();
        }, 'fp-age-pill');
        b.setAttribute('aria-pressed', String(draft.ageGroup === g.id));
      }
      if (draft.ageGroup) {
        const meta = AGE_GROUP_BY_ID.get(draft.ageGroup);
        const ageWrap = element('label', 'fp-creator-field', `Now choose your age for the person (${meta.min}–${meta.max})`, stage);
        const ageIn = element('input', '', null, ageWrap);
        ageIn.type = 'number'; ageIn.min = String(meta.min); ageIn.max = String(meta.max);
        ageIn.value = draft.age;
        ageIn.addEventListener('input', () => { draft.age = ageIn.value; updateSummary(); });
        if (draft.ageGroup === 'baby' || draft.ageGroup === 'child') {
          const pIn = field(stage, 'Whose child is it? (Type their parents)', draft.parents, 'e.g. Martha & Bram', 80, v => { draft.parents = v; });
          const adults = existingPeople(game).filter(m => !['baby', 'child'].includes(m.profile?.ageGroup));
          if (adults.length) {
            element('p', 'fp-creator-hint', 'Or click existing grown-ups in your village:', stage);
            const chips = element('div', 'fp-chip-row', null, stage);
            for (const a of adults) {
              btn(chips, a.name, () => {
                draft.parents = draft.parents ? `${draft.parents}, ${a.name}` : a.name;
                pIn.value = draft.parents;
              }, 'fp-chip');
            }
          }
          if (draft.ageGroup === 'baby') {
            element('p', 'fp-creator-hint', 'Babies are normally carried by a parent and occasionally crawl around!', stage);
          }
        }
      } else {
        element('p', 'fp-creator-hint', 'Tap Baby, Child, Adult, or Elderly above to choose their age!', stage);
      }
    } else if (activeSection === 'gender') {
      element('h3', '', 'Gender', stage);
      const gIn = field(stage, 'Type boy or girl', draft.gender, 'boy or girl', 16, v => { draft.gender = v; });
      const row = element('div', 'fp-creator-subrow', null, stage);
      for (const opt of ['boy', 'girl']) {
        const b = btn(row, opt === 'boy' ? 'Boy' : 'Girl', () => {
          draft.gender = opt; gIn.value = opt; renderSection(); updateSummary();
        });
        b.setAttribute('aria-pressed', String(normalizeGender(draft.gender) === opt));
      }
      element('p', 'fp-creator-hint', 'Hair styles are the same for both boys and girls, and clothes colours are totally random!', stage);
    } else if (activeSection === 'friends') {
      const cat = draft.ageGroup || 'adult';
      const label = AGE_GROUP_BY_ID.get(cat)?.label || 'Adult';
      element('h3', '', `Friends (${label}s in your village)`, stage);
      const peers = existingPeople(game).filter(m => (m.profile?.ageGroup || (m.role === 'child' ? 'child' : 'adult')) === cat);
      if (!peers.length) {
        element('p', 'fp-creator-hint', `No other ${label.toLowerCase()}s live in your village yet! Create another ${label.toLowerCase()} first, or come back after adding more folk.`, stage);
      } else {
        element('p', 'fp-creator-hint', `Click any ${label.toLowerCase()} below to make them friends:`, stage);
        const list = element('div', 'fp-chip-row', null, stage);
        for (const p of peers) {
          const picked = draft.friends.includes(p.name);
          const b = btn(list, `${picked ? '✓ ' : '+ '}${p.name}`, () => {
            draft.friends = picked ? draft.friends.filter(n => n !== p.name) : [...draft.friends, p.name].slice(0, 8);
            renderSection();
          }, 'fp-chip');
          b.setAttribute('aria-pressed', String(picked));
        }
      }
    } else if (activeSection === 'family') {
      element('h3', '', 'Family', stage);
      const famIn = field(stage, 'Type the names of their family', draft.family, 'e.g. Mum Hannah, Brother Jack, Gran Edith', 100, v => { draft.family = v; });
      const people = existingPeople(game);
      if (people.length) {
        element('p', 'fp-creator-hint', 'Tap villagers to add their names:', stage);
        const chips = element('div', 'fp-chip-row', null, stage);
        for (const p of people.slice(0, 12)) {
          btn(chips, p.name, () => {
            draft.family = draft.family ? `${draft.family}, ${p.name}` : p.name;
            famIn.value = draft.family;
          }, 'fp-chip');
        }
      }
    } else if (activeSection === 'dreams') {
      element('h3', '', 'Hopes & Dreams', stage);
      const dreamLabel = draft.ageGroup === 'child' || draft.ageGroup === 'baby'
        ? 'What do they want to be when they grow up?'
        : 'What is their biggest hope or dream?';
      field(stage, dreamLabel, draft.dream, 'e.g. A brave knight, a train driver, a master baker…', 80, v => { draft.dream = v; });
      field(stage, 'One of their hobbies', draft.hobby, 'e.g. Painting, fishing, chasing sheep, baking scones…', 80, v => { draft.hobby = v; });
    } else if (activeSection === 'personality') {
      element('h3', '', 'Personality', stage);
      const wrap = element('label', 'fp-creator-field', 'Type their personality (shapes how they talk, act & surprise you!)', stage);
      const ta = element('textarea', 'fp-textarea', null, wrap);
      ta.rows = 3; ta.maxLength = 160; ta.value = draft.personality;
      ta.placeholder = 'e.g. Cheeky and curious, loves gossiping with friends, a bit grumpy in the morning…';
      ta.addEventListener('input', () => { draft.personality = ta.value; });
    } else if (activeSection === 'outfit') {
      element('h3', '', 'Outfit & Job', stage);
      element('p', 'fp-creator-hint', 'Pick their job/outfit! Clothes colours are completely random, hair is shared for boys & girls, and some days their outfit randomly changes.', stage);
      const grid = element('div', 'fp-npc-grid', null, stage);
      for (const row of NPC_CATALOGUE.filter(r => r.category === 'folk')) {
        const card = btn(grid, '', () => { draft.role = row.id; renderSection(); updateSummary(); }, 'fp-npc-card');
        card.setAttribute('aria-pressed', String(draft.role === row.id));
        element('strong', '', row.mounted ? `${row.name} (mounted)` : row.name, card);
        element('span', '', row.description, card);
      }
    }
  };

  for (const [key, label] of sections) {
    const b = btn(nav, label, () => { activeSection = key; draft._section = key; renderSection(); updateSummary(); }, 'fp-creator-tab');
    navBtns.set(key, b);
  }
  renderSection();
  updateSummary();

  const buildPayload = () => {
    const finalName = (nameIn.value || draft.name || '').trim().slice(0, 32);
    const ageGroup = draft.ageGroup || (draft.role === 'child' ? 'child' : 'adult');
    const profile = normalizeProfile({
      ageGroup, age: draft.age, gender: draft.gender, parents: draft.parents,
      friends: draft.friends, family: draft.family, dream: draft.dream, hobby: draft.hobby,
      personality: draft.personality, routines: draft.routines,
      clothesSeed: draft.clothesSeed, hairStyle: draft.hairStyle,
    }, draft.role);
    return { role: draft.role, name: finalName, profile };
  };

  element('p', 'fp-creator-hint', 'Once you create someone, they stay who they are — you cannot edit them later.', parent);
  const actions = element('div', 'fp-creator-actions', null, parent);
  btn(actions, '🏠 Create & Move In at Home', () => {
    const payload = buildPayload();
    const pos = draft.home || [
      Math.round(game.player.pos.x + 1),
      Math.max(2, Math.min(62, Math.floor(game.player.pos.y))),
      Math.round(game.player.pos.z),
    ];
    if (game.spawnCustomNpc(payload.role, payload.name, pos, payload.profile)) game.ui.panel.close();
  }, 'fp-primary');
  btn(actions, '🎯 Aim & Place in 3D', () => {
    const payload = buildPayload();
    game.ui.select({ type: 'npc', ...payload });
  });
}

function renderRosterTab(parent, game) {
  const spawned = game.population?.customList?.() || [];
  element('p', '', `${spawned.length}/${MAX_NPCS} villagers, animals & pen spawners in your world. Villagers are permanent once created — talk to them or remove them below.`, parent);
  if (!spawned.length) {
    element('p', 'fp-creator-hint', 'No custom people or animals placed yet! Switch to Create Person or Animals & Pens to populate your village.', parent);
    return;
  }
  const list = element('div', 'fp-npc-list', null, parent);
  for (const npc of spawned) {
    const row = element('div', 'fp-npc-row', null, list);
    const spec = npcRoleById(npc.role);
    const info = element('div', 'fp-npc-info', null, row);
    const hx = Math.floor(npc.home?.x ?? 0), hz = Math.floor(npc.home?.z ?? 0);
    const p = npc.profile;
    const tag = npc.spawner ? 'Pen Spawner'
      : npc.animal ? (p?.animalPersonality ? `${spec?.name} · ${p.animalPersonality}` : spec?.name)
      : `${npc.job ? 'Waiter' : spec?.name || npc.role}${p ? ` · ${p.ageGroup} (${p.age}, ${p.gender})` : ''} · ${MOOD_LABELS[npc.expression || 'neutral']}`;
    element('strong', '', npc.name || spec?.name || npc.role, info);
    element('span', '', `${tag} · (${hx}, ${hz})`, info);
    const btns = element('div', 'fp-npc-row-btns', null, row);
    if (!spec?.animal && !spec?.spawner) btn(btns, 'Talk', () => game.openNpcChat(npc));
    btn(btns, 'Remove', () => {
      if (game.send('npc-remove', { npcId: npc.id })) game.ui.panel.close();
    }, 'fp-danger');
  }
}

export function renderPeoplePanel(parent, game) {
  const spawnedCount = (game.population?.customList?.() || []).length;
  let tab = 'create';
  const draft = makeDraft();
  const top = element('div', 'fp-people-tabs', null, parent);
  const body = element('div', 'fp-people-body', null, parent);

  const render = () => {
    top.replaceChildren();
    body.replaceChildren();
    for (const [id, label] of [['create', '✨ Create Person'], ['animals', '🐑 Animals & Pens'], ['roster', `🏘️ Town Folk (${spawnedCount}/${MAX_NPCS})`]]) {
      const b = btn(top, label, () => { tab = id; render(); });
      b.setAttribute('aria-pressed', String(tab === id));
    }
    btn(top, '🎲 Quick Random', () => {
      const roles = NPC_CATALOGUE.filter(r => r.category === 'folk');
      const pick = roles[Math.floor(Math.random() * roles.length)];
      game.ui.select({ type: 'npc', role: pick.id, name: '', profile: normalizeProfile({ ageGroup: pick.id === 'child' ? 'child' : 'adult', gender: Math.random() < 0.5 ? 'boy' : 'girl' }, pick.id) });
    });
    if (tab === 'create') renderCreatorTab(body, game, draft);
    else if (tab === 'animals') renderAnimalsTab(body, game);
    else renderRosterTab(body, game);
  };
  render();
}
