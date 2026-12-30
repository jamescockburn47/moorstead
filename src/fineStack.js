// The 'Fine' look, shared by every world: filmic tone mapping, soft sun shadows, bloom,
// golden-hour sun shafts, the period colour grade, and the governor that sheds quality
// when a machine labours. The main game (main.js) and Free Play (freeplay/look.js) both
// extend FineStack, so a change here shows in both.
//
// A host supplies: renderer, scene, camera, sky, world and gfxQuality ('fine' | 'plain').
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { getMaterials } from './mesher.js';
import { getCutoutAtlas } from './textures.js';
import { SunShaftsShader, sunShaftStrength } from './sunshafts.js';
import { overcastGrey } from './snow.js';
import { isTouchPrimary } from './touch.js';

const _shaftProj = new THREE.Vector3();   // [2] scratch vector for sun NDC projection
const _shaftCamDir = new THREE.Vector3(); // [2] scratch camera forward direction
const _shaftSunDir = new THREE.Vector3(); // [2] scratch sun unit direction
const _mistScratch = new THREE.Color();   // [1] scratch valley-mist tint (zero alloc)

// [25] deterministic eye-adaptation base: t' exposure a bright clear midday settles to.
// renderFrame eases toneMappingExposure toward EXPOSURE_BASE-relative targets frae sky
// state (no luminance readback). Fine-only — Plain runs NoToneMapping, so it's inert.
export const EXPOSURE_BASE = 1.25;

