// Procedural 3D villager facial expressions (smile, frown, laugh, surprised, neutral).
// Swaps the front face canvas texture on a villager's sculpted head without adding meshes
// or mutating entities.js shared materials.
import { softContext } from '../softCanvas.js';
import * as THREE from 'three';

const _exprTex = new Map();
const _exprMat = new Map();

function buildFaceTexture(expression) {
  if (_exprTex.has(expression)) return _exprTex.get(expression);
  if (typeof document === 'undefined') { _exprTex.set(expression, null); return null; }
  const c = document.createElement('canvas');
  const SZ = 64;
  c.width = SZ * 2;
  c.height = SZ;
  const ctx = softContext(c);
  if (!ctx || typeof ctx.fillRect !== 'function') { _exprTex.set(expression, null); return null; }

  let s = 0x51a7 ^ (expression.length * 419);
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const px = (x, y, g, rA = 0, bA = 0) => {
    const rr = Math.max(0, Math.min(255, Math.round(g + rA)));
    const gg = Math.max(0, Math.min(255, Math.round(g)));
    const bb = Math.max(0, Math.min(255, Math.round(g + bA)));
    ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
    ctx.fillRect(x, y, 2, 2);
  };
  const rosyBoost = expression === 'laugh' ? 28 : expression === 'smile' ? 20 : expression === 'frown' ? 6 : 14;
  for (let y = 0; y < SZ; y += 2) {
    for (let x = 0; x < SZ * 2; x += 2) {
      let v = 244 + (rnd() - 0.5) * 8, rA = 0, bA = 0;
      if (y < 10) v -= 14;
      if (y >= 52) v -= 18;
      if (x < SZ && y >= 32 && y <= 42 && (x <= 18 || x >= 44)) { rA = rosyBoost; bA = -8; }
      if (x >= SZ && y < 22) v -= 12;
      px(x, y, v, rA, bA);
    }
  }
  // Nose bridge + base shadow (front panel [0..64))
  ctx.fillStyle = 'rgb(214,186,164)';
  ctx.fillRect(30, 26, 4, 11);
  ctx.fillStyle = 'rgb(184,152,130)';
  ctx.fillRect(28, 37, 8, 2);

  if (expression === 'frown') {
    // Angled furrowed grumpy brows
    ctx.fillStyle = 'rgb(102,72,56)';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(13 + i * 2, 17 + Math.floor(i * 0.8), 3, 3);
      ctx.fillRect(49 - i * 2, 17 + Math.floor(i * 0.8), 3, 3);
    }
    // Deep downturned frown mouth
    ctx.fillStyle = 'rgb(142,74,64)';
    ctx.fillRect(24, 45, 16, 3);
    ctx.fillRect(20, 47, 5, 3); ctx.fillRect(39, 47, 5, 3);
    ctx.fillRect(18, 49, 4, 3); ctx.fillRect(42, 49, 4, 3);
  } else if (expression === 'smile') {
    // Warm cheerful brows
    ctx.fillStyle = 'rgb(144,114,92)';
    ctx.fillRect(14, 18, 12, 3); ctx.fillRect(38, 18, 12, 3);
    // Big upturned smile
    ctx.fillStyle = 'rgb(174,98,86)';
    ctx.fillRect(22, 47, 20, 3);
    ctx.fillRect(18, 45, 5, 3); ctx.fillRect(41, 45, 5, 3);
    ctx.fillRect(16, 43, 4, 3); ctx.fillRect(44, 43, 4, 3);
    ctx.fillStyle = 'rgb(248,242,232)';
    ctx.fillRect(24, 46, 16, 2);
  } else if (expression === 'laugh') {
    // High happy brows + joyful crinkled cheeks
    ctx.fillStyle = 'rgb(144,114,92)';
    ctx.fillRect(14, 16, 12, 3); ctx.fillRect(38, 16, 12, 3);
    // Wide open laughing grin with teeth
    ctx.fillStyle = 'rgb(138,56,56)';
    ctx.fillRect(18, 43, 28, 9);
    ctx.fillRect(22, 51, 20, 3);
    ctx.fillStyle = 'rgb(252,248,240)';
    ctx.fillRect(20, 43, 24, 3);
    ctx.fillStyle = 'rgb(218,118,116)';
    ctx.fillRect(26, 49, 12, 3);
  } else if (expression === 'surprised') {
    // High arched surprised eyebrows
    ctx.fillStyle = 'rgb(120,92,74)';
    ctx.fillRect(15, 13, 10, 3); ctx.fillRect(13, 15, 4, 3);
    ctx.fillRect(39, 13, 10, 3); ctx.fillRect(47, 15, 4, 3);
    // Open 'O' mouth
    ctx.fillStyle = 'rgb(122,58,56)';
    ctx.fillRect(27, 43, 10, 10);
    ctx.fillStyle = 'rgb(176,104,96)';
    ctx.fillRect(25, 44, 2, 8); ctx.fillRect(37, 44, 2, 8);
    ctx.fillRect(27, 41, 10, 2); ctx.fillRect(27, 53, 10, 2);
  } else {
    // Calm neutral friendly expression
    ctx.fillStyle = 'rgb(156,126,104)';
    ctx.fillRect(14, 20, 12, 3); ctx.fillRect(38, 20, 12, 3);
    ctx.fillStyle = 'rgb(176,118,104)';
    ctx.fillRect(24, 45, 16, 3);
    ctx.fillStyle = 'rgb(206,144,128)';
    ctx.fillRect(26, 48, 12, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _exprTex.set(expression, tex);
  return tex;
}

export function expressionMaterial(skinHex = 0xd8ab8a, expression = 'neutral') {
  const expr = ['smile', 'frown', 'laugh', 'surprised'].includes(expression) ? expression : 'neutral';
  const key = `${skinHex}:${expr}`;
  let mat = _exprMat.get(key);
  if (!mat) {
    const map = buildFaceTexture(expr);
    mat = new THREE.MeshLambertMaterial({ color: skinHex, ...(map ? { map } : {}) });
    _exprMat.set(key, mat);
  }
  return mat;
}

export function applyNpcExpression(rig, expression = 'neutral') {
  if (!rig?.head) return;
  const expr = ['smile', 'frown', 'laugh', 'surprised'].includes(expression) ? expression : 'neutral';
  if (rig.expression === expr) return;
  rig.expression = expr;
  rig.head.material = expressionMaterial(rig.skinHex || 0xd8ab8a, expr);
}

export const MOOD_LABELS = Object.freeze({
  neutral: '🙂 Calm',
  smile: '😊 Smiling',
  frown: '😠 Grumpy',
  laugh: '😄 Laughing',
  surprised: '😮 Surprised',
  huff: '😤 In a huff',
});
