// summerAir.js — [D16] Golden-hour pollen & midge motes + [D17] Summer swallows & skylark.
// Two lightweight GPU-animated THREE.Points pools (mirroring src/birds.js):
//   1. Pollen/midge motes drifting lazily in warm golden-hour sunlight (Fine 160 / Plain 0)
//   2. Swallows darting low over the dale + one high circling skylark on warm dry summer days
// Zero steady-state allocations, deterministic mulberry32 seeds, registered via registerFxMat
// (uTime ticks automatically), cleanly disposed on world unload. Headless-safe.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { registerFxMat, unregisterFxMat } from './fire.js';

export const MOTE_COUNT = 160;
export const SWALLOW_COUNT = 26;

// Pure gates — headless-testable (verify-graphics).
export function pollenGate(season, golden, dayness, rainAmount) {
  if (!season || !(season.warmth > 0.15)) return 0;
  const dry = Math.max(0, 1 - Math.max(0, rainAmount || 0) * 4);
  if (dry <= 0.01) return 0;
  const light = Math.max(0, Math.min(1, (golden || 0) * 0.85 + (dayness || 0) * 0.35));
  return Math.min(1, Math.max(0, (season.warmth - 0.15) / 0.65) * light * dry);
}

export function swallowGate(season, dayness, rainAmount) {
  if (!season || !(season.warmth > 0.25)) return 0;
  const dry = Math.max(0, 1 - Math.max(0, rainAmount || 0) * 4);
  if (dry <= 0.01 || !(dayness > 0.2)) return 0;
  return Math.min(1, Math.max(0, (season.warmth - 0.25) / 0.55) * Math.min(1, dayness * 1.2) * dry);
}

const MOTE_VERT = `
  attribute vec3 aSeed;
  uniform float uTime;
  uniform vec3 uAnchor;
  uniform float uFade;
  varying float vAlpha;
  void main() {
    float t = uTime * 0.35;
    vec3 rel = vec3(
      fract(aSeed.x + sin(t * 0.7 + aSeed.y * 6.2831) * 0.08) * 32.0 - 16.0,
      fract(aSeed.y + t * 0.04 + cos(t * 0.9 + aSeed.z * 6.2831) * 0.05) * 8.0 - 1.5,
      fract(aSeed.z + cos(t * 0.6 + aSeed.x * 6.2831) * 0.08) * 32.0 - 16.0
    );
    vec3 pos = uAnchor + rel;
    float tw = 0.55 + 0.45 * sin(uTime * 2.2 + aSeed.x * 31.4);
    vAlpha = uFade * tw * smoothstep(16.0, 6.0, length(rel.xz));
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uFade <= 0.004 ? 0.0 : clamp(95.0 / max(1.0, -mv.z), 1.5, 4.5);
  }
`;

const MOTE_FRAG = `
  precision mediump float;
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    if (vAlpha <= 0.004) discard;
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.2, d) * vAlpha * 0.52;
    if (a <= 0.004) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

const SWALLOW_VERT = `
  attribute vec3 aSeed;
  uniform float uTime;
  uniform vec3 uAnchor;
  uniform float uFade;
  varying float vAlpha;
  void main() {
    float t = uTime;
    // index-like flag encoded in aSeed.z > 0.95 = the lone high skylark hovering/circling
    float isLark = step(0.95, aSeed.z);
    float ang = t * (0.55 + aSeed.x * 0.45) + aSeed.y * 6.2831;
    float rad = mix(10.0 + aSeed.y * 18.0, 9.0, isLark);
    vec3 swallowPos = vec3(
      cos(ang) * rad + sin(t * 1.4 + aSeed.z * 9.0) * 3.5,
      3.5 + sin(t * 1.9 + aSeed.x * 12.0) * 1.8 + aSeed.z * 4.0,
      sin(ang * 0.85) * rad + cos(t * 1.3 + aSeed.x * 7.0) * 3.5
    );
    vec3 larkPos = vec3(
      cos(t * 0.35) * 8.0,
      24.0 + sin(t * 0.9) * 3.2,
      sin(t * 0.35) * 8.0
    );
    vec3 pos = uAnchor + mix(swallowPos, larkPos, isLark);
    vAlpha = uFade;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uFade <= 0.004 ? 0.0 : clamp(220.0 / max(2.0, -mv.z), 2.0, 6.5);
  }
