// Centralized NPC speech bubbles, floating gold-trimmed nameplates, and surroundings context.
// Shared across Victorian 1900, Viking 900 AD, Multiplayer, and Free Play.
import { softContext } from './softCanvas.js';
import * as THREE from 'three';
import { B } from './defs.js';

// Render a crisp gold-trimmed floating nameplate sprite above a villager / townsperson.
export function createNameplateSprite(name, roleLabel = '') {
  if (typeof document === 'undefined' || !name) return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 56;
  const ctx = softContext(c);
  if (!ctx || !ctx.fillText) return null;
  ctx.fillStyle = 'rgba(14, 16, 13, 0.76)';
  ctx.fillRect(6, 6, c.width - 12, c.height - 12);
  ctx.fillStyle = 'rgba(223, 192, 104, 0.8)';
  ctx.fillRect(6, c.height - 9, c.width - 12, 3);
  ctx.fillStyle = '#f2ebd6';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(name).slice(0, 22), 128, roleLabel ? 22 : 28);
  if (roleLabel) {
    ctx.fillStyle = '#dfc068';
    ctx.font = 'italic 13px Georgia, serif';
    ctx.fillText(String(roleLabel).slice(0, 24), 128, 41);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const spr = new THREE.Sprite(mat);
  spr.scale.set(1.55, 0.36, 1);
  spr.renderOrder = 10;
  return { spr, tex, mat };
}

// Render a word-wrapped floating speech bubble texture + sprite.
export function createSpeechBubbleSprite(text, { maxWidthPx = 456, scaleX = 3.2, scaleY = 0.92 } = {}) {
  if (typeof document === 'undefined' || !text) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 148;
  const ctx = softContext(c);
  if (!ctx || !ctx.measureText) return null;
  const words = String(text).trim().slice(0, 120).split(/\s+/);
  const lines = [];
  let cur = '';
  ctx.font = '600 22px Georgia, serif';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxWidthPx && cur) { lines.push(cur); cur = w; }
    else cur = test;
    if (lines.length >= 3) break;
  }
  if (cur && lines.length < 3) lines.push(cur);
  const h = 34 + lines.length * 30;
  const y0 = Math.max(4, Math.floor((c.height - h - 14) / 2));
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = 'rgba(18, 20, 16, 0.90)';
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
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scaleX, scaleY, 1);
  sprite.renderOrder = 12;
  return { sprite, tex, mat };
}

// Inspect surrounding voxel blocks around `pos` so AI villagers comment naturally on
// stone castles, timber cottages, glowing lanterns, Viking halls, or futuristic builds.
export function describeSurroundings(world, pos) {
  if (!world || !pos) return 'a settlement on the North York Moors';
  let stone = 0, wood = 0, future = 0, viking = 0, lamps = 0, water = 0;
  const bx = Math.floor(pos.x), by = Math.floor(pos.y), bz = Math.floor(pos.z);
  for (let dx = -6; dx <= 6; dx += 2) {
    for (let dz = -6; dz <= 6; dz += 2) {
      for (let dy = 0; dy <= 5; dy += 2) {
        const id = world.getBlock(bx + dx, Math.min(63, Math.max(1, by + dy)), bz + dz);
        if (id === B.STONEBRICK || id === B.COBBLE || id === B.RBRICK) stone++;
        else if (id === B.PLANKS || id === B.LOG) wood++;
        else if (id >= 200 && id <= 208) future++;
        else if (id >= 218 && id <= 221) viking++;
        else if (id === B.LANTERN || id === B.TORCH || id === 225) lamps++;
        else if (id === B.WATER) water++;
      }
    }
  }
  const notes = [];
  if (future >= 3) notes.push('gleaming futuristic buildings and machines');
  if (viking >= 3) notes.push('carved Norse timber halls and runestones');
  if (stone >= 5) notes.push('grand stone walls and towers');
  else if (wood >= 4) notes.push('cosy timber houses');
  if (water >= 4) notes.push('a sparkling riverside');
  if (lamps >= 1) notes.push('warm street lanterns');
  return notes.length ? `a lively town with ${notes.join(', ')}` : 'a moorland settlement on the North York Moors';
}

// Build a clean era-consistent dialogue context prompt (1900 Yorkshire vs 900 AD Viking Danelaw).
export function buildDialogueContext({ name, role, surroundings, activity, era = '1900', recent = '' }) {
  const voice = era === 'viking'
    ? 'Reply naturally in character in 1 or 2 short, friendly, spirited Viking Age (c. 900 AD Danelaw) sentences (family-friendly Norse charm — longships, mead halls, runes, sagas). No stage directions or asterisks.'
    : 'Reply naturally in character in 1 or 2 short, friendly, lively sentences (family-friendly, Yorkshire moorland charm). No stage directions or asterisks.';
  return [
    `You are ${name}, a ${role} living in ${surroundings}.`,
    activity ? `Right now you are ${activity}.` : '',
    voice,
    recent ? `Recent chat:\n${recent}` : '',
  ].filter(Boolean).join('\n');
}
