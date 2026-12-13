// Free Play NPC speech bubbles + live <=4B LLM dialogue via /brain/api/talk/generic.
import * as THREE from 'three';
import { talkGeneric } from '../npc.js';
import { B } from '../defs.js';
import { npcRoleById, fallbackRemark } from './npc-catalogue.js';

function drawBubbleTexture(text) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 148;
  const ctx = c.getContext?.('2d');
  if (!ctx || !ctx.measureText) return null;
  const words = String(text || '').trim().slice(0, 110).split(/\s+/);
  const lines = [];
  let cur = '';
  ctx.font = '600 22px Georgia, serif';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > 456 && cur) { lines.push(cur); cur = w; }
    else cur = test;
    if (lines.length >= 3) break;
  }
  if (cur && lines.length < 3) lines.push(cur);
  const h = 34 + lines.length * 30;
  const y0 = Math.max(4, Math.floor((c.height - h - 14) / 2));
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = 'rgba(18, 20, 16, 0.88)';
  ctx.strokeStyle = '#dfc068';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(12, y0, c.width - 24, h, 14) : ctx.rect(12, y0, c.width - 24, h);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f3ecd8';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, c.width / 2, y0 + 24 + i * 30));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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
    const tex = drawBubbleTexture(text);
    if (!tex) return;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    const spec = npcRoleById(member.role);
    sprite.scale.set(3.2, 0.92, 1);
    sprite.position.set(0, spec?.mounted ? 3.55 : member.role === 'child' ? 2.15 : 2.65, 0);
    sprite.renderOrder = 12;
    member.rig.group.add(sprite);
    this.bubbles.set(member.id, { sprite, tex, mat, ttl: seconds });
  }

  clearBubble(id) {
    const old = this.bubbles.get(id);
    if (!old) return;
    old.sprite.removeFromParent();
    old.tex.dispose();
    old.mat.dispose();
    this.bubbles.delete(id);
  }

  surroundings(pos) {
    const w = this.game.world;
    if (!w || !pos) return 'a player-built town on the North York Moors';
    let stone = 0, wood = 0, future = 0, lamps = 0;
    const bx = Math.floor(pos.x), by = Math.floor(pos.y), bz = Math.floor(pos.z);
    for (let dx = -6; dx <= 6; dx += 2) {
      for (let dz = -6; dz <= 6; dz += 2) {
        for (let dy = 0; dy <= 5; dy += 2) {
          const id = w.getBlock(bx + dx, Math.min(63, Math.max(1, by + dy)), bz + dz);
          if (id === B.STONEBRICK || id === B.COBBLE || id === B.RBRICK) stone++;
          else if (id === B.PLANKS || id === B.LOG) wood++;
          else if (id >= 200 && id <= 208) future++;
          else if (id === B.LANTERN || id === B.TORCH) lamps++;
        }
      }
    }
    const notes = [];
    if (future >= 3) notes.push('gleaming futuristic buildings and machines');
    if (stone >= 5) notes.push('grand stone walls and towers');
    else if (wood >= 4) notes.push('cosy timber houses');
    if (lamps >= 1) notes.push('warm street lanterns');
    return notes.length ? `a custom town built by the players with ${notes.join(', ')}` : 'a brand-new custom town on the moor';
  }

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
    const stateDesc = member.recovery > 0 ? 'just recovered from a big cartoon blast'
      : spec?.mounted ? 'riding a moorland pony down the town lanes'
      : member.state === 'social' ? 'chatting with a neighbour in town'
      : 'strolling around the town';
    const era = spec?.viking ? 'viking' : '1900';
    const voice = spec?.viking
      ? 'Reply naturally in character in 1 or 2 short, friendly, spirited Viking Age (c. 900 AD Danelaw) sentences (family-friendly Norse charm — longships, mead halls, runes, sagas). No stage directions or asterisks.'
      : 'Reply naturally in character in 1 or 2 short, friendly, lively sentences (family-friendly, Yorkshire moorland charm). No stage directions or asterisks.';
    const ctx = [
      `You are ${name}, a ${role} living in ${this.surroundings(member.pos)} in Moorstead Free Play.`,
      `Right now you are ${stateDesc}.`,
      voice,
      recent ? `Recent chat:\n${recent}` : '',
    ].filter(Boolean).join('\n');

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