`;

const SWALLOW_FRAG = `
  precision mediump float;
  varying float vAlpha;
  void main() {
    if (vAlpha <= 0.004) discard;
    // Crisp dark forked-wing silhouette (V-shape) in point space
    vec2 p = gl_PointCoord - 0.5;
    float wing = abs(p.y - abs(p.x) * 0.55 + 0.08);
    float body = smoothstep(0.16, 0.05, wing) * smoothstep(0.50, 0.32, abs(p.x));
    if (body * vAlpha <= 0.01) discard;
    gl_FragColor = vec4(0.11, 0.12, 0.16, body * vAlpha * 0.88);
  }
`;

export class SummerAirLayer {
  constructor(scene, worldSeed = 1900) {
    this.scene = scene;
    this._moteFade = 0;
    this._birdFade = 0;

    // 1. Pollen / midge motes
    const rngM = mulberry32((worldSeed ^ 0x504f4c4c) >>> 0);
    const mPos = new Float32Array(MOTE_COUNT * 3);
    const mSeed = new Float32Array(MOTE_COUNT * 3);
    for (let i = 0; i < MOTE_COUNT; i++) {
      mSeed[i * 3] = rngM();
      mSeed[i * 3 + 1] = rngM();
      mSeed[i * 3 + 2] = rngM();
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    mg.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
    this.moteMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAnchor: { value: new THREE.Vector3() },
        uFade: { value: 0 },
        uColor: { value: new THREE.Color(1.0, 0.88, 0.56) },
      },
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    registerFxMat(this.moteMat);
    this.motes = new THREE.Points(mg, this.moteMat);
    this.motes.frustumCulled = false;
    this.motes.visible = false;
    scene.add(this.motes);

    // 2. Swallows + skylark
    const rngB = mulberry32((worldSeed ^ 0x5357414c) >>> 0);
    const bPos = new Float32Array(SWALLOW_COUNT * 3);
    const bSeed = new Float32Array(SWALLOW_COUNT * 3);
    for (let i = 0; i < SWALLOW_COUNT; i++) {
      bSeed[i * 3] = rngB();
      bSeed[i * 3 + 1] = rngB();
      // Last bird is the lone high circling skylark (aSeed.z > 0.95)
      bSeed[i * 3 + 2] = (i === SWALLOW_COUNT - 1) ? 0.98 : rngB() * 0.90;
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bg.setAttribute('aSeed', new THREE.BufferAttribute(bSeed, 3));
    this.birdMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAnchor: { value: new THREE.Vector3() },
        uFade: { value: 0 },
      },
      vertexShader: SWALLOW_VERT,
      fragmentShader: SWALLOW_FRAG,
      transparent: true,
      depthWrite: false,
    });
    registerFxMat(this.birdMat);
    this.birds = new THREE.Points(bg, this.birdMat);
    this.birds.frustumCulled = false;
    this.birds.visible = false;
    scene.add(this.birds);
  }

  update(dt, playerPos, season, sky, fine = true) {
    if (!playerPos || !sky) return;
    const dayness = sky.sol ? sky.sol.dayness : 0.5;
    const golden = sky.sol ? Math.max(0, Math.min(1, sky.sol.golden || 0)) : 0;
    const targetMote = fine ? pollenGate(season, golden, dayness, sky.rainAmount) : 0;
    const targetBird = swallowGate(season, dayness, sky.rainAmount);
    const k = Math.min(1, dt * 0.6);
    this._moteFade += (targetMote - this._moteFade) * k;
    this._birdFade += (targetBird - this._birdFade) * k;

    this.motes.visible = this._moteFade > 0.01;
    if (this.motes.visible) {
      // v2.1: warm golden-amber twilight fireflies at dusk/gloamin'
      const dusk = Math.max(0, Math.min(1, (golden - 0.32) * 1.9))
        * Math.max(0, Math.min(1, (0.78 - dayness) * 2.4));
      this.moteMat.uniforms.uColor.value.setRGB(
        1.0,
        0.88 - dusk * 0.03,
        0.56 - dusk * 0.34,
      );
      this.moteMat.uniforms.uAnchor.value.set(playerPos.x, playerPos.y + 1.5, playerPos.z);
      this.moteMat.uniforms.uFade.value = Math.min(1.25, this._moteFade * (1 + dusk * 0.65));
    }

    this.birds.visible = this._birdFade > 0.01;
    if (this.birds.visible) {
      this.birdMat.uniforms.uAnchor.value.set(playerPos.x, playerPos.y, playerPos.z);
      this.birdMat.uniforms.uFade.value = this._birdFade;
    }
  }

  dispose() {
    unregisterFxMat(this.moteMat);
    unregisterFxMat(this.birdMat);
    this.scene.remove(this.motes);
    this.scene.remove(this.birds);
    this.motes.geometry.dispose();
    this.moteMat.dispose();
    this.birds.geometry.dispose();
    this.birdMat.dispose();
  }
}
