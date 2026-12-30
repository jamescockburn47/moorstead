// Free Play's look: who gets shadows and glow, and how a slow computer gives them up.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
const { FreeplayLook, richLook, LOOK_KEY } = await import('../src/freeplay/look.js');
const { FineStack, richer } = await import('../src/fineStack.js');
const { SETTLE_S } = await import('../src/gfxprobe.js');

const pc = { plain: false, rendererStr: 'ANGLE (AMD Radeon)', deviceMemory: 8, cores: 8 };
assert(richLook(pc), 'an ordinary computer gets shadows and glow');
assert(!richLook({ ...pc, plain: true }), 'Plain graphics turns them off');
assert(!richLook({ ...pc, rendererStr: 'SwiftShader' }), 'no graphics card: light look');
assert(!richLook({ ...pc, stored: 'lite' }), 'a computer that struggled opens on the light look');

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert(main.includes('class Game extends FineStack') && FreeplayLook.prototype instanceof FineStack, 'every world shares one look');

function game(ms) {
  const g = Object.create(FreeplayLook.prototype), said = [];
  Object.assign(g, { ready: true, applying: null, elapsed: 0, gfxQuality: 'fine', composer: {}, _dtEma: 1 / 60, _govT: 0, _tooSlow: 0, _settled: 0,
    _govState: { level: 0, aa: 'msaa', badSince: null, goodSince: null }, ui: { message: t => said.push(t) },
    rebuildComposer() {}, applyResolution() {}, tickShadowFlags() {}, renderFrame() {}, applyLook() { this.gfxQuality = 'plain'; } });
  g.run = seconds => { for (let t = 0; t < seconds && g.gfxQuality === 'fine'; t += ms / 1000) { g.elapsed += ms / 1000; g.drawLook(Math.min(.05, ms / 1000), ms); } return g.elapsed; };
  return { g, said };
}
{ const { g, said } = game(16); g.run(60); assert(g.gfxQuality === 'fine' && g._govState.aa === 'msaa' && !said.length, 'a smooth game keeps everything'); }
{ const { g } = game(45); g.run(SETTLE_S - 1); assert(g._govState.aa === 'msaa', 'busy first seconds are not judged'); }
{ store.clear(); const { g, said } = game(45); const at = g.run(90);
  assert(g._govState.level === 2, 'smaller savings are tried first');
  assert(g.gfxQuality === 'plain' && at < 45 && said.length === 1, 'a slow game drops shadows and glow, and says so');
  assert(store.get(LOOK_KEY) === 'lite', 'and remembers');
  g.plainChanged(); assert(!store.has(LOOK_KEY), 'changing the Plain graphics setting tries again'); }
{ const { g } = game(400); g.run(60); assert(g.gfxQuality === 'fine', 'a hidden tab is not a slow computer'); }

{ const c = richer(new THREE.Color(.3, .45, .7), .6, .2); assert(c.b - c.r > .4 && c.r >= 0, 'sky colour gets deeper');
  const grey = richer(new THREE.Color(.5, .5, .5), 1, 0); assert(Math.abs(grey.r - .5) < 1e-6 && Math.abs(grey.b - .5) < 1e-6, 'grey stays grey'); }
{ // the sky's own colours must come back after each draw, or a paused world would drift
  const u = { topColor: { value: new THREE.Color(.1, .3, .6) }, bottomColor: { value: new THREE.Color(.4, .5, .6) } }, s = Object.create(FineStack.prototype);
  s.scene = { fog: { color: new THREE.Color(.4, .5, .6) } }; s.sky = { domeMat: { uniforms: u }, sol: { sunAlt: .8, dayness: 1 }, weather: 'clear', rainAmount: 0 };
  s.deepenSky(); assert(u.topColor.value.r < .1 && u.bottomColor.value.equals(s.scene.fog.color), 'horizon and fog stay one colour');
  s.restoreSky(); assert(Math.abs(u.topColor.value.r - .1) < 1e-9 && Math.abs(s.scene.fog.color.g - .5) < 1e-9, 'colours restored after drawing'); }
console.log('verify-freeplay-look: PASS');
