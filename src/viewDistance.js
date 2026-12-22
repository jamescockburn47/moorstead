// Centralized hardware-aware & FPS-adaptive render distance controller.
// Automatically gives powerful PCs much longer, richer voxel draw distances while
// stepping down smoothly on slower hardware so frame rate never degrades.
// Shared across Main 1900, Viking 900 AD, Multiplayer, and Free Play.

const LOW_END_GPU_RE = /(swiftshader|llvmpipe|mesa|intel hd|uhd 6|mali-4|adreno 3|adreno 4|powervr)/i;
const HIGH_END_GPU_RE = /(rtx|gtx|radeon rx|radeon pro|apple m[1-9]|arc a|quadro|titan|geforce)/i;

export function detectHardwareTier(renderer = null) {
  const cores = Number(globalThis.navigator?.hardwareConcurrency) || 4;
  const mem = Number(globalThis.navigator?.deviceMemory) || 4;
  let gpuName = '';
  try {
    const gl = renderer?.getContext?.();
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    }
  } catch { /* ignore headless/restricted GL */ }

  if (gpuName && LOW_END_GPU_RE.test(gpuName)) return 'low';
  if ((gpuName && HIGH_END_GPU_RE.test(gpuName)) || (cores >= 8 && mem >= 8)) return 'high';
  if (cores >= 6 || mem >= 8) return 'mid';
  return 'low';
}

export function initialRenderDist({ renderer = null, fine = true, ultra = false, freeplay = false } = {}) {
  if (!fine) return freeplay ? 4 : 4; // snappy 9x9 chunk grid on mobile/Plain + HorizonSkirt to 250m!
  const tier = detectHardwareTier(renderer);
  if (freeplay) {
    return tier === 'high' ? 9 : tier === 'mid' ? 7 : 6;
  }
  if (ultra) {
    return tier === 'high' ? 12 : tier === 'mid' ? 10 : 9;
  }
  return tier === 'high' ? 10 : tier === 'mid' ? 8 : 7;
}

export class AdaptiveViewDistance {
  constructor({ renderer = null, fine = true, ultra = false, freeplay = false } = {}) {
    this._renderer = renderer;
    this.tier = detectHardwareTier(renderer);
    this.freeplay = !!freeplay;
    this.minDist = fine ? (freeplay ? 5 : 6) : 4;
    this.maxDist = !fine
      ? (freeplay ? 5 : 5)
      : (freeplay ? (this.tier === 'high' ? 12 : 9) : (this.tier === 'high' ? 14 : this.tier === 'mid' ? 11 : 9));
    this.current = initialRenderDist({ renderer, fine, ultra, freeplay });
    this._goodSecs = 0;
    this._badSecs = 0;
    this._emaMs = 16.6;
  }

  configure({ fine = true, ultra = false } = {}) {
    this.minDist = fine ? (this.freeplay ? 5 : 6) : 4;
    this.maxDist = !fine
      ? (this.freeplay ? 5 : 5)
      : (this.freeplay ? (this.tier === 'high' ? 12 : 9) : (this.tier === 'high' ? 14 : this.tier === 'mid' ? 11 : 9));
    this.current = Math.max(this.minDist, Math.min(this.maxDist,
      initialRenderDist({ renderer: this._renderer, fine, ultra, freeplay: this.freeplay })));
    this._goodSecs = 0;
    this._badSecs = 0;
    return this.current;
  }

  // Feed raw frame time (ms) and dt (sec). Returns new renderDist if changed, else null.
  update(frameMs, dt) {
    if (!Number.isFinite(frameMs) || !Number.isFinite(dt) || dt <= 0 || dt > 0.25) return null;
    const clamped = Math.max(4, Math.min(100, frameMs));
    this._emaMs = this._emaMs * 0.92 + clamped * 0.08;

    // Step UP when running smoothly at 60+ FPS (< 15.5ms avg frame time for 3.5s)
    if (this._emaMs < 15.5 && this.current < this.maxDist) {
      this._goodSecs += dt;
      this._badSecs = 0;
      if (this._goodSecs >= 3.5) {
        this._goodSecs = 0;
        this.current++;
        return this.current;
      }
    } else if (this._emaMs > 24.5 && this.current > this.minDist) {
      // Step DOWN gently if frame time climbs above ~41 FPS for 2.5s
      this._badSecs += dt;
      this._goodSecs = 0;
      if (this._badSecs >= 2.5) {
        this._badSecs = 0;
        this.current--;
        return this.current;
      }
    } else {
      this._goodSecs = Math.max(0, this._goodSecs - dt * 0.5);
      this._badSecs = Math.max(0, this._badSecs - dt * 0.5);
    }
    return null;
  }
}
