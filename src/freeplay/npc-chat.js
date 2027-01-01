// Free Play NPC speech bubbles, real spoken voices, live <=4B LLM dialogue,
// emotional reactions (smile/frown/grumpy-until-apology/laugh/surprised/huff),
// surprise lines, and personality-aware neighbour conversations.
import { talkGeneric } from '../npc.js';
import { createSpeechBubbleSprite, describeSurroundings, buildDialogueContext } from '../npcSpeech.js';
import { npcRoleById, fallbackRemark } from './npc-catalogue.js';
import { classifyPlayerMessage, analyzePersonality, personalitiesClash } from './npc-profile.js';
import { applyNpcExpression } from './npc-expressions.js';
import { FreeplayNpcVoice } from './npc-voice.js';
import { SURPRISE_ASIDES, profileSummary, smartLocalReply } from './npc-replies.js';
import { findVoxelPath } from './npc-pathfind.js';

export class FreeplayNpcChat {
  constructor(game) {
    this.game = game;
    this.bubbles = new Map();
    this.histories = new Map();
    this.voice = new FreeplayNpcVoice(game);
    this.banterBusy = false;
    this.banterCool = 8;
    this.activeMember = null;
    this.brainFailedUntil = 0;
  }

  speak(member, text, seconds = 5.5, { speakVoice = false, priority = false } = {}) {
    if (!member?.rig || !text) return;
    this.clearBubble(member.id);
    const bubble = createSpeechBubbleSprite(text);
    if (!bubble) return;
    const spec = npcRoleById(member.role);
    const ag = member.profile?.ageGroup;
    const y = spec?.mounted ? 3.55 : ag === 'baby' ? 1.55 : ag === 'child' || member.role === 'child' ? 2.15 : 2.65;
    bubble.sprite.position.set(0, y, 0);
    member.rig.group.add(bubble.sprite);
    this.bubbles.set(member.id, { ...bubble, ttl: seconds });
    if (speakVoice) {
      const pPos = this.game?.player?.pos;
      const dist = pPos && member.pos ? Math.hypot(member.pos.x - pPos.x, member.pos.z - pPos.z) : 0;
      this.voice.speak(member, text, { priority, distance: dist });
    }
  }

  clearBubble(id) {
    const old = this.bubbles.get(id);
    if (!old) return;
    old.sprite.removeFromParent();
    old.tex.dispose();
    old.mat.dispose();
    this.bubbles.delete(id);
  }

  surroundings(pos) { return describeSurroundings(this.game.world, pos); }

  _applyReaction(member, cls) {
    if (cls.tone === 'unkind') {
      member.mood = 'grumpy';
      member.expression = 'frown';
      member.exprTimer = 0; // stays grumpy until apology / kindness!
      if (cls.huff) {
        member.huffTimer = 6.5;
        const pPos = this.game?.player?.pos;
        if (pPos && member.pos) {
          const dx = member.pos.x - pPos.x, dz = member.pos.z - pPos.z;
          const len = Math.hypot(dx, dz) || 1;
          member.huffDir = { x: dx / len, z: dz / len };
          member.goal = null; member.state = 'stroll'; member.talking = false;
        }
      }
    } else if (cls.tone === 'apology' || cls.tone === 'kind') {
      member.mood = 'happy'; member.expression = 'smile'; member.exprTimer = 14; member.huffTimer = 0;
    } else if (cls.tone === 'funny') {
      if (member.mood === 'grumpy') member.mood = 'happy';
      member.expression = 'laugh'; member.exprTimer = 7;
    } else if (cls.tone === 'surprise') {
      member.expression = 'surprised'; member.exprTimer = 5.5;
    } else if (member.mood !== 'grumpy') {
      member.expression = 'smile'; member.exprTimer = 6;
    }
    if (member.rig) applyNpcExpression(member.rig, member.expression);
  }

