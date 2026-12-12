// sunshafts.js — [2] Golden-hour sun shafts (screen-space crepuscular god rays).
// One 12-tap radial scatter ShaderPass inserted in Fine's EffectComposer between
// UnrealBloomPass and OutputPass (linear HDR pre-tonemap). Strictly enabled-gated
// (pass.enabled = false outside golden hour, when looking away from the sun, under
// heavy overcast, or whenever the frame-time governor steps resolution down) so
// steady-state cost outside sunset/sunrise is literally zero. Plain has no composer,
// so this never runs there.
import * as THREE from 'three';

export const SHAFT_TAPS = 12;

// Pure strength calculation — headless-testable (verify-graphics).
// Returns [0, 0.34] peaking when the sun is low above the horizon, skies are
// reasonably clear, and the camera faces toward the sun.
export function sunShaftStrength(sunAlt, golden, grey, dotCamSun, offscreenDist = 0) {
  if (!(sunAlt > -0.02 && sunAlt < 0.42)) return 0;
  if (!(golden > 0.02)) return 0;
  const clear = Math.max(0, 1 - Math.max(0, grey || 0) * 1.15);
  if (clear <= 0.01) return 0;
  // Face-sun gate: smooth ramp from 0 at cos=0.15 (~81°) to 1 at cos=0.75 (~41°)
  const facing = Math.max(0, Math.min(1, ((dotCamSun || 0) - 0.15) / 0.60));
  if (facing <= 0.01) return 0;
  // Fade gracefully as projected sun drifts past screen edges (NDC radius > 1.0)
  const onScreen = Math.max(0, Math.min(1, 1 - Math.max(0, (offscreenDist || 0) - 0.9) * 0.9));
  // Horizon dip attenuation so rays fade smoothly right at sunset/sunrise line
  const above = Math.max(0, Math.min(1, (sunAlt + 0.02) / 0.09));
  return Math.min(0.34, golden * clear * facing * onScreen * above * 0.32);
}

export const SunShaftsShader = {
  name: 'MoorSunShaftsShader',
  uniforms: {
    tDiffuse: { value: null },
    uSunNDC: { value: new THREE.Vector2(0.5, 0.5) }, // screen UV [0..1] of projected sun
    uStrength: { value: 0 },                         // 0 = bypass
    uTint: { value: new THREE.Color(1.0, 0.78, 0.46) },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uSunNDC;
    uniform float uStrength;
    uniform vec3 uTint;
    uniform float uTime;
    varying vec2 vUv;
    float sHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) {
        gl_FragColor = base;
        return;
      }
      // March 12 taps from fragment toward projected sun UV, extracting bright sky
      // pixels above terrain luminance so buildings, trees and hills carve real rays.
      vec2 delta = (uSunNDC - vUv) * (0.72 / ${SHAFT_TAPS}.0);
      float jitter = sHash(vUv * 713.1 + fract(uTime) * 37.0);
      vec2 tc = vUv + delta * jitter;
      float decay = 1.0;
      vec3 acc = vec3(0.0);
      for (int i = 0; i < ${SHAFT_TAPS}; i++) {
        vec2 suv = clamp(tc, vec2(0.001), vec2(0.999));
        vec3 s = texture2D(tDiffuse, suv).rgb;
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        // Soft HDR sky/sun mask: bright sky & horizon pass, dark foreground occludes
        float mask = smoothstep(0.58, 1.15, lum);
        acc += s * mask * decay;
        tc += delta;
        decay *= 0.90;
      }
      acc /= ${SHAFT_TAPS}.0;
      // Radial falloff so shafts hug the sun hemisphere cleanly
      float dist = length(vUv - uSunNDC);
      float radial = 1.0 - smoothstep(0.12, 1.15, dist);
      vec3 shafts = acc * uTint * uStrength * (0.35 + 0.65 * radial);
      gl_FragColor = vec4(base.rgb + shafts, base.a);
    }`,
};
