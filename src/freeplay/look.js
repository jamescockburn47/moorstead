// How Free Play looks. The rich look (sun shadows, glow, sunbeams, colour grade) is the main
// game's own, from fineStack.js. A computer that cannot keep up falls back to the light look
// by itself, and that is remembered until the Plain graphics setting is changed.
import * as THREE from 'three';
import { FineStack, GOV_SCALES, GOV_SLOW_MS } from '../fineStack.js';
import { decideTier, SETTLE_S } from '../gfxprobe.js';

export const LOOK_KEY = 'moorstead-freeplay-look';
const GIVE_UP = 6; // seconds still slow, after every smaller saving, before shadows and glow go

const rendererName = renderer => {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
  } catch { return null; }
};
const remembered = () => { try { return localStorage.getItem(LOOK_KEY); } catch { return null; } };
const remember = value => {
  try { if (value) localStorage.setItem(LOOK_KEY, value); else localStorage.removeItem(LOOK_KEY); } catch { /* this visit only */ }
};

// Tablets may try the rich look: the small-screen default is already Plain, and the fallback guards the rest.
export function richLook({ plain, stored, rendererStr, deviceMemory, cores }) {
  if (plain) return false;
  return decideTier({ stored: stored === 'lite' ? 'auto-plain' : null, rendererStr, deviceMemory, cores }).tier === 'fine';
}

export class FreeplayLook extends FineStack {
  // Call once the renderer, scene, camera, world and sky exist.
  startLook() {
    this._styleCanvas = false; this._dtEma = 1 / 60; this._govT = 0; this._tooSlow = 0; this._settled = 0;
    this.applyLook();
    // If the browser restarts its graphics, stop, then carry on by ourselves where we were.
    let wasPaused = false, waiting = 0;
    this.surviveGraphicsRestart({
      lost: () => {
        wasPaused = this.paused; this.pause(true); this.ui.message('Graphics are restarting…');
        waiting = setTimeout(() => this.ui.report('Graphics have not come back. Reload to return to the saved world.'), 12000);
      },
      restored: () => {
        clearTimeout(waiting); this.ui.error.hidden = true; this._settled = 0;
        if (!wasPaused) this.pause(false);
        this.ui.message('Graphics are back.');
      },
    });
  }

  applyLook() {
    const rich = richLook({ plain: this.settings.plain, stored: remembered(), rendererStr: rendererName(this.renderer),
      deviceMemory: navigator.deviceMemory, cores: navigator.hardwareConcurrency });
    this.gfxQuality = rich ? 'fine' : 'plain'; this._tooSlow = 0;
    if (rich) { this.openFineRenderer(); this.setupComposer(); }
    else {
      this.teardownComposer(); this.renderer.shadowMap.enabled = false;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
      this._resScale = this.settings.plain ? 1 : 1.5;
    }
    this.applyResolution();
    this.rigSun(rich);
    this.applyShadowFlags(rich);
    // Shadows are compiled into each material.
    this.scene.traverse(o => { for (const m of [o.material].flat()) if (m) m.needsUpdate = true; });
  }

  plainChanged() { remember(null); this.applyLook(); }

  drawLook(dt, rawMs) {
    // A hidden tab, a loading hitch or the busy first seconds are not a slow computer.
    if (this.ready && !this.applying && rawMs < 250 && (this._settled += dt) > SETTLE_S) {
      this.tickGovernor(rawMs / 1000, this.elapsed);
      const g = this._govState, floored = this.gfxQuality === 'fine' && g.aa === 'fxaa' && g.level >= GOV_SCALES.length - 1;
      this._tooSlow = floored && this._dtEma * 1000 > GOV_SLOW_MS ? this._tooSlow + dt : 0;
      if (this._tooSlow > GIVE_UP) { remember('lite'); this.applyLook(); this.ui.message('Shadows and glow turned off to keep the game smooth.'); }
    }
    this.tickShadowFlags(dt);
    this.renderFrame(dt);
  }

  lookStats() {
    return { quality: this.gfxQuality, aa: this._govState?.aa || null, level: this._govState?.level ?? null, shadows: this.renderer.shadowMap.enabled };
  }

  stopLook() { this.forgetGraphicsRestart(); this.teardownComposer(); this.sky.sun.shadow.map?.dispose(); this._leafDepth?.dispose(); }
}
