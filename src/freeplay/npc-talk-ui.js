// Free Play live NPC conversation panel with mood/facial-expression badge,
// real spoken voice toggle, dynamic prompts (including apology when grumpy), and profile hints.
import { npcRoleById } from './npc-catalogue.js';
import { MOOD_LABELS } from './npc-expressions.js';
import { element } from './ui.js';

function button(parent, text, action, className = '') {
  const el = element('button', className, text, parent);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

function quickPromptsFor(member, waiter) {
  const prompts = [];
  if (member.mood !== 'grumpy' && member.profile?.ageGroup !== 'baby') {
    if (member.job) prompts.push('You can stop being a waiter now. Thank you!');
    else if (waiter?.folk.staff.nearestTable(member.pos)) prompts.push('Will you be a waiter, please?');
    if (waiter?.orders.has(member)) prompts.push('Would you like anything else?');
    else if (!member.serving && waiter?.sense(member).near) prompts.push("Hello, I'm your waiter! What would you like today?");
  }
  if (member.mood === 'grumpy') {
    prompts.push("I'm really sorry! Can we be friends again?");
    prompts.push("You're actually really nice, please smile!");
  } else {
    prompts.push('What are you up to today?');
    prompts.push('Tell me about your hobbies and dreams!');
  }
  if (member.profile?.age != null) prompts.push('How old are you and who is in your family?');
  else prompts.push('What do you think of our village?');
  prompts.push('Want to hear a silly banana joke?');
  return prompts;
}

export function renderTalkPanel(parent, game, member) {
  if (!member) {
    element('p', '', 'Walk closer to a townsperson and press T to have a natter.', parent);
    return;
  }
  const spec = npcRoleById(member.role);
  const npcName = member.name || spec?.name || 'Villager';
  const roleLabel = member.job ? 'Waiter' : spec?.name || member.role || 'Villager';
  if (game.npcChat.activeMember && game.npcChat.activeMember !== member) {
    game.npcChat.activeMember.talking = false;
  }
  game.npcChat.activeMember = member;
  member.talking = true;
  game.ui.panel.addEventListener('close', () => {
    member.talking = false;
    if (game.npcChat.activeMember === member) game.npcChat.activeMember = null;
  }, { once: true });

  const topBar = element('div', 'fp-talk-header', null, parent);
  const meta = element('div', '', null, topBar);
  const ageInfo = member.profile ? ` · ${member.profile.ageGroup} (age ${member.profile.age})` : '';
  element('p', 'fp-chat-sub', `${npcName} · ${roleLabel}${ageInfo}`, meta);
  const moodLine = element('p', 'fp-talk-mood', '', meta);

  const updateMood = () => {
    const key = member.huffTimer > 0 ? 'huff' : (member.expression || (member.mood === 'grumpy' ? 'frown' : 'neutral'));
    const act = member.currentActivity ? ` · ${member.currentActivity}` : '';
    moodLine.textContent = `${MOOD_LABELS[key] || MOOD_LABELS.neutral}${act}`;
  };
  updateMood();

  if (member.profile?.personality || member.profile?.hobby) {
    const bits = [];
    if (member.profile.personality) bits.push(`Personality: ${member.profile.personality}`);
    if (member.profile.hobby) bits.push(`Hobby: ${member.profile.hobby}`);
    if (member.profile.dream) bits.push(`Dream: ${member.profile.dream}`);
    element('p', 'fp-creator-hint', bits.join(' · '), parent);
  }

  const log = element('div', 'fp-chat-log', null, parent);
  const quick = element('div', 'fp-chat-quick', null, parent);
  const form = element('form', 'fp-chat-form', null, parent);
  const input = element('input', '', null, form);
  input.type = 'text';
  input.maxLength = 160;
  input.placeholder = `Say something nice, ask a question, or chat with ${npcName}…`;
  const sendBtn = element('button', 'fp-primary', 'Send', form);
  sendBtn.type = 'submit';

  const renderLog = (thinking = false) => {
    log.replaceChildren();
    const hist = game.npcChat.histories.get(member.id) || [];
    if (!hist.length && !thinking) {
      element('p', 'fp-chat-empty', `Say hello to ${npcName}, ask a question, or try a prompt below!`, log);
    }
    for (const item of hist) {
      const p = element('p', item.who === npcName ? 'fp-chat-npc' : 'fp-chat-you', null, log);
      element('strong', '', item.who + ': ', p);
      p.append(document.createTextNode(item.text));
    }
    if (thinking) element('p', 'fp-chat-thinking', `${npcName} is thinking…`, log);
    log.scrollTop = log.scrollHeight;
    updateMood();
  };

  let busy = false;
  const renderQuick = () => {
    quick.replaceChildren();
    for (const prompt of quickPromptsFor(member, game.tableFolk?.waiter)) button(quick, prompt, () => send(prompt));
  };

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
      if (!game.ui.panel.open || member.huffTimer > 0) member.talking = false;
      renderLog(false);
      renderQuick();
      if (game.ui.panel.open) input.focus();
    }
  };

  renderLog(false);
  renderQuick();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value;
    input.value = '';
    send(text);
  });
  requestAnimationFrame(() => { if (game.ui.panel.open) input.focus(); });
}
