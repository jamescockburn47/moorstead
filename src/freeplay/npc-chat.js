// Free Play NPC speech bubbles + live <=4B LLM dialogue via centralized src/npcSpeech.js.
import { talkGeneric } from '../npc.js';
import { createSpeechBubbleSprite, describeSurroundings, buildDialogueContext } from '../npcSpeech.js';
import { npcRoleById, fallbackRemark } from './npc-catalogue.js';

export class FreeplayNpcChat {
  constructor(game) {
    this.game = game;
    this.bubbles = new Map();       // member.id -> { sprite, tex, mat, ttl }
    this.histories = new Map();     // member.id -> [{ who, text }]
    this.banterBusy = false;
    this.banterCool = 8;
    this.activeMember = null;
    this.brainFailedUntil = 0;
  }

  speak(member, text, seconds = 5.5) {
    if (!member?.rig || !text) return;
    this.clearBubble(member.id);
    const bubble = createSpeechBubbleSprite(text);
    if (!bubble) return;
    const spec = npcRoleById(member.role);
    bubble.sprite.position.set(0, spec?.mounted ? 3.55 : member.role === 'child' ? 2.15 : 2.65, 0);
    member.rig.group.add(bubble.sprite);
    this.bubbles.set(member.id, { ...bubble, ttl: seconds });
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

  async reply(member, message, playerName) {
    const role = member.role || 'villager';
    const spec = npcRoleById(role);
    const name = member.name || spec?.name || 'Villager';
    const speaker = playerName || 'Visitor';
    const hist = this.histories.get(member.id) || [];
    const last = hist[hist.length - 1];
    const alreadyLogged = last && last.who === speaker && last.text === message;
    const prior = alreadyLogged ? hist.slice(0, -1) : hist;
    const recent = prior.slice(-4).map(h => `${h.who}: ${h.text}`).join('\n');
    const activity = member.recovery > 0 ? 'just recovered from a big cartoon blast'
      : spec?.mounted ? 'riding a moorland pony down the town lanes'
      : member.state === 'social' ? 'chatting with a neighbour in town'
      : 'strolling around the town';
    const era = spec?.viking ? 'viking' : '1900';
    const ctx = buildDialogueContext({ name, role, surroundings: this.surroundings(member.pos), activity, era, recent });

    let text = '';
    const canTryBrain = Date.now() > this.brainFailedUntil;
    if (canTryBrain) {
      try {
        const res = await talkGeneric({ name, role, village: 'our town', mood: 'cheerful', era }, message, speaker, ctx, era);
        if (res && typeof res.reply === 'string' && res.reply.trim()) text = res.reply.trim();
      } catch {
        this.brainFailedUntil = Date.now() + 15000;
      }
    }
    if (!text) text = fallbackRemark(role, Math.random, member.recovery > 0);
    if (!alreadyLogged) hist.push({ who: speaker, text: message });
    hist.push({ who: name, text });
    if (hist.length > 8) hist.splice(0, hist.length - 8);
    this.histories.set(member.id, hist);
    this.speak(member, text, 6.5);
    return text;
  }

  async banter(a, b) {
    if (this.banterBusy || !a?.rig || !b?.rig) return;
    this.banterBusy = true;
    try {
      const nameA = a.name || 'Neighbour', nameB = b.name || 'Neighbour';
      const canTryBrain = Date.now() > this.brainFailedUntil;
      let lineA = '', lineB = '';
      if (canTryBrain) {
        try {
          const r1 = await talkGeneric(
            { name: nameA, role: a.role, village: 'our town', mood: 'cheerful' },
            `You meet ${nameB} the ${b.role} on the street.`, null,
            `You are ${nameA} (${a.role}) meeting ${nameB} (${b.role}) in ${this.surroundings(a.pos)}. Say ONE brief friendly sentence. No asterisks.`
          );
          lineA = r1?.reply?.trim() || '';
        } catch { this.brainFailedUntil = Date.now() + 20000; }
      }
      if (!lineA) lineA = fallbackRemark(a.role, Math.random);
      this.speak(a, lineA, 4.8);
      await new Promise(r => setTimeout(r, 2200));
      if (!this.game.active || !b.rig) return;
      if (canTryBrain && Date.now() > this.brainFailedUntil) {
        try {
          const r2 = await talkGeneric(
            { name: nameB, role: b.role, village: 'our town', mood: 'cheerful' },
            lineA, null,
            `You are ${nameB} (${b.role}). ${nameA} just said: "${lineA}". Reply in ONE brief cheerful sentence. No asterisks.`
          );
          lineB = r2?.reply?.trim() || '';
        } catch { this.brainFailedUntil = Date.now() + 20000; }
      }
      if (!lineB) lineB = fallbackRemark(b.role, Math.random);
      this.speak(b, lineB, 4.8);
    } finally {
      this.banterBusy = false;
      this.banterCool = 20 + Math.random() * 14;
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
      if (!m.rig || !m.pos || m.animal || m.state !== 'social' || !m.partner || m.partner.animal) continue;
      if (Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z) < 20) {
        this.banter(m, m.partner);
        break;
      }
    }
  }

  dispose() {
    for (const id of [...this.bubbles.keys()]) this.clearBubble(id);
    this.histories.clear();
  }
}