  async reply(member, message, playerName) {
    const role = member.role || 'villager';
    const spec = npcRoleById(role);
    const name = member.name || spec?.name || 'Villager';
    const speaker = playerName || 'Visitor';
    const clock = this.game.population?.villageClock || 0;
    const wasGrumpy = member.mood === 'grumpy';
    const cls = classifyPlayerMessage(message);
    this._applyReaction(member, cls);

    const hist = this.histories.get(member.id) || [];
    const last = hist[hist.length - 1];
    const alreadyLogged = last && last.who === speaker && last.text === message;
    const prior = alreadyLogged ? hist.slice(0, -1) : hist;
    const recent = prior.slice(-4).map(h => `${h.who}: ${h.text}`).join('\n');

    const localAns = smartLocalReply(
      { ...member, mood: wasGrumpy && cls.tone !== 'apology' && cls.tone !== 'kind' ? 'grumpy' : member.mood },
      message, cls, clock
    );
    const hl = this.game?.highlighter;
    const hlPlace = hl?.matchText?.(message);
    const wantsGo = hlPlace && /\b(go|head|walk|run|pop|come|visit|check|meet|off|take|try|relax|spend)\b/i.test(message);
    // Playing restaurants, or asking where they are: answered from what is really around them.
    const waiter = this.game.tableFolk?.waiter, cross = cls.tone === 'unkind' || member.mood === 'grumpy';
    const served = cross ? null : waiter?.answer(member, message, speaker);
    let text = served || '';
    if (!text && wantsGo && !cls.huff) {
      const spot = hl.findWalkableTarget(this.game.world, hlPlace, member.pos);
      if (spot) {
        const path = findVoxelPath(this.game.world, member.pos, spot, { allowDoors: true, allowWater: false, maxNodes: 360 });
        member.path = path && path.length ? path : null;
        member.goal = path && path.length ? { ...path[0], allowWater: false } : { ...spot, allowWater: false };
        member.state = 'stroll';
        member.timer = 24;
        member.currentActivity = `heading to ${hlPlace.label}`;
        member.talking = false;
        const hint = hlPlace.description ? ` — ${hlPlace.description}` : '';
        text = `Right then, I'll head over to ${hlPlace.label} now${hint}!`;
      }
    }
    const canTryBrain = !text && Date.now() > this.brainFailedUntil && member.profile?.ageGroup !== 'baby';
    if (canTryBrain && !(wasGrumpy && cls.tone === 'neutral') && !cls.huff) {
      const here = waiter?.describe(member);
      const activity = here && (member.dining || !member.currentActivity) ? here : [here, member.currentActivity].filter(Boolean).join(', ') || (member.recovery > 0 ? 'just recovered from a big cartoon blast' : 'strolling around the town');
      const era = spec?.viking ? 'viking' : '1900';
      const extra = profileSummary(member, clock);
      const moodHint = cls.tone === 'unkind' ? 'Someone just said something unkind — react grumpily.'
        : cls.tone === 'apology' ? 'Someone apologised — forgive them warmly and smile.'
        : cls.tone === 'funny' ? 'React laughing cheerfully!'
        : cls.tone === 'surprise' ? 'React with genuine surprise!'
        : cls.isQuestion ? 'Answer their question directly using your details.' : '';
      const ctx = [
        buildDialogueContext({ name, role, surroundings: this.surroundings(member.pos), activity, era, recent }),
        extra ? `About you: ${extra}.` : '', moodHint,
      ].filter(Boolean).join('\n');
      try {
        const res = await talkGeneric({ name, role, village: 'our town', mood: member.mood || 'cheerful', era }, message, speaker, ctx, era);
        if (res && typeof res.reply === 'string' && res.reply.trim()) text = res.reply.trim();
      } catch {
        this.brainFailedUntil = Date.now() + 15000;
      }
    }
    if (!text) text = localAns || fallbackRemark(role, Math.random, member.recovery > 0);

    const traits = analyzePersonality(member.profile?.personality);
    const surpriseRate = member.profile?.ageGroup === 'baby' ? 0 : (0.12 + traits.cheeky * 0.16);
    if (!served && cls.tone !== 'unkind' && cls.tone !== 'apology' && !cls.isQuestion && Math.random() < surpriseRate) {
      const aside = SURPRISE_ASIDES[Math.floor(Math.random() * SURPRISE_ASIDES.length)];
      text = `${text} ${aside}`.slice(0, 180);
    }

    if (!alreadyLogged) hist.push({ who: speaker, text: message });
    hist.push({ who: name, text });
    if (hist.length > 8) hist.splice(0, hist.length - 8);
    this.histories.set(member.id, hist);
    this.speak(member, text, 6.5, { speakVoice: true, priority: true });
    return text;
  }

