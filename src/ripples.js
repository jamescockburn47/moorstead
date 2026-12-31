// ripples.js — [D5] Wakes, fords and splashes: moving bodies disturb the water.
// Fixed pool of 24 instanced flat ring quads on ONE shared ShaderMaterial registered
// with registerFxMat (fire.js uTime tick). All ring expansion & fade lives in the
// GPU shader — steady-state CPU cost is zero allocations, only matrix+birth writes
// on spawn(). renderOrder 3 sits cleanly above liquid's 2. Headless-safe.
import { softContext } from './softCanvas.js';
import * as THREE from 'three';
import { registerFxMat, unregisterFxMat } from './fire.js';

export const RIPPLE_POOL = 24;
const LIFE_SEC = 1.35;

let _ringTex = null;
function ringTexture() {
  if (_ringTex) return _ringTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = softContext(c);
  if (!ctx) return null;
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createRadialGradient(32, 32, 16, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(225,240,252,0)');
  g.addColorStop(0.58, 'rgba(225,240,252,0)');
  g.addColorStop(0.74, 'rgba(235,246,255,0.85)');
  g.addColorStop(0.86, 'rgba(215,235,248,0.45)');
  g.addColorStop(1.0, 'rgba(215,235,248,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _ringTex = new THREE.CanvasTexture(c);
  _ringTex.needsUpdate = true;
  return _ringTex;
}

const VERT = `
  attribute float aBirth;
  attribute float aMaxScale;
  uniform float uTime;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    vUv = uv;
    float age = uTime - aBirth;
    float t = clamp(age / ${LIFE_SEC.toFixed(2)}, 0.0, 1.0);
    float alive = step(0.0, age) * step(age, ${LIFE_SEC.toFixed(2)});
    float sc = mix(0.28, aMaxScale, sqrt(t)) * alive;
    vFade = (1.0 - t) * (1.0 - t) * alive;
    vec3 p = position * sc;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  }
`;

const FRAG = `
  precision mediump float;
  uniform sampler2D uMap;
  uniform float uHasMap;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    if (vFade <= 0.004) discard;
    float a;
    if (uHasMap > 0.5) {
      a = texture2D(uMap, vUv).a;
    } else {
      float r = length(vUv - 0.5) * 2.0;
      a = smoothstep(0.62, 0.78, r) * (1.0 - smoothstep(0.84, 1.0, r));
    }
    if (a * vFade <= 0.004) discard;
    gl_FragColor = vec4(0.88, 0.94, 0.98, a * vFade * 0.55);
  }
`;

export class RippleLayer {
  constructor(scene, poolSize = RIPPLE_POOL) {
    this.scene = scene;
    this.poolSize = poolSize;
    this.cursor = 0;
    this._dummy = new THREE.Matrix4();
    this._births = new Float32Array(poolSize).fill(-999);
    this._scales = new Float32Array(poolSize).fill(1.0);

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this._birthAttr = new THREE.InstancedBufferAttribute(this._births, 1);
    this._scaleAttr = new THREE.InstancedBufferAttribute(this._scales, 1);
    geo.setAttribute('aBirth', this._birthAttr);
    geo.setAttribute('aMaxScale', this._scaleAttr);

    const tex = ringTexture();
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: tex },
        uHasMap: { value: tex ? 1 : 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    registerFxMat(this.mat);

    this.mesh = new THREE.InstancedMesh(geo, this.mat, poolSize);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3; // above liquid's 2
    for (let i = 0; i < poolSize; i++) {
      this._dummy.makeTranslation(0, -999, 0);
      this.mesh.setMatrixAt(i, this._dummy);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  spawn(x, y, z, maxScale = 1.65) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.poolSize;
    this._dummy.makeTranslation(x, y, z);
    this.mesh.setMatrixAt(i, this._dummy);
    this.mesh.instanceMatrix.needsUpdate = true;
    this._births[i] = this.mat.uniforms.uTime.value;
    this._scales[i] = maxScale;
    this._birthAttr.needsUpdate = true;
    this._scaleAttr.needsUpdate = true;
  }

  dispose() {
    unregisterFxMat(this.mat);
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
