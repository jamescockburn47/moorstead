// Procedural icon & floating label sprite helpers for the Free Play Highlighter.
import { softContext } from '../softCanvas.js';
import * as THREE from 'three';

let cachedIcon = null;

export function getHighlighterIconURL() {
  if (cachedIcon || typeof document === 'undefined') return cachedIcon;
  const c = document.createElement('canvas');
  c.width = c.height = 40;
  const ctx = softContext(c);
  ctx.save();
  ctx.fillStyle = '#ffe073';
  ctx.strokeStyle = '#ff9820';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(20, 4); ctx.lineTo(34, 12); ctx.lineTo(20, 20); ctx.lineTo(6, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(76, 201, 240, 0.85)';
  ctx.beginPath(); ctx.moveTo(6, 12); ctx.lineTo(20, 20); ctx.lineTo(20, 35); ctx.lineTo(6, 27); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 111, 174, 0.85)';
  ctx.beginPath(); ctx.moveTo(34, 12); ctx.lineTo(20, 20); ctx.lineTo(20, 35); ctx.lineTo(34, 27); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(20, 12, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  cachedIcon = c.toDataURL();
  return cachedIcon;
}

export function makeLabelSprite(text, cssColour) {
  const canvas = document.createElement('canvas');
  const ctx = softContext(canvas);
  ctx.font = 'bold 28px system-ui, sans-serif';
  const padX = 22, label = String(text || 'Place').slice(0, 32);
  const w = Math.max(120, Math.ceil(ctx.measureText(label).width) + padX * 2);
  const h = 54;
  canvas.width = w; canvas.height = h;
  ctx.fillStyle = 'rgba(14, 30, 34, 0.90)';
  ctx.strokeStyle = cssColour || '#ffc84a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(3, 3, w - 6, h - 6, 14);
  ctx.fill(); ctx.stroke();
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillStyle = '#fff9e6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(Math.max(1.8, w / 52), Math.max(0.85, h / 52), 1);
  sprite.renderOrder = 18;
  return { sprite, tex, mat };
}
