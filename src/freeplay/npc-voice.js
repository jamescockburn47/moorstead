// Real spoken voices for Free Play villagers using the browser's built-in SpeechSynthesis.
// Tuned by age group (baby/child/adult/elderly), gender (boy/girl), mood, and NPC seed.
// Zero external binary assets; degrades silently when muted or unsupported.
import { strSeed } from '../noise.js';

function pickVoice(voices, gender, ageGroup, seed) {
  if (!voices?.length) return null;
  const english = voices.filter(v => /^en/i.test(v.lang || ''));
  const pool = english.length ? english : voices;
  const femHint = /(female|woman|girl|samantha|victoria|karen|serena|martha|kate|libby|sonia|hazel|susan|zira|moira|tessa|fiona)/i;
  const maleHint = /(male|man|boy|daniel|arthur|oliver|george|ryan|david|mark|alex|fred|james|thomas)/i;
  const preferUk = pool.filter(v => /en[-_]GB/i.test(v.lang || ''));
  const base = preferUk.length >= 2 ? preferUk : pool;
  let wanted = base;
  if (ageGroup === 'baby' || ageGroup === 'child' || gender === 'girl') {
    const fem = base.filter(v => femHint.test(v.name || ''));
    if (fem.length) wanted = fem;
  } else if (gender === 'boy') {
    const mal = base.filter(v => maleHint.test(v.name || ''));
    if (mal.length) wanted = mal;
  }
  return wanted[seed % wanted.length] || pool[seed % pool.length] || null;
}

export class FreeplayNpcVoice {
  constructor(game) {
    this.game = game;
    this.enabled = false; // Speech bubbles only by default
    this.lastSpokenAt = 0;
  }

  available() {
    return typeof window !== 'undefined'
      && typeof window.speechSynthesis !== 'undefined'
      && typeof window.SpeechSynthesisUtterance !== 'undefined';
  }

  stop() {
    if (!this.available()) return;
    try { window.speechSynthesis.cancel(); } catch {}
  }

  voiceParams(member) {
    const profile = member?.profile || {};
    const ageGroup = profile.ageGroup || (member?.role === 'child' ? 'child' : 'adult');
    const gender = profile.gender || 'boy';
    const seed = strSeed(String(member?.id || member?.name || 'npc'));
    const jitter = ((seed % 9) - 4) * 0.015;

    let pitch = 1.0, rate = 1.0;
    if (ageGroup === 'baby') {
      pitch = 1.82 + jitter;
      rate = 1.12;
    } else if (ageGroup === 'child') {
      pitch = (gender === 'girl' ? 1.4 : 1.3) + jitter;
      rate = 1.08;
    } else if (ageGroup === 'elderly') {
      pitch = (gender === 'girl' ? 1.02 : 0.78) + jitter;
      rate = 0.86;
    } else {
      pitch = (gender === 'girl' ? 1.18 : 0.88) + jitter;
      rate = 0.99;
    }

    const expr = member?.expression || 'neutral';
    if (expr === 'frown' || member?.mood === 'grumpy') { pitch -= 0.1; rate -= 0.06; }
    else if (expr === 'laugh') { pitch += 0.1; rate += 0.08; }
    else if (expr === 'surprised') { pitch += 0.16; rate += 0.06; }

    return {
      ageGroup, gender, seed,
      pitch: Math.max(0.55, Math.min(1.95, pitch)),
      rate: Math.max(0.72, Math.min(1.35, rate)),
    };
  }

  speak(member, text, { priority = false, distance = 0 } = {}) {
    if (!this.enabled || !text || !this.available()) return false;
    if (this.game?.settings?.muted) return false;
    const clean = String(text).replace(/[*_~`]/g, '').trim();
    if (!clean) return false;
    const now = Date.now();
    if (!priority && now - this.lastSpokenAt < 1800) return false;
    if (!priority && distance > 24) return false;
    try {
      const synth = window.speechSynthesis;
      if (priority) synth.cancel();
      else if (synth.speaking) return false;
      const utt = new window.SpeechSynthesisUtterance(clean.slice(0, 180));
      const params = this.voiceParams(member);
      utt.pitch = params.pitch;
      utt.rate = params.rate;
      utt.volume = priority ? 0.92 : Math.max(0.28, 0.85 - (distance / 26) * 0.55);
      const voices = synth.getVoices?.() || [];
      const chosen = pickVoice(voices, params.gender, params.ageGroup, params.seed);
      if (chosen) utt.voice = chosen;
      this.lastSpokenAt = now;
      synth.speak(utt);
      return true;
    } catch {
      return false;
    }
  }

  dispose() { this.stop(); }
}
