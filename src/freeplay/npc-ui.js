// Free Play Town Folk spawner panel & live AI conversation UI.
import { NPC_CATALOGUE, MAX_NPCS, npcRoleById } from './npc-catalogue.js';
import { element } from './ui.js';

function button(parent, text, action, className = '') {
  const el = element('button', className, text, parent);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

export function renderPeoplePanel(parent, game) {
  const spawned = game.population?.customList?.() || [];
  element('p', '', `Populate the towns you build! Choose a townsperson or animal (${spawned.length}/${MAX_NPCS} placed), then aim at the ground and press Place. Press T near any townsperson to talk to them.`, parent);

  const nameRow = element('label', 'fp-npc-name-row', 'Optional custom name ', parent);
  const nameInput = element('input', '', null, nameRow);
  nameInput.type = 'text';
  nameInput.maxLength = 32;
  nameInput.placeholder = 'Leave blank for a Yorkshire name';

  const pickRole = (role) => {
    const customName = nameInput.value.trim().slice(0, 32);
    game.ui.select({ type: 'npc', role: role.id, name: customName });
  };

  element('h3', '', 'Town Folk (talkable · live AI speech)', parent);
  const folkGrid = element('div', 'fp-npc-grid', null, parent);
  for (const row of NPC_CATALOGUE.filter(r => r.category === 'folk')) {
    const card = button(folkGrid, '', () => pickRole(row), 'fp-npc-card');
    element('strong', '', row.mounted ? `${row.name} (mounted)` : row.name, card);
    element('span', '', row.description, card);
  }

  element('h3', '', 'Town Animals & Horses', parent);
  const animalGrid = element('div', 'fp-npc-grid', null, parent);
  for (const row of NPC_CATALOGUE.filter(r => r.category === 'animal')) {
    const card = button(animalGrid, '', () => pickRole(row), 'fp-npc-card');
    element('strong', '', row.name, card);
    element('span', '', row.description, card);
  }

  if (spawned.length) {
    element('h3', '', `Living in your towns (${spawned.length})`, parent);
    const list = element('div', 'fp-npc-list', null, parent);
    for (const npc of spawned) {
      const row = element('div', 'fp-npc-row', null, list);
      const spec = npcRoleById(npc.role);
      const info = element('div', 'fp-npc-info', null, row);
      const hx = Math.floor(npc.home?.x ?? npc.home?.[0] ?? 0);
      const hz = Math.floor(npc.home?.z ?? npc.home?.[2] ?? 0);
      element('strong', '', npc.name || spec?.name || npc.role, info);
      element('span', '', `${spec?.name || npc.role} · (${hx}, ${hz})`, info);
      const btns = element('div', 'fp-npc-row-btns', null, row);
      if (!spec?.animal) {
        button(btns, 'Talk', () => game.openNpcChat(npc));
      }
      button(btns, 'Remove', () => {
        if (game.send('npc-remove', { npcId: npc.id })) game.ui.panel.close();
      }, 'fp-danger');
    }
  }

  const nearbyFolk = (game.population?.members || []).filter(m => m.rig && !m.animal).slice(0, 6);
  if (nearbyFolk.length) {
    element('h3', '', `Nearby village folk (${nearbyFolk.length})`, parent);
    const list = element('div', 'fp-npc-list', null, parent);
    for (const npc of nearbyFolk) {
      const row = element('div', 'fp-npc-row', null, list);
      const spec = npcRoleById(npc.role);
      const info = element('div', 'fp-npc-info', null, row);
      element('strong', '', npc.name || spec?.name || npc.role, info);
      element('span', '', spec?.name || npc.role, info);
      const btns = element('div', 'fp-npc-row-btns', null, row);
      button(btns, 'Talk', () => game.openNpcChat(npc));
    }
  }
}

const QUICK_PROMPTS = [
  'What do you think of our town?',
  'What are you up to today?',
  'Tell me a story about this place!',
  'Watch out — we might build something huge nearby!',
];

export function renderTalkPanel(parent, game, member) {
  if (!member) {
    element('p', '', 'Walk closer to a townsperson and press T to have a natter.', parent);
    return;
  }
  const spec = npcRoleById(member.role);
  const npcName = member.name || spec?.name || 'Villager';
  const roleLabel = spec?.name || member.role || 'Villager';
  if (game.npcChat.activeMember && game.npcChat.activeMember !== member) {
    game.npcChat.activeMember.talking = false;
  }
  game.npcChat.activeMember = member;
  member.talking = true;
  game.ui.panel.addEventListener('close', () => {
    member.talking = false;
    if (game.npcChat.activeMember === member) game.npcChat.activeMember = null;
  }, { once: true });
  element('p', 'fp-chat-sub', `${npcName} · ${roleLabel} (powered by local AI)`, parent);

  const log = element('div', 'fp-chat-log', null, parent);
  const renderLog = (thinking = false) => {
    log.replaceChildren();
    const hist = game.npcChat.histories.get(member.id) || [];
    if (!hist.length && !thinking) {
      element('p', 'fp-chat-empty', `Say hello to ${npcName}, or tap a question below!`, log);
    }
    for (const item of hist) {
      const p = element('p', item.who === npcName ? 'fp-chat-npc' : 'fp-chat-you', null, log);
      element('strong', '', item.who + ': ', p);
      p.append(document.createTextNode(item.text));
    }
    if (thinking) element('p', 'fp-chat-thinking', `${npcName} is thinking…`, log);
    log.scrollTop = log.scrollHeight;
  };
  renderLog(false);

  const quick = element('div', 'fp-chat-quick', null, parent);
  const form = element('form', 'fp-chat-form', null, parent);
  const input = element('input', '', null, form);
  input.type = 'text';
  input.maxLength = 160;
  input.placeholder = `Say something to ${npcName}…`;
  const sendBtn = element('button', 'fp-primary', 'Send', form);
  sendBtn.type = 'submit';

  let busy = false;
  const send = async (text) => {
    const msg = String(text || '').trim();
    if (!msg || busy) return;
    busy = true;
    input.disabled = true; sendBtn.disabled = true;
    member.talking = true;
    const speaker = game.player?.name || 'Visitor';
    let hist = game.npcChat.histories.get(member.id);
    if (!hist) { hist = []; game.npcChat.histories.set(member.id, hist); }
    hist.push({ who: speaker, text: msg });
    if (hist.length > 8) hist.splice(0, hist.length - 8);
    renderLog(true);
    try {
      await game.npcChat.reply(member, msg, speaker);
    } finally {
      busy = false;
      input.disabled = false; sendBtn.disabled = false;
      if (!game.ui.panel.open) member.talking = false;
      renderLog(false);
      if (game.ui.panel.open) input.focus();
    }
  };

  for (const prompt of QUICK_PROMPTS) {
    button(quick, prompt, () => send(prompt));
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value;
    input.value = '';
    send(text);
  });
  requestAnimationFrame(() => { if (game.ui.panel.open) input.focus(); });
}