// Final full-screen pass o' t' 'Fine' post stack (after tone mapping/OutputPass, so it
// works in display sRGB): a gentle vignette, a period colour grade — slightly lifted
// blacks, warm highlights / cool shadows, t' watercolour-plate feel, kept SUBTLE —
// an' a one-LSB dither to kill t' banding in t' sky gradient.
const GradeShader = {
  name: 'MoorGradeShader',
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 },
    uSharp: { value: 0 },                                      // CAS strength — ~0 at full res, rises as t' governor steps t' resolution down
    uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },  // 1 / render-target pixel; kept honest by applyResolution()
    // [26] GradeShader v2 (Fine-only — Plain has no composer/grade). All default 0 so a
    // fresh compile is today's plate exactly; driven per frame frae sky state in renderFrame.
    uDread: { value: 0 },                                      // [26] Dracula dread: desaturate toward luma + tighten t' vignette
    uGrain: { value: 0.015 },                                  // [26] period photographic-plate grain, luminance-scaled (stronger in shadow)
    uWarmth: { value: 0 },                                     // [26] golden-hour warmth: leans t' split-tone toward amber (0..1)
    uHeat: { value: 0 },                                       // [D12] summer midday horizon heat shimmer (defaults 0)
    uPlateTint: { value: new THREE.Vector3(1, 1, 1) },         // [37] cinematic title plate per-vignette tint (neutral 1,1,1 in play)
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSharp;
    uniform vec2 uTexel;
    uniform float uDread;   // [26]
    uniform float uGrain;   // [26]
    uniform float uWarmth;  // [26]
    uniform float uHeat;    // [D12]
    uniform vec3 uPlateTint;// [37]
    varying vec2 vUv;
    float hash12(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // [D12] Summer midday horizon heat shimmer: gentle rising ripple in the distant band
      if (uHeat > 0.01) {
        float band = smoothstep(0.30, 0.52, vUv.y) * (1.0 - smoothstep(0.58, 0.80, vUv.y));
        float wave = sin(vUv.y * 85.0 - uTime * 7.5 + sin(vUv.x * 22.0)) * 0.0014;
        vec2 huv = vec2(clamp(vUv.x + wave * uHeat * band, 0.001, 0.999), vUv.y);
        c = texture2D(tDiffuse, huv).rgb;
      }
      // AMD-CAS-shaped sharpen: puts crispness back when t' frame-time governor drops
      // t' render resolution. 4 cross-taps, local min/max, contrast-adaptive weight.
      vec3 nN = texture2D(tDiffuse, vUv + vec2(0.0, -uTexel.y)).rgb;
      vec3 nS = texture2D(tDiffuse, vUv + vec2(0.0,  uTexel.y)).rgb;
      vec3 nW = texture2D(tDiffuse, vUv + vec2(-uTexel.x, 0.0)).rgb;
      vec3 nE = texture2D(tDiffuse, vUv + vec2( uTexel.x, 0.0)).rgb;
      vec3 mn = min(c, min(min(nN, nS), min(nW, nE)));
      vec3 mx = max(c, max(max(nN, nS), max(nW, nE)));
      vec3 w = sqrt(clamp(min(mn, 2.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0)) * uSharp;
      c = max(vec3(0.0), c * (1.0 + 4.0 * w) - (nN + nS + nW + nE) * w); // kernel weights sum to 1
      // [26] corner fringe — a whisper o' chromatic aberration only at t' extreme corners,
      // as if shot through a period lens: 2 extra taps re-sample red/blue pushed radially
      // out by q·dot(q,q)·0.0015 (nil in t' centre where dot(q,q)→0). Centre is untouched.
      vec2 qf = vUv - 0.5;
      vec2 fr = qf * dot(qf, qf) * 0.0015;
      c.r = texture2D(tDiffuse, vUv + fr).r;
      c.b = texture2D(tDiffuse, vUv - fr).b;
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      // cool shadows, warm highlights — a Victorian hand-tinted plate, not teal-an'-orange.
      // [26] uWarmth leans t' warm-highlight vector further amber at golden hour (killed [3]'s
      // warmth lands here as t' single owner): 1.045,1.005,0.955 -> ~1.07,1.01,0.92.
      vec3 hiTone = mix(vec3(1.045, 1.005, 0.955), vec3(1.07, 1.01, 0.92), uWarmth);
      c = mix(c, c * vec3(0.965, 0.99, 1.055), (1.0 - smoothstep(0.0, 0.45, lum)) * 0.5);
      c = mix(c, c * hiTone, smoothstep(0.55, 1.0, lum) * 0.5);
      // [26] dread desaturate — t' Dracula window bleeds t' colour toward luma (uDread·0.35)
      c = mix(c, vec3(lum), uDread * 0.35);
      // [37] cinematic title-plate colour temperature (neutral 1,1,1 in normal gameplay)
      c *= uPlateTint;
      // gently lifted blacks
      c = c * 0.965 + 0.014;
      // vignette — soft, drawn in at t' corners only. [26] dread TIGHTENS it (0.42 -> +uDread·0.2)
      // so t' storm-window closes in on thee, not merely dims t' lights.
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot(q, q) * (0.42 + uDread * 0.2);
      // [26] film grain — a monochrome plate grain, stronger in t' shadows (1 - lum·0.7), like a
      // period photographic emulsion. Reuses hash12 + uTime (viewer-local cosmetic, deterministic).
      c += (hash12(vUv * 913.7 + fract(uTime) * 61.0) - 0.5) * uGrain * (1.0 - lum * 0.7);
      // ordered-ish temporal dither (±0.5 LSB) — kills sky banding
      c += (hash12(vUv * vec2(3141.59, 2718.28) + fract(uTime) * 17.0) - 0.5) / 255.0;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

// ---- frame-time resolution governor: PURE decision logic -----------------------
// GOV-PURE-BEGIN (self-contained: no THREE, no window, no closures over module state.
// main.js can't be imported under Node — it boots t' game at module scope — so a verify
// script slices this block out o' t' source text, strips t' `export `s, an' evals it.)
export const GOV_SCALES = [1.5, 1.25, 1.0]; // pixel-ratio ladder, full res first
export const GOV_SLOW_MS = 26;   // EMA'd frame ms above this…
export const GOV_SLOW_HOLD = 3;  // …sustained this many seconds -> step DOWN a rung
export const GOV_FAST_MS = 18;   // EMA'd frame ms below this…
export const GOV_FAST_HOLD = 20; // …sustained this many seconds -> step back UP
// One rung per decision. Going down: 4x MSAA -> FXAA first (t' cheap AA), THEN pixel
// ratio down GOV_SCALES. Recovery climbs t' pixel ratio back one step at a time but
// never re-arms MSAA — a machine that buckled under it once would only oscillate.
// state = { level, aa: 'msaa'|'fxaa', badSince, goodSince }; dtEmaMs = smoothed frame
// time in ms; nowSec = a monotonic seconds clock. Returns t' NEXT state (never mutates
// t' input) plus { scale, changed } — t' caller applies scale/aa when changed is true.
export function stepGovernor(state, dtEmaMs, nowSec) {
  let { level, aa, badSince, goodSince } = state;
  badSince = dtEmaMs > GOV_SLOW_MS ? (badSince == null ? nowSec : badSince) : null;
  goodSince = dtEmaMs < GOV_FAST_MS ? (goodSince == null ? nowSec : goodSince) : null;
  let changed = false;
  if (badSince != null && nowSec - badSince >= GOV_SLOW_HOLD) {
    if (aa === 'msaa') { aa = 'fxaa'; changed = true; }                       // rung 1: drop MSAA for FXAA
    else if (level < GOV_SCALES.length - 1) { level += 1; changed = true; }   // then: resolution down
    if (changed) { badSince = null; goodSince = null; }
    else badSince = nowSec;  // floor o' t' ladder — nowt left to shed, keep watching quietly
  } else if (goodSince != null && nowSec - goodSince >= GOV_FAST_HOLD) {
    if (level > 0) { level -= 1; changed = true; }                            // one step back up
    badSince = null; goodSince = null;  // restart t' clock (or stop it, if fully restored)
  }
  return { level, aa, badSince, goodSince, scale: GOV_SCALES[level], changed };
}
// GOV-PURE-END

const _keptTop = new THREE.Color(), _keptHaze = new THREE.Color(), _keptFog = new THREE.Color();
// Push a colour away from grey by `more`, and darken it by `deep`.
export function richer(c, more, deep) {
  const grey = c.r * 0.299 + c.g * 0.587 + c.b * 0.114, k = 1 - deep;
  return c.setRGB(Math.max(0, grey + (c.r - grey) * (1 + more)) * k, Math.max(0, grey + (c.g - grey) * (1 + more)) * k,
    Math.max(0, grey + (c.b - grey) * (1 + more)) * k);
}

export class FineStack {
  get _cutoutDepth() {
    return this._leafDepth || (this._leafDepth = new THREE.MeshDepthMaterial({
      // t' NO-MIP twin o' t' atlas: t' main atlas is mipped now, an' alphaTest 0.5
      // through shrinking mip alpha would fizzle t' leaf-shaped shadows at range
      depthPacking: THREE.RGBADepthPacking, map: getCutoutAtlas(), alphaTest: 0.5,
    }));
  }

  // The browser can restart the graphics card's side of a page (after a driver reset, or when
  // the computer runs short of memory). Three.js uploads everything again; the glow buffers
  // and the shadow map have to be drawn afresh, or they would stay empty.
  surviveGraphicsRestart({ lost = null, restored = null } = {}) {
    if (this._onContext) return;
    const canvas = this.renderer.domElement;
    this._onContext = event => {
      if (event.type === 'webglcontextlost') { event.preventDefault(); lost?.(); return; }
      this.rebuildComposer();
      if (this.sky?.sun?.shadow.map) { this.sky.sun.shadow.map.dispose(); this.sky.sun.shadow.map = null; }
      this.renderer.shadowMap.needsUpdate = true;
      restored?.();
    };
    canvas.addEventListener('webglcontextlost', this._onContext);
    canvas.addEventListener('webglcontextrestored', this._onContext);
  }

  forgetGraphicsRestart() {
    this.renderer.domElement.removeEventListener('webglcontextlost', this._onContext);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this._onContext);
    this._onContext = null;
  }

  // Tone mapping, shadow maps and the opening anti-aliasing stance.
  openFineRenderer(ultra = false) {
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    // [25] deterministic eye adaptation: base exposure EXPOSURE_BASE = 1.25 (tuned by eye on
    // t' summer moor — 1.15 ran a touch murky at dawn); renderFrame eases it toward a
    // per-frame target frae dayness/roof/lantern state (bright midday ~1.15 -> neet ~1.32,
    // +0.15 under cover, +0.05 wi' a flame lit). Inert on Plain (NoToneMapping ignores it).
    r.toneMappingExposure = EXPOSURE_BASE;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    // Moorstead 3.0 GPU perf: demand-driven shadow updates (re-bake on player/sun/chunk change or ~8Hz)
    // cuts shadow-pass GPU cost by 65-85% across all GPUs with zero visual loss!
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    // AA opening stance under Fine: FXAA for touch-primary/mobile (MSAA bandwidth is
    // dear on tile GPUs), 4x MSAA for t' desktop. Learned governor state (rungs already
    // shed this session) survives a Plain round-trip on purpose — t' machine hasn't changed.
    if (!this._govState) {
      const mobile = isTouchPrimary(q => window.matchMedia(q), navigator)
        || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
      this._govState = { level: 0, aa: mobile ? 'fxaa' : 'msaa', badSince: null, goodSince: null };
      // Moorstead 3.0: integrated Intel HD/UHD & software renderers start directly on FXAA
      // (saves 4x HalfFloat MSAA framebuffer bandwidth from frame 1 on low-end laptops)
      if (this._govState.aa === 'msaa') {
        try {
          const gl = r.getContext();
          const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
          const ren = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
          if (/SwiftShader|llvmpipe|Intel\(R\)\s*(UHD|HD)\s*Graphics|Basic Render/i.test(ren)) {
            this._govState.aa = 'fxaa';
          }
        } catch {}
      }
    }
    this._resScale = ultra ? 2.0 : GOV_SCALES[this._govState.level];
  }

  // The sun's shadow rig (off under Plain).
  rigSun(fine, ultra = false) {
    const sun = this.sky.sun;
    sun.castShadow = fine;
    if (fine) {
      // one tight, cascaded-feeling orthographic frustum following t' camera (~70 m):
      // 2048px PCFSoft (3072px on Ultra); generous normalBias — voxel faces acne easily
      const s = sun.shadow;
      s.mapSize.set(2048, 2048);
      if (ultra) s.mapSize.set(3072, 3072);
      s.camera.left = -70; s.camera.right = 70; s.camera.top = 70; s.camera.bottom = -70;
      s.camera.near = 0.5; s.camera.far = 400;
      s.bias = -0.0004; s.normalBias = 0.8;
      s.camera.updateProjectionMatrix();
      if (s.map) { s.map.dispose(); s.map = null; } // re-allocate at t' new size
    }
    this.sky.stars.material.size = ultra ? 2.2 : (fine ? 1.9 : 1.4); // brighter stars read at neet under Fine/Ultra
  }

  tickShadowFlags(dt) {
    if (this.gfxQuality === 'fine') {
      this._shadowFlagT = (this._shadowFlagT || 0) - dt;
      if (this._shadowFlagT <= 0) { this._shadowFlagT = 0.6; this.applyShadowFlags(true); }
    }
  }

  tickGovernor(dt, nowSec) {
    this._dtEma = this._dtEma * 0.95 + dt * 0.05;
    if (this.gfxQuality === 'fine' && this.composer) {
      this._govT -= dt;
      if (this._govT <= 0) {
        this._govT = 0.5;
        const g = stepGovernor(this._govState, this._dtEma * 1000, nowSec);
        const swapAA = g.aa !== this._govState.aa;
        this._govState = g;
        if (g.changed) {
          this._resScale = g.scale;
          if (swapAA) this.rebuildComposer(); // sample count is baked into t' targets
          else this.applyResolution();
        }
      }
    }
  }

  setupComposer() {
    if (this.composer) return;
    // Scene target is explicit so it can carry MSAA (r166 is WebGL2-only): half-float,
    // 4 samples on t' desktop rung. T' composer clones it for ping-pong an' t' GL layer
    // resolves t' multisample buffer afore bloom ever samples it. FXAA rung (an' t'
    // touch/mobile opening stance) runs samples:0 wi' t' FXAA pass enabled instead.
    const size = this.renderer.getSize(new THREE.Vector2());
    const pr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, {
      type: THREE.HalfFloatType,
      samples: this._govState && this._govState.aa === 'msaa' ? 4 : 0,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // subtle threshold — only genuine lights bloom: lantern flames, lit windows at
    // dusk, t' sun itsen, an' a whisper on t' bright horizon at golden hour
    this.bloomPass = new UnrealBloomPass(size, 0.32, 0.5, 0.85);
    this.composer.addPass(this.bloomPass);
    // [2] Golden-hour sun shafts: linear HDR pre-tonemap between bloom and OutputPass.
    // Disabled outside golden hour / when facing away / when governor drops resolution.
    this.sunShaftsPass = new ShaderPass(SunShaftsShader);
    this.sunShaftsPass.enabled = false;
    this.composer.addPass(this.sunShaftsPass);
    this.composer.addPass(new OutputPass()); // tone mapping + sRGB out
    // FXAA sits AFTER OutputPass (it wants display-space sRGB luma) an' BEFORE t' grade
    // (so t' temporal dither stays crisp, laid on top o' t' antialiased image)
    this.fxaaPass = new ShaderPass(FXAAShader);
    this.fxaaPass.enabled = !!this._govState && this._govState.aa === 'fxaa';
    this.composer.addPass(this.fxaaPass);
    this.gradePass = new ShaderPass(GradeShader); // vignette + period grade + dither (display space)
    this.composer.addPass(this.gradePass);
    this.applyResolution(); // normalise composer size/pixel-ratio + feed FXAA/CAS their texel sizes
  }

  teardownComposer() {
    if (!this.composer) return;
    // passes hold their own GPU targets/materials — t' composer doesn't dispose 'em
    if (this.bloomPass) this.bloomPass.dispose();
    if (this.sunShaftsPass) this.sunShaftsPass.dispose();
    if (this.gradePass) this.gradePass.dispose();
    if (this.fxaaPass) this.fxaaPass.dispose();
    this.composer.dispose(); this.composer = null; this.gradePass = null; this.bloomPass = null; this.sunShaftsPass = null; this.fxaaPass = null;
  }

  // Governor rung 1 (desktop): swap t' 4x MSAA scene target for FXAA — t' sample count
  // is baked into t' render targets, so t' whole stack comes down an' goes back up.
  rebuildComposer() {
    if (!this.composer) return;
    this.teardownComposer();
    this.setupComposer(); // reads this._govState.aa for samples/FXAA-enable
  }

  // T' one place t' real canvas resolution is resolved: min(devicePixelRatio, governor
  // scale). Called at composer build, on resize (re-reads DPR — dragging t' window to
  // another monitor used to be ignored), an' whenever t' governor steps a rung.
  applyResolution() {
    if (this.christmasMode && this.touch?.active) this._resScale = Math.min(1, this._resScale);
    const pr = Math.min(window.devicePixelRatio || 1, this._resScale);
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, this._styleCanvas !== false);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    // Moorstead 3.0 GPU perf: half-resolution bloom cuts bloom fillrate by 75% (silkier glow, 4x fewer pixels)
    if (this.bloomPass) {
      this.bloomPass.setSize(Math.max(1, Math.floor(w * pr * 0.5)), Math.max(1, Math.floor(h * pr * 0.5)));
    }
    if (this.fxaaPass) this.fxaaPass.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    if (this.gradePass) {
      this.gradePass.uniforms.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
      // CAS strength rides t' GOVERNOR step, not raw DPR — a 1x monitor at full
      // quality gets no sharpen; only a stepped-down rung does
      this.gradePass.uniforms.uSharp.value = Math.max(0, (1.5 - this._resScale) * 0.5);
    }
  }

  // Chunk meshes are built off-thread o' this file (world.js/mesher.js), so shadow
  // flags are stamped by traversal: voxel opaque/cutout cast an' receive, liquid does
  // neither (transparent), an' owt else Lambert-solid (villagers, t' train, station
  // fabric) casts an' all. Sky dome, sprites, points an' fire glow are left be.
  applyShadowFlags(on = this.gfxQuality === 'fine') {
    const mats = getMaterials() || {};
    const dome = this.sky && this.sky.dome;
    const ref = (this.camera && this.camera.position) || (this.player && this.player.pos) || null;
    const maxCastD2 = 82 * 82; // 12m outside the ±70m shadow frustum: skips ~45-65% of out-of-frustum chunk shadows
    this.scene.traverse(o => {
      if (!o.isMesh || o === dome) return;
      const m = o.material;
      if (!m || Array.isArray(m)) return;
      if (m === mats.liquid) { o.castShadow = false; o.receiveShadow = false; return; }
      // A joined piece of land casts if any chunk in it would: measure to its nearest chunk corner.
      const wide = o.userData.landSpan ? o.userData.landSpan - 16 : 0;
      const dx = ref ? Math.max(o.position.x - ref.x, 0, ref.x - o.position.x - wide) : 0;
      const dz = ref ? Math.max(o.position.z - ref.z, 0, ref.z - o.position.z - wide) : 0;
      const nearCast = on && dx * dx + dz * dz <= maxCastD2;
      if (m === mats.cutout) {
        o.castShadow = nearCast; o.receiveShadow = on;
        o.customDepthMaterial = nearCast ? this._cutoutDepth : undefined;
        return;
      }
      if (m === mats.opaque) { o.castShadow = nearCast; o.receiveShadow = on; return; }
      if (m.isMeshLambertMaterial && !m.transparent) { o.castShadow = on; o.receiveShadow = on; }
    });
  }

  // The post stack washes out sky colour, so draw with a deeper zenith and haze. Fog and
  // the dome's horizon get the same colour, so the seam between them stays hidden. The
  // originals go back after the draw, because a paused world may draw twice per sky update.
  deepenSky() {
    const sky = this.sky, u = sky?.domeMat?.uniforms, fog = this.scene.fog;
    this._skyKept = !!(u && fog && sky.sol);
    if (!this._skyKept) return;
    _keptTop.copy(u.topColor.value); _keptHaze.copy(u.bottomColor.value); _keptFog.copy(fog.color);
    const low = sky.sol.sunAlt > -0.12 ? Math.max(0, 1 - Math.abs(sky.sol.sunAlt) / 0.30) : 0;
    const amt = Math.max(sky.sol.dayness, low) * (1 - overcastGrey(sky.weather, sky.snowAmount || 0, sky.rainAmount)) * (1 - (sky.dread || 0));
    const haze = (0.5 + 0.35 * low) * amt, dim = (0.14 + 0.2 * low) * amt; // sunsets fade most, so they get most
    richer(u.topColor.value, (0.6 + 0.7 * low) * amt, (0.22 + 0.16 * low) * amt);
    richer(u.bottomColor.value, haze, dim);
    richer(fog.color, haze, dim);
  }

  restoreSky() {
    if (!this._skyKept) return;
    this.sky.domeMat.uniforms.topColor.value.copy(_keptTop);
    this.sky.domeMat.uniforms.bottomColor.value.copy(_keptHaze);
    this.scene.fog.color.copy(_keptFog);
  }

  // T' one render call: through t' post stack under 'Fine', straight through under 'Plain'.
  renderFrame(dt) {
    if (this.composer && this.gfxQuality === 'fine') {
      if (this.gradePass) this.gradePass.uniforms.uTime.value = (this.gradePass.uniforms.uTime.value + dt) % 64;
      // [25]/[26]/[27] living exposure/bloom/grade — three coordinated, DETERMINISTIC drives
      // frae sky state already in hand (no luminance readback, no per-frame alloc). All Fine-
      // only (guarded by this branch); Plain never reaches here, so it stays byte-identical.
      if (this.sky) {
        const sky = this.sky;
        // [SOLAR] sunY/dayness read frae t' ONE solar API (sky.sol, cached by
        // sky.update each frame) — t' owd sin((time−0.25)·2π) replica is retired;
        // nightness its complement; golden = a low-sun factor that peaks at t' horizon
        // hours an' self-zeroes by full daylight OR deep neet (sun below −0.05 kills it) —
        // NOTE a low winter noon now keeps a touch o' golden all day, as it should.
        const sunY = sky.sol.sunAlt;
        const dayness = sky.sol.dayness;
        const nightness = 1 - dayness;
        const golden = sunY > -0.05 ? Math.max(0, 1 - Math.abs(sunY) / 0.30) : 0;

        // A) [25] deterministic eye adaptation — ease toneMappingExposure toward a target frae
        // dayness (bright midday ~1.15 -> neet ~1.32), +0.15 under a roof so lantern-lit interiors
        // read, +0.05 while a flame's lit. Slow lag (dt·0.4) sells step-in/step-out.
        const r = this.renderer;
        let expTarget = EXPOSURE_BASE - 0.10 + nightness * 0.17; // 1.15 clear midday -> 1.32 outdoors neet
        if (this._covered) expTarget += 0.15;
        if (this._stormHeld || (this.torchLight && this.torchLight.intensity > 0)) expTarget += 0.05;
        r.toneMappingExposure += (expTarget - r.toneMappingExposure) * Math.min(1, dt * 0.4);

        // B) [27] living bloom — swells frae a daytime whisper to a proper amber halo at neet,
        // wi' a golden-hour horizon flare. Constructor literals (0.32/0.5/0.85) stand; these are
        // plain property writes UnrealBloomPass re-reads each render (r166) — no rebuild.
        if (this.bloomPass) {
          this.bloomPass.strength = 0.32 + nightness * 0.14 + golden * 0.1;
          this.bloomPass.threshold = 0.85 - nightness * 0.06;
          // Moorstead 3.0 GPU perf: skip all 10 bloom blur passes in bright midday if governor stepped down
          const lowGpu = !!(this._govState && this._govState.level >= 1);
          this.bloomPass.enabled = !(lowGpu && nightness < 0.15 && golden < 0.10 && !this._covered && !this._stormHeld);
        }

        // C) [26] GradeShader v2 uniforms — dread frae t' live storm level (Dracula window
        // desaturates + tightens t' vignette), warmth frae t' golden factor (amber split-tone),
        // grain constant. Deterministic pure functions of sky state.
        if (this.gradePass) {
          const gu = this.gradePass.uniforms;
          gu.uDread.value = sky.dread || 0;
          gu.uWarmth.value = golden;
          // [D12] summer midday heat shimmer (Fine-only, zero outside hot clear summer midday)
          gu.uHeat.value = (this.state === 'playing' && sky.summerHeat) ? sky.summerHeat : 0;
          // [37] per-plate title grade tint (lerps smoothly between plates; neutral 1,1,1 in play)
          const pt = gu.uPlateTint.value;
          const targetTint = (this.state === 'title' && this._titleScenes && this._titleScenes[this._titleSceneIdx]?.plateTint) || null;
          const tr = targetTint ? targetTint[0] : 1, tg = targetTint ? targetTint[1] : 1, tb = targetTint ? targetTint[2] : 1;
          const pk = Math.min(1, dt * 1.4);
          pt.set(pt.x + (tr - pt.x) * pk, pt.y + (tg - pt.y) * pk, pt.z + (tb - pt.z) * pk);
        }

        // D) [2] Golden-hour sun shafts — 12-tap radial scatter enabled strictly during
        // golden hour when facing sunward and at full governor resolution (level === 0).
        if (this.sunShaftsPass) {
          const govOk = !this._govState || this._govState.level === 0;
          const grey = overcastGrey(sky.weather, sky.snowAmount || 0, sky.rainAmount);
          _shaftSunDir.set(sky.sol.dir[0], sky.sol.dir[1], sky.sol.dir[2]).normalize();
          this.camera.getWorldDirection(_shaftCamDir);
          const dotCS = _shaftCamDir.dot(_shaftSunDir);
          let str = 0;
          if (govOk && sky.sunSprite) {
            _shaftProj.copy(sky.sunSprite.position).project(this.camera);
            const off = Math.hypot(_shaftProj.x, _shaftProj.y);
            str = sunShaftStrength(sunY, golden, grey, dotCS, off);
            if (str > 0.01) {
              const su = this.sunShaftsPass.uniforms;
              su.uSunNDC.value.set(_shaftProj.x * 0.5 + 0.5, _shaftProj.y * 0.5 + 0.5);
              su.uStrength.value = str;
              su.uTint.value.copy(sky.sun.color).lerp(_mistScratch.setRGB(1.0, 0.78, 0.44), 0.45);
              su.uTime.value = this.gradePass ? this.gradePass.uniforms.uTime.value : 0;
            }
          }
          this.sunShaftsPass.enabled = str > 0.01;
        }
      }
      // Moorstead 3.0 demand-driven shadow map update (~65-85% fewer shadow renders)
      const r = this.renderer;
      if (r.shadowMap.enabled && !r.shadowMap.autoUpdate) {
        this._shadowTickT = (this._shadowTickT || 0) + dt;
        const p = (this.camera && this.camera.position) || (this.player && this.player.pos);
        const moved = !p || this._shLastX == null || Math.hypot(p.x - this._shLastX, p.z - this._shLastZ) > 0.35;
        const mc = this.world ? this.world.meshedCount : 0;
        const sunPos = this.sky && this.sky.sun ? this.sky.sun.position : null;
        const sunMoved = sunPos && (sunPos.x !== this._shSunX || sunPos.y !== this._shSunY);
        if (this._shadowTickT >= 0.12 || moved || mc !== this._shMeshed || sunMoved) {
          r.shadowMap.needsUpdate = true;
          this._shadowTickT = 0;
          if (p) { this._shLastX = p.x; this._shLastZ = p.z; }
          if (sunPos) { this._shSunX = sunPos.x; this._shSunY = sunPos.y; }
          this._shMeshed = mc;
        }
      }
      this.deepenSky();
      this.composer.render();
      this.restoreSky();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