  async banter(a, b, scene = '') {
    if (this.banterBusy || !a?.rig || !b?.rig) return;
    this.banterBusy = true;
    try {
      const nameA = a.name || 'Neighbour', nameB = b.name || 'Neighbour';
      const clash = personalitiesClash(a.profile?.personality, b.profile?.personality);
      const canTryBrain = Date.now() > this.brainFailedUntil && a.profile?.ageGroup !== 'baby' && b.profile?.ageGroup !== 'baby';
      let lineA = '', lineB = '';
      if (canTryBrain) {
        try {
          const tone = clash ? 'Have a funny, family-friendly minor disagreement because your personalities clash.' : 'Say ONE brief friendly sentence.';
          const r1 = await talkGeneric(
            { name: nameA, role: a.role, village: 'our town', mood: clash ? 'grumpy' : 'cheerful' },
            scene || `You meet ${nameB} on the street.`, null,
            `You are ${nameA} (${profileSummary(a, this.game.population?.villageClock)}). ${scene || `Meeting ${nameB}.`} ${tone} No asterisks.`
          );
          lineA = r1?.reply?.trim() || '';
        } catch { this.brainFailedUntil = Date.now() + 20000; }
      }
      if (!lineA) {
        lineA = clash
          ? `Honestly ${nameB}, must you always be so loud round my lane?`
          : (a.profile?.hobby ? `Hey ${nameB}! Been busy with ${a.profile.hobby} today!` : fallbackRemark(a.role, Math.random));
      }
      if (clash) { a.expression = 'frown'; a.exprTimer = 5; applyNpcExpression(a.rig, 'frown'); }
      this.speak(a, lineA, 4.8, { speakVoice: true });
      await new Promise(r => setTimeout(r, 2400));
      if (!this.game.active || !b.rig) return;
      if (canTryBrain && Date.now() > this.brainFailedUntil) {
        try {
          const tone = clash ? 'Reply with a funny, cheekily dramatic comeback (family-friendly).' : 'Reply in ONE brief cheerful sentence.';
          const r2 = await talkGeneric(
            { name: nameB, role: b.role, village: 'our town', mood: clash ? 'cheeky' : 'cheerful' },
            lineA, null,
            `You are ${nameB} (${profileSummary(b, this.game.population?.villageClock)}). ${scene ? `You are both at a table sharing food and tea. ` : ''}${nameA} just said: "${lineA}". ${tone} No asterisks.`
          );
          lineB = r2?.reply?.trim() || '';
        } catch { this.brainFailedUntil = Date.now() + 20000; }
      }
      if (!lineB) {
        lineB = clash ? `Oh cheer up, ${nameA}! You need to laugh a bit more!` : `Lovely seeing you, ${nameA}! This village is the best!`;
      }
      b.expression = clash ? 'laugh' : 'smile'; b.exprTimer = 5; applyNpcExpression(b.rig, b.expression);
      this.speak(b, lineB, 4.8, { speakVoice: true });
    } finally {
      this.banterBusy = false;
      this.banterCool = 16 + Math.random() * 12;
    }
  }

  update(dt, playerPos) {
    for (const [id, b] of this.bubbles) {
      b.ttl -= dt;
      if (b.ttl <= 0) this.clearBubble(id);
    }
    if (this.banterCool > 0) this.banterCool -= dt;
    if (this.banterBusy || this.banterCool > 0 || !playerPos) return;
    const pop = this.game.population;
    if (!pop) return;
    for (const m of pop.allMembers()) {
      if (!m.rig || !m.pos || m.animal || m.spawner || m.state !== 'social' || !m.partner || m.partner.animal) continue;
      if (Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z) < 22) {
        this.banter(m, m.partner);
        break;
      }
    }
  }

  dispose() {
    this.voice.dispose();
    for (const id of [...this.bubbles.keys()]) this.clearBubble(id);
    this.histories.clear();
  }
}
