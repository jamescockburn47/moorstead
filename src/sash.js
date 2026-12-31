import { softContext } from './softCanvas.js';
import * as THREE from 'three';
let _litTex = null;
export function litWindowTexture() {
  if (_litTex) return _litTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 16; c.height = 16;
  const ctx = softContext(c);
  if (!ctx?.createRadialGradient) return null;
  const g = ctx.createRadialGradient(8, 10, 1, 8, 8, 10);
  g.addColorStop(0, '#ffe49e');
  g.addColorStop(0.55, '#d9933c');
  g.addColorStop(1, '#8c4e18');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 16);
  // outer sash frame + cross mullions
  ctx.fillStyle = '#24180e';
  ctx.fillRect(0, 0, 16, 2); ctx.fillRect(0, 14, 16, 2);
  ctx.fillRect(0, 0, 2, 16); ctx.fillRect(14, 0, 2, 16);
  ctx.fillRect(7, 0, 2, 16); ctx.fillRect(0, 7, 16, 2);
  _litTex = new THREE.CanvasTexture(c);
  _litTex.magFilter = THREE.NearestFilter;
  _litTex.minFilter = THREE.NearestFilter;
  _litTex.colorSpace = THREE.SRGBColorSpace;
  return _litTex;
}
