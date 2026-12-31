// Chunk meshing: culled faces with per-vertex AO; opaque, cutout and liquid passes.
import * as THREE from 'three';
import { B, BLOCKS, CHUNK, HEIGHT, TILE, WATER_LEVEL, isOpaque, isLiquid, isCutout, isClear } from './defs.js';
import { tileUV, buildAtlas, getCutoutAtlas } from './textures.js';
import { hash2i, noise2 } from './noise.js';
import { snowLineFor, freezableWater } from './snow.js';
import { modelQuads } from './blockModel.js';

let materials = null;

// Sentinel comment dropped at t' head o' t' addSnow fragment prefix. T' handler's
// idempotency guard tests for it so a second onBeforeCompile pass over an already-
// injected shader re-wires t' uniforms but skips t' (non-idempotent) string prepends.
const SNOW_INJECT_MARK = '// __MOORSTEAD_SNOW_INJECT__';
const WATER_INJECT_MARK = '// __MOORSTEAD_WATER_INJECT__';

// snow-on-t'-tops: a height-gated white wash injected into t' opaque terrain
// material, gated to up-facing faces above a snow-line. Driven each frame frae
// season.snowiness via setSnowLevel; no chunk re-mesh needed.
const snowUniforms = { uSnowLine: { value: 64 }, uSnowAmt: { value: 0 } };
const glintUniform = { uGlintTime: { value: 0 } };
export function setGlintTime(t) { glintUniform.uGlintTime.value = t; }
// [0] cloud shadows: soft dark patches glidin' ower t' moor in time wi' t' dome
// clouds. Module uniforms shared by BOTH addSnow materials (t' glintUniform
// pattern). uCloudTime rides sky.cloudT — t' SAME accumulator t' dome scrolls
// by, churn speed-up an' all — an' t' fragment drifts by t' same wind vector
// (uTime * vec2(0.012, 0.007)), so ground shadows an' sky clouds move together.
// uCloudShadowAmt defaults 0 an' applyQuality parks it there on Plain: t'
// >0.001 branch never runs, terrain output stays byte-identical. Fine re-drives
// it every frame frae cover × dayness × clear-sky (self-zeroes at neet an' in
// full overcast by construction).
const cloudUniforms = { uCloudTime: { value: 0 }, uCloudShadowAmt: { value: 0 } };
export function setCloudTime(t) { cloudUniforms.uCloudTime.value = t; }
export function setCloudShadow(v) { cloudUniforms.uCloudShadowAmt.value = v; }
// [9/17 merged]+[D6]+[D10] wet ground: ONE coherent system, all in t' addSnow handler.
// Module uniforms shared by BOTH addSnow materials (t' glintUniform/cloudUniforms
// pattern). All default 0 so a fresh compile is today's terrain byte-identical, an'
// applyQuality parks 'em on Plain. uWetness is t' raw soak (diffuse darkenin', tier-flat);
// uGroundWet is t' SHAPED drive input ([D10] pow-shapin' + [D6] puddle threshold slide) —
// kept distinct so t' shaping is explicit; uSheen gates t' Fine-only grazing sheen; uWetSky
// carries t' live sky/fog colour under Fine (black on Plain, so puddles darken but don't tint).
const wetUniforms = {
  uWetness: { value: 0 },   // raw soak [0,1] — diffuse cool-damp darkening, both tiers
  uGroundWet: { value: 0 }, // shaped drive: puddle threshold slide + [D10] dry shaping
  uSheen: { value: 0 },     // Fine-only grazing-angle wet sheen strength
  uWetSky: { value: new THREE.Color(0, 0, 0) }, // live sky colour (Fine); black on Plain
};
export function setWetness(v) { wetUniforms.uWetness.value = v; }
export function setGroundWet(v) { wetUniforms.uGroundWet.value = v; }
export function setSheen(v) { wetUniforms.uSheen.value = v; }
export function setWetSky(r, g, b) { wetUniforms.uWetSky.value.setRGB(r, g, b); }
// [10]+[D14] wind sway + gust fronts, [D8] dew, [14] snow polish: ONE coherent slice, all in
// t' addSnow handler. Module uniforms shared by BOTH addSnow materials (t' glint/cloud/wet
// pattern). Every one defaults so a fresh compile is today's look byte-identical:
//   uSwayAmp=0  → t' whole sway term (an' [D14]'s gust amplitude) multiplies to nowt.
//   uWindAmt=0  → gust band modulation + t' pale-underside flash collapse to [10]'s baseline
//                 (which, at uSwayAmp=0, is today).
//   uDew=0      → t' dew channel contributes exactly 0; base forage glint is preserved to t'
//                 bit (step(0.75,vGlint)*0.12 unchanged).
//   uSparkle=0  → frost sparkle skipped (Fine-only; Plain 0).
// [D14] DETERMINISM (INVARIANTS rule 6): uGustPhase MUST be t' shared wall-clock (Date.now),
// NOT uGlintTime (a per-client accumulator) — else gust fronts sit at different places per
// client. main.js feeds setGustPhase((Date.now()/1000)%4096) each frame. uWindDir is baked
// as a fixed prevailing sou'wester (geographically true for t' NYM, period-safe, zero feed
// risk); a setter's provided if t' feed ever grows wind_direction_10m.
const swayUniforms = {
  uSwayAmp: { value: 0 },                                  // per-corner sway amplitude (Fine ~0.06, Plain 0)
  uWindAmt: { value: 0 },                                  // live windiness [0,1] — gust band + flash strength
  uGustPhase: { value: 0 },                                // SHARED wall-clock (Date.now/1000 % 4096) — NOT uGlintTime
  uGustSpeed: { value: 0.5 },                              // travel speed of t' gust front along uWindDir
  uWindDir: { value: new THREE.Vector2(0.83, 0.55) },      // prevailing sou'wester (fixed, period-true)
  uDew: { value: 0 },                                      // [D8] dew glisten strength (after-rain + summer dawn)
  uSparkle: { value: 0 },                                  // [14] frost sparkle strength (Fine only)
};
export function setSwayAmp(v) { swayUniforms.uSwayAmp.value = v; }
export function setWindAmt(v) { swayUniforms.uWindAmt.value = v; }
export function setGustPhase(t) { swayUniforms.uGustPhase.value = t; }
export function setGustSpeed(v) { swayUniforms.uGustSpeed.value = v; }
export function setWindDir(x, y) { swayUniforms.uWindDir.value.set(x, y); }
export function setDew(v) { swayUniforms.uDew.value = v; }
export function setSparkle(v) { swayUniforms.uSparkle.value = v; }

// [6] Baked lamp light: mesh-time bounded BFS light field (radius 7, capped 24 emitters/remesh)
// carried via per-vertex aLamp -> vLamp varying, gated by ONE uniform uLampGlow (defaults 0
// so daytime and fresh compiles stay byte-identical, and dusk fades in smoothly with no remesh).
export const LAMP_RADIUS = 7;
export const LAMP_EMITTER_CAP = 24;
const LAMP_PAD = LAMP_RADIUS;
const LAMP_W = CHUNK + LAMP_PAD * 2;
const _lampGrid = new Uint8Array(LAMP_W * LAMP_W * HEIGHT);
const _lampQueue = new Int32Array(LAMP_W * LAMP_W * HEIGHT);
const _lampIdx = (gx, y, gz) => gx + gz * LAMP_W + y * LAMP_W * LAMP_W;

function lampEmission(id) {
  if (id === B.LANTERN || id === B.TORCH || id === B.SAFETY_LAMP) return LAMP_RADIUS;
  if (id === B.RANGE) return LAMP_RADIUS - 1;
  return 0;
}

const lampUniforms = { uLampGlow: { value: 0 } };
export function setLampGlow(v) { lampUniforms.uLampGlow.value = v; }

// [1] Valley mist: height-gated luminous mist lying in the dales (water level + ~11) while
// moor tops rise clear above. Defaults 0 so Plain stays byte-identical.
const mistUniforms = {
  uMistAmt: { value: 0 },
  uMistY: { value: WATER_LEVEL + 11 },
  uMistCol: { value: new THREE.Color(0.84, 0.87, 0.90) },
};
export function setValleyMist(amt, y = WATER_LEVEL + 11, r = 0.84, g = 0.87, b = 0.90) {
  mistUniforms.uMistAmt.value = amt;
  mistUniforms.uMistY.value = y;
  mistUniforms.uMistCol.value.setRGB(r, g, b);
}

export function setSnowLevel(snowiness) {
  const s = snowiness < 0 ? 0 : snowiness > 1 ? 1 : snowiness;
  snowUniforms.uSnowAmt.value = s;
  snowUniforms.uSnowLine.value = snowLineFor(s); // t' snow-line creeps down as winter deepens
}
function addSnow(mat, key = 'terrain-snow', glint = false) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowLine = snowUniforms.uSnowLine;
    shader.uniforms.uSnowAmt = snowUniforms.uSnowAmt;
    shader.uniforms.uCloudTime = cloudUniforms.uCloudTime;
    shader.uniforms.uCloudShadowAmt = cloudUniforms.uCloudShadowAmt;
    shader.uniforms.uWetness = wetUniforms.uWetness;
    shader.uniforms.uGroundWet = wetUniforms.uGroundWet;
    shader.uniforms.uSheen = wetUniforms.uSheen;
    shader.uniforms.uWetSky = wetUniforms.uWetSky;
    // [10]+[D14] sway/gust uniforms wired into BOTH addSnow materials (one handler slot).
    // uSwayAmp/uWindAmt default 0 so opaque terrain (which never writes aSway) is untouched,
    // an' t' cutout's flora only sways under Fine.
    shader.uniforms.uSwayAmp = swayUniforms.uSwayAmp;
    shader.uniforms.uWindAmt = swayUniforms.uWindAmt;
    shader.uniforms.uGustPhase = swayUniforms.uGustPhase;
    shader.uniforms.uGustSpeed = swayUniforms.uGustSpeed;
    shader.uniforms.uWindDir = swayUniforms.uWindDir;
    // [10]/[D8]/[14]: uGlintTime is now wired into BOTH programs (was glint-only) — t' shared
    // sway oscillator, t' grass-top dew phase an' t' frost-sparkle phase all ride it. [D8] uDew
    // + [14] uSparkle likewise shared; both default 0 so a fresh/Plain compile is byte-identical.
    shader.uniforms.uGlintTime = glintUniform.uGlintTime;
    shader.uniforms.uDew = swayUniforms.uDew;
    shader.uniforms.uSparkle = swayUniforms.uSparkle;
    shader.uniforms.uLampGlow = lampUniforms.uLampGlow;
    shader.uniforms.uMistAmt = mistUniforms.uMistAmt;
    shader.uniforms.uMistY = mistUniforms.uMistY;
    shader.uniforms.uMistCol = mistUniforms.uMistCol;
    shader.uniforms.uWetSky = wetUniforms.uWetSky;
    // IDEMPOTENCY GUARD (three r166): onBeforeCompile string-prepends MUST be no-ops on a
    // second pass over an ALREADY-injected shader object — else every `uniform`/helper in t'
    // prefix redefines (uGlintTime is just t' first t' compiler rejects: 0:NN redefinition).
    // Three can hand this handler a shader it already ran through (a recompile path re-entering
    // t' same {shader} object before it's cached), so t' prepends are non-idempotent as-is. T'
    // uniforms above are re-wired EVERY pass on purpose — three needs shader.uniforms.X set on
    // each compile — but t' GLSL below is applied ONCE. Sentinel: SNOW_INJECT_MARK, dropped at
    // t' head o' t' fragment prefix; if it's already there, t' strings are done — early-out.
    if (shader.fragmentShader.includes(SNOW_INJECT_MARK)) return;
    // [D6] aWet packs hollowness (int part) + soak-bias (fraction) on solid tops; missing
    // attribute defaults to 0 on cutout geometry an' un-rebuilt meshes (the aGlint idiom).
    // [10] aSway: 1 on t' TWO top corners o' plant flora, 0 on structural cutouts an' every
    // solid/liquid vert — same missing-attribute-defaults-0 idiom, so torches/signs/ground
    // stay rigid an' opaque geometry is byte-identical.
    shader.vertexShader = 'attribute float aSnowExp;\nattribute float aWet;\nattribute float aSway;\nattribute float aLamp;\nuniform float uSwayAmp;\nuniform float uWindAmt;\nuniform float uGustPhase;\nuniform float uGustSpeed;\nuniform float uGlintTime;\nuniform vec2 uWindDir;\nvarying float vSnowExp;\nvarying float vSnowY;\nvarying float vSnowUp;\nvarying float vSnowWX;\nvarying float vSnowWZ;\nvarying float vWet;\nvarying float vSway;\nvarying float vGust;\nvarying float vLamp;\n'
      + 'float vn1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);\n'
      + '  float a = fract(sin(i * 12.9898) * 43758.5453), b = fract(sin((i + 1.0) * 12.9898) * 43758.5453);\n'
      + '  return mix(a, b, f) * 2.0 - 1.0; }\n' + shader.vertexShader
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  vec4 wSnowPos = modelMatrix * vec4(transformed, 1.0);\n  vSnowY = wSnowPos.y;\n  vSnowWX = wSnowPos.x;\n  vSnowWZ = wSnowPos.z;\n  vSnowUp = normalize(mat3(modelMatrix) * objectNormal).y;\n  vSway = aSway;\n  vSnowExp = aSnowExp;')
      // [10]+[D14] anchored AFTER wSnowPos (replace 'vSnowExp = aSnowExp;', NOT begin_vertex)
      // so t' gust phase reads t' PRE-displacement world pos — t' red-team string-ordering
      // catch. [D14] gust front: a plane wave travelling along uWindDir on t' SHARED wall-clock
      // (uGustPhase = Date.now/1000). vn1 is a 1-D value noise (~8 ALU) — a plane wave is what
      // a gust front is. sway amplitude rides (0.45 + 0.9*gust*uWindAmt): still days go glassy,
      // squally days get fast trains o' waves. Displacement zeroes at uSwayAmp=0 (Plain/today).
      .replace('vSnowExp = aSnowExp;',
        'vSnowExp = aSnowExp;\n  vWet = aWet;\n  vLamp = aLamp;\n'
        + '  float gp = dot(wSnowPos.xz, uWindDir);\n'
        + '  vGust = vn1(gp * 0.045 - uGustPhase * uGustSpeed);\n'
        + '  float swayA = aSway * uSwayAmp * (0.45 + 0.9 * vGust * uWindAmt);\n'
        + '  transformed.xz += swayA * vec2(sin(uGlintTime * 1.4 + wSnowPos.x * 0.7), cos(uGlintTime * 1.1 + wSnowPos.z * 0.8));');
    // [0] t' dome's hash/noise idiom (sky.js dome fragment), fbm capped at TWO
    // octaves on terrain — t' perf rulin's hard cap. cs- prefix keeps t' names
    // clear o' owt three.js chunks define.
    shader.fragmentShader = SNOW_INJECT_MARK + '\nuniform float uSnowLine;\nuniform float uSnowAmt;\nuniform float uCloudTime;\nuniform float uCloudShadowAmt;\nuniform float uWetness;\nuniform float uGroundWet;\nuniform float uSheen;\nuniform vec3 uWetSky;\nuniform float uGlintTime;\nuniform float uDew;\nuniform float uSparkle;\nuniform float uWindAmt;\nuniform float uLampGlow;\nuniform float uMistAmt;\nuniform float uMistY;\nuniform vec3 uMistCol;\nvarying float vSnowExp;\nvarying float vSnowY;\nvarying float vSnowUp;\nvarying float vSnowWX;\nvarying float vSnowWZ;\nvarying float vWet;\nvarying float vSway;\nvarying float vGust;\nvarying float vLamp;\n'
      + 'float csHash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }\n'
      + 'float csNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);\n'
      + '  float a = csHash(i), b = csHash(i + vec2(1.0, 0.0)), c = csHash(i + vec2(0.0, 1.0)), d = csHash(i + vec2(1.0, 1.0));\n'
      + '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }\n'
      + 'float csFbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 2; i++){ v += a * csNoise(p); p *= 2.0; a *= 0.5; } return v; }\n'
      // [14]/[D8] THE SHARED SPARKLE-CELL HELPER — landed ONCE here, reused by BOTH t' frost
      // sparkle ([14]) an' t' dew droplets ([D8]) so neither ships its own copy (t' red-team
      // single-ownership ruling). Cellular: floor(world xz * scale) buckets space into cells,
      // csHash gives each cell a static point + a per-cell phase into t' sin, so bright points
      // pop at sub-block scale (Fine bloom catches 'em) an' read as droplets/frost, not a wash.
      + 'float sparkleCell(vec2 wxz, float scale, float t){ vec2 c = floor(wxz * scale); float h = csHash(c);\n'
      + '  return step(0.82, h) * max(0.0, sin(t + h * 6.2831)); }\n'
      + shader.fragmentShader
      .replace('#include <color_fragment>',
        '#include <color_fragment>\n  float drift = 0.6 + 0.3 * uSnowAmt + 0.4 * sin(vSnowWX * 0.15) * cos(vSnowWZ * 0.15);\n'
        + '  float snowRaw = drift * vSnowExp * smoothstep(uSnowLine, uSnowLine + 10.0, vSnowY) * smoothstep(0.05, 0.55, vSnowUp);\n'
        // [14](a) drift edges: light frost stays soft (linear), deepenin' cover crusts into
        // banked drift patches wi' defined edges. t' band sharpens as uSnowAmt rises — a
        // smoothstep on t' SAME world-space drift pattern, so t' phase is client-identical.
        + '  float snow = mix(snowRaw * uSnowAmt, smoothstep(0.34, 0.5, snowRaw) * uSnowAmt, smoothstep(0.4, 0.8, uSnowAmt));\n'
        // [14](b) shadow-blue snow: AO'd snow (against walls, in crevices) cools toward blue.
        // vColor luminance is t' baked 4-level AO — occluded snow (low luminance) leans blue.
        // Solid tops (vWet > 0) take full blanket cover; vertical cutout flora (vWet == 0,
        // which bakes normal=[0,1,0] for ground shading) takes gentler hoarfrost dusting so
        // winter heather & bracken stems stay natural rather than solid chalk-white cutouts.
        + '  float isSolidTop = step(0.01, vWet);\n'
        + '  vec3 snowCol = mix(vec3(0.96, 0.98, 1.0), vec3(0.78, 0.85, 1.0), 1.0 - clamp(dot(vColor.rgb, vec3(0.33)), 0.0, 1.0));\n'
        + '  if (snow > 0.0) {\n'
        + '    float bank = csNoise(vec2(vSnowWX, vSnowWZ) * 0.78);\n'
        + '    snowCol *= mix(vec3(0.84,0.9,0.98),vec3(1.04),bank);\n'
        + '    float frost = mix(0.10,0.48,smoothstep(0.12,0.76,fract(vSnowY)));\n'
        + '    diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, clamp(snow * mix(frost, 1.25, isSolidTop), 0.0, 0.90));\n'
        + '  }\n'
        // [14](c) frost sparkle: daylight twinkle on t' snow tops via t' SHARED sparkle-cell
        // helper. Fires only where t' snow wash is active (× snow), Fine-only (uSparkle 0 Plain).
        // scale 22 (sub-texel points, not 1/6-block tiles) + strength 0.18 + fast phase:
        // reads as a twinkling glint, never a pulsing square (James 2026-07-03).
        + '  diffuseColor.rgb += snow * uSparkle * sparkleCell(vec2(vSnowWX, vSnowWZ), 22.0, uGlintTime * 6.0) * 0.18;\n'
        // [D10] shelter signal frae data already in t' vertex stream: vSnowExp says
        // 'rain an' sun reach here', vColor luminance (baked 4-level AO) says 'this is
        // a sheltered crevice'. wetEff shapes ONE scalar (uGroundWet) into spatially-
        // varying dry times — exposed tops (exponent 1.7) cross t' visibility floor
        // early, AO-dark corners (0.45) hold damp longest. No new attributes/state.
        + '  float shel = clamp((1.0 - vSnowExp * 0.6) + (1.0 - dot(vColor.rgb, vec3(0.33))) * 0.9, 0.0, 1.0);\n'
        + '  float wetEff = pow(uGroundWet, mix(1.7, 0.45, shel));\n'
        // [9/17 merged] wet darkening: exposed up-facin' ground soaks through, cool-damp
        // shift (vec3(0.92,0.96,1.04) blue-lean). uWetness gates t' magnitude (tier-flat),
        // wetEff shapes WHERE it lingers. drift-sine idiom breaks up t' patch edges.
        + '  float wet = uWetness * wetEff * vSnowExp * smoothstep(0.4, 0.9, vSnowUp) * (0.7 + 0.3 * sin(vSnowWX * 0.11) * cos(vSnowWZ * 0.13));\n'
        + '  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62) * vec3(0.92, 0.96, 1.04), wet);\n'
        // [D6] puddles: hollowness (int part o' aWet) + soak-bias (fraction) + a hash
        // to break t' block-square edges; threshold slides wi' uGroundWet so puddles
        // grow/shrink in genuine hollows & tracks without flooding 100% of flat grass or
        // vertical cutout plants (isSolidTop gates off vWet==0 flora). uWetSky is BLACK
        // on Plain (darkening only, no sky tint — tier-flat darkenin' by design).
        + '  float hol = floor(vWet), bias = fract(vWet);\n'
        + '  float pud = smoothstep(1.02 - uGroundWet * 0.58, 1.12 - uGroundWet * 0.58, bias * 0.5 + hol * 0.25 + csHash(vec2(floor(vSnowWX), floor(vSnowWZ))) * 0.3) * vSnowExp * step(0.9, vSnowUp) * isSolidTop * wetEff;\n'
        + '  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.32 + uWetSky * 0.18, pud);\n'
        // [D14] pale-underside flash: as a gust turns t' foliage it flashes momentarily paler —
        // t' silvery wave that reads at 100+ blocks where t' geometric sway is sub-pixel. Gated
        // by vSway (0 on grass tops/opaque, so ground never flashes) an' uWindAmt (0 = today).
        + '  diffuseColor.rgb *= 1.0 + vGust * uWindAmt * 0.05 * vSway;\n'
        // [D8] grass-top dew: t' SAME jewelled droplets t\' flora gets, on t\' open growin\'
        // ground. Fine bloom catches t\' points. Fires on up-facin\', sky-exposed tops only
        // (step(0.9,vSnowUp) × vSnowExp), through t\' shared sparkle-cell helper. uDew=0 → 0.
        + '  diffuseColor.rgb += uDew * vSnowExp * step(0.9, vSnowUp) * sparkleCell(vec2(vSnowWX, vSnowWZ), 3.0, uGlintTime * 2.0) * 0.14;\n'
        // Block System 2.0 + Moorstead 3.0 (Fine/Ultra only — uSheen=0 on Plain): organic macro-variation,
        // subtle chamfer relief, cool crevice AO, wet tide-line above waterline, cliff moss, AND
        // underwater seabed smoothing (eliminates harsh black contour lines under shallow clear water!).
        + '  if (uSheen > 0.01) {\n'
        + '    float submerged = smoothstep(26.86, 26.25, vSnowY);\n'
        + '    float macro = sin(vSnowWX * 0.085 + cos(vSnowWZ * 0.065)) * cos(vSnowWZ * 0.075 - vSnowWX * 0.045);\n'
        + '    diffuseColor.rgb *= 1.0 + macro * 0.055 * (1.0 - snow * 0.65);\n'
        + '    float isSide = 1.0 - step(0.5, abs(vSnowUp));\n'
        + '    float fy = fract(vSnowY);\n'
        + '    float bevel = isSide * (1.0 - vSway) * (1.0 - submerged) * (smoothstep(0.84, 0.99, fy) * 0.055 - (1.0 - smoothstep(0.01, 0.14, fy)) * 0.065);\n'
        + '    diffuseColor.rgb *= 1.0 + bevel;\n'
        + '    float aoCrev = clamp(1.0 - dot(vColor.rgb, vec3(0.33)), 0.0, 1.0) * (1.0 - submerged);\n'
        + '    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.91, 0.95, 1.05), aoCrev * 0.45);\n'
        // Wet tide-line shoreline darkening STRICTLY above waterline (y = 26.75..28.1)
        + '    float tideBand = smoothstep(28.05, 26.95, vSnowY) * smoothstep(26.65, 26.92, vSnowY) * (1.0 - vSway) * (1.0 - snow);\n'
        + '    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.70, 0.68, 0.65), tideBand * 0.68);\n'
        // Smooth luminous sandy-turquoise seabed + animated underwater sunlight caustics below waterline
        + '    if (submerged > 0.01) {\n'
        + '      vec3 sandFloor = vec3(0.66, 0.67, 0.55);\n'
        + '      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * 1.32, sandFloor, 0.42), submerged * (0.52 + 0.48 * isSide));\n'
        + '      float uCaust = smoothstep(1.18, 1.92, abs(sin(vSnowWX * 1.55 + sin(vSnowWZ * 1.25 + uGlintTime * 1.35)) + cos(vSnowWZ * 1.65 - uGlintTime * 1.15)));\n'
        + '      float cDepthFade = exp(-max(0.0, 26.8 - vSnowY) * 0.14) * smoothstep(-0.1, 0.6, vSnowUp);\n'
        + '      diffuseColor.rgb += vec3(0.18, 0.34, 0.36) * uCaust * submerged * cDepthFade * (0.35 + 0.65 * clamp(vSnowExp, 0.0, 1.0));\n'
        + '    }\n'
        // Subtle moorland lichen/moss weathering on elevated cliff sides
        + '    float mossN = csNoise(vec2(vSnowWX * 0.42 + vSnowY * 0.17, vSnowWZ * 0.42 - vSnowY * 0.13));\n'
        + '    float cliffMoss = isSide * (1.0 - vSway) * smoothstep(29.0, 38.0, vSnowY) * smoothstep(0.64, 0.88, mossN) * (1.0 - snow);\n'
        + '    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 1.06, 0.76), cliffMoss * 0.36);\n'
        // Warm sunlit foliage & turf-crest edge scatter
        + '    diffuseColor.rgb += uWetSky * (vSway * 0.055 * smoothstep(0.2, 0.9, vSnowExp));\n'
        + '  }')
      // [0] cloud shadows: dim DIRECT sun only (ambient untouched, so shade stays
      // readable), sampled at world XZ ~0.012/block an' drifted by t' dome's wind
      // vector on t' shared cloud clock. Zero uniform skips t' whole term (Plain).
      .replace('#include <lights_fragment_end>',
        '#include <lights_fragment_end>\n'
        + '  if (uCloudShadowAmt > 0.001) {\n'
        + '    vec2 csP = vec2(vSnowWX, vSnowWZ) * 0.012 + uCloudTime * vec2(0.012, 0.007);\n'
        + '    float csCloud = smoothstep(0.38, 0.62, csFbm(csP));\n'
        + '    reflectedLight.directDiffuse *= 1.0 - csCloud * uCloudShadowAmt;\n'
        + '  }')
      // [9] Fine-only wet sheen + atmospheric sky-bounce fill (uSheen=0 on Plain → byte-identical)
      // + [6] baked warm lamp light (multiplies by diffuseColor so stone/cobble/wood texture stays sharp).
      .replace('#include <opaque_fragment>',
        '  float fres = pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 3.0);\n'
        + '  outgoingLight += uSheen * wet * fres * uWetSky * isSolidTop * (0.26 + 0.74 * pud);\n'
        + '  if (uSheen > 0.01) {\n'
        + '    float skyBounce = (0.35 + 0.65 * clamp(vSnowExp, 0.0, 1.0)) * (1.0 - smoothstep(0.3, 0.95, vSnowUp));\n'
        + '    outgoingLight += diffuseColor.rgb * uWetSky * (skyBounce * uSheen * 0.14);\n'
        + '    float subFill = smoothstep(26.86, 26.25, vSnowY);\n'
        + '    if (subFill > 0.01) outgoingLight = mix(outgoingLight, max(outgoingLight, diffuseColor.rgb * vec3(0.45, 0.58, 0.56)), subFill * 0.72);\n'
        + '  }\n'
        + '  if (uLampGlow > 0.001 && vLamp > 0.001) {\n'
        + '    float lp = vLamp * (0.52 + 0.48 * vLamp);\n'
        + '    outgoingLight += diffuseColor.rgb * (lp * uLampGlow * vec3(1.32, 0.78, 0.30));\n'
        + '  }\n'
        + '#include <opaque_fragment>')
      // [1] Valley mist: delicate distant dale wisp (starts past 48m so middle-distance trees never bleach white!)
      .replace('#include <fog_fragment>',
        '#include <fog_fragment>\n'
        + '  #ifdef USE_FOG\n'
        + '  if (uMistAmt > 0.001) {\n'
        + '    float vMist = uMistAmt * (1.0 - exp(-max(0.0, uMistY - vSnowY) * 0.16)) * smoothstep(48.0, 145.0, vFogDepth);\n'
        + '    gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistCol, clamp(vMist, 0.0, 0.24));\n'
        + '  }\n'
        + '  #endif');
    if (glint) {
      // uGlintTime/uDew are declared in t' SHARED fragment prefix now (wired into BOTH
      // programs) — this branch only adds t' glint-specific varyings. vSnowWX/vSnowWZ (world
      // xz) already ride t' shared vertex block, so t' dew droplets get real world coords.
      shader.vertexShader = 'attribute float aGlint;\nvarying float vGlint;\nvarying float vGlintH;\n' + shader.vertexShader
        .replace('#include <begin_vertex>',
          '#include <begin_vertex>\n  vGlint = aGlint;\n  vGlintH = transformed.x * 1.7 + transformed.z * 2.3;');
      // [D8] SPLIT CHANNELS. base: t' always-on forage beacon — step(0.75,vGlint)*0.12 is
      // preserved EXACTLY, so at uDew=0 forage looks identical to t' bit (byte-parity; forage
      // bakes aGlint=1 → step passes; dew flora bakes 0.4 → step fails → base contributes 0).
      // dew: vGlint*uDew*0.18, made CELLULAR through t' shared sparkle-cell helper so it reads
      // as moving droplets on t' foliage, not a flat wash — every scatter cross, berry adornment
      // an' heather clump (all now carryin' aGlint≥0.4) glistens after rain / on a summer dawn.
      shader.fragmentShader = 'varying float vGlint;\nvarying float vGlintH;\n' + shader.fragmentShader
        .replace('#include <color_fragment>',
          '#include <color_fragment>\n'
          + '  float glBase = step(0.75, vGlint) * 0.12 * (0.5 + 0.5 * sin(uGlintTime * 2.0 + vGlintH));\n'
          + '  float glDew = vGlint * uDew * 0.18 * sparkleCell(vec2(vSnowWX, vSnowWZ), 3.0, uGlintTime * 2.0 + vGlintH);\n'
          + '  diffuseColor.rgb += glBase + glDew;');
    }
  };
  // [0]/[D6] '-cloud-wet' extends BOTH snow keys ('snow-opaque', 'snow-cutout-glint')
  // so t' new cloud + wet-ground uniforms/GLSL fork fresh programs — still t' same
  // program COUNT (3), just t' one identity per material carrying every addSnow term.
  mat.customProgramCacheKey = () => key + '-cloud-wet-lamp-mist';
  return mat;
}

// [21] Gradual freeze-over: accepts smooth float [0,1] OR boolean (back-compat).
const iceUniform = { uFrozen: { value: 0 } };
export function setFrozen(frozen) {
  if (typeof frozen === 'boolean') iceUniform.uFrozen.value = frozen ? 1 : 0;
  else iceUniform.uFrozen.value = Math.max(0, Math.min(1, Number(frozen) || 0));
}

// [15]+[D0]+[D1]+[D2]+[D4]+[D11] living water: module uniforms shared by t' ONE liquid
// material. All default 0 = today's flat still water, so Plain stays byte-identical.
const waterUniforms = {
  uWaterTime: { value: 0 },  // shared water clock (seconds)
  uRippleAmp: { value: 0 },  // isotropic surface bob amplitude (sea/tarns), Fine ~0.05
  uFlowAmp: { value: 0 },    // downstream wavelet amplitude (becks), Fine ~0.05
  uGlitter: { value: 0 },    // sun-sparkle strength, driven per frame under Fine
  uFresnel: { value: 0 },    // grazing-angle alpha lift (glassy water), Fine ~0.35
  // [sword] sun-glint corridor drives (Fine frame loop). Defaults are t' OFF state:
  // uSunAzim (0,0) → dot() = 0 → corridor 0 → no glint owt — Plain an' headless safe.
  uCamPos: { value: new THREE.Vector3() },   // camera WORLD pos — t' corridor's origin
  uSunAzim: { value: new THREE.Vector2() },  // normalized world-XZ azimuth TOWARD t' visible sun
  uSunLow: { value: 0 },                     // 0 = noon (broad soft pool) … 1 = horizon (narrow blade)
  uRainRing: { value: 0 },   // [D4] expanding raindrop rings on water surface (Fine)
  uSpate: { value: 0 },      // [D11] river spate [0,1]: capped lift (<=0.11) + peat-brown tint
  uSwellAmp: { value: 0 },   // [D2] shoreward sea-swell amplitude (<=0.11) + breaking surf foam
  uSeaState: { value: 0 },   // [D2] sea roughness [0,1] from wind + rain + storm
  uFallAmp: { value: 0 },    // [D1] white-water aerated weir step streaks (Fine)
};
export function setWaterTime(t) { waterUniforms.uWaterTime.value = t; }
export function setRippleAmp(v) { waterUniforms.uRippleAmp.value = v; }
export function setFlowAmp(v) { waterUniforms.uFlowAmp.value = v; }
export function setGlitter(v) { waterUniforms.uGlitter.value = v; }
export function setFresnel(v) { waterUniforms.uFresnel.value = v; }
export function setCamPos(x, y, z) { waterUniforms.uCamPos.value.set(x, y, z); }
export function setSunAzim(x, z) { waterUniforms.uSunAzim.value.set(x, z); }
export function setSunLow(v) { waterUniforms.uSunLow.value = v; }
export function setRainRing(v) { waterUniforms.uRainRing.value = v; }
export function setSpate(v) { waterUniforms.uSpate.value = v; }
export function setSeaState(state, swellAmp) {
  waterUniforms.uSeaState.value = state;
  waterUniforms.uSwellAmp.value = swellAmp;
}
export function setFallAmp(v) { waterUniforms.uFallAmp.value = v; }

// [D0] chainage wrap for aFlow.z: baked as s % FLOW_WRAP (K = 1 block⁻¹). 50π is
// chosen so EVERY sinusoid the shader hangs off vFlowS completes whole cycles across
// t' wrap — coefficients 1.6, 1.6·2.7 = 4.32 an' 2.2 give 80π, 216π an' 110π, all
// even multiples o' π — so t' phase is seamless at t' wrap an' float32 never sees a
// chainage beyond ~157 (t' Esk runs to thousands o' blocks; raw s would lose t'
// sub-radian precision t' wavelets need).
export const FLOW_WRAP = Math.PI * 50;
const FLOW_ZERO = [0, 0, 0];

// --- [16] shoreline: depth tint + foam fringe (mesh-time, tier-flat, no shader) ---
// Depth tint: every liquid TOP face scans down its own column to t' first
// non-liquid block an' scales t' vertex colour by depth — 1.0 at depth 1 (pale,
// glassy shallows) down to 0.55 at depth 8+ (dark slate off Whitby). Mesh-time
// vertex colour only: deterministic, identical on both tiers, zero runtime cost,
// NO shader change (so no cache-key change either). DEPTH_TINT_AMP = 0 restores
// today's flat water colour exactly.
export const DEPTH_TINT_AMP = 1;
export function waterDepthTint(depth, amp = DEPTH_TINT_AMP) {
  if (!amp) return 1;
  const d = depth < 1 ? 1 : depth > 8 ? 8 : depth;
  return 1 - 0.45 * amp * ((d - 1) / 7);
}
// Foam fringe: where a WATER top face at sea level (y === WATER_LEVEL) horizontally
// neighbours solid SAND or GRAVEL, ONE flat quad goes into t' CUTOUT builder 0.01
// ABOVE t' water surface (cutout writes depth an' renders afore t' translucent
// liquid — a sub-surface quad would show tinted through t' 0.78-opacity water).
// Foam verts carry aGlint = 1, so t' compiled cutout glint shimmers 'em for free.
// Capped per chunk; FOAM_CAP = 0 is t' kill switch.
export const FOAM_CAP = 32;

// T' liquid shader: ice tint (winter freeze, unchanged semantics — uFrozen stays t'
// binary addIce had; S2c will float it), plus [15] ripple/glitter an' [D0] downstream
// wavelets/lace. ONE handler, one cache key — still exactly 3 terrain programs.
//   aTop   — 1 on every corner carrying t' 0.12 top-drop (incl. side-face top edges,
//            so edges ripple wi' t' surface an' no cracks open); 0 elsewhere.
//   aFlow  — vec3(tx·bank, tz·bank, s % FLOW_WRAP): xy is t' downstream unit tangent
//            scaled by bank (1 mid-channel → 0 at t' bank), so ONE attribute carries
//            direction, strength an' phase; t' shader recovers bank as length(aFlow.xy).
//            Zero-filled off-river an' in t' stylised world → collapses to [15].
function addWater(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFrozen = iceUniform.uFrozen;
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.uniforms.uRippleAmp = waterUniforms.uRippleAmp;
    shader.uniforms.uFlowAmp = waterUniforms.uFlowAmp;
    shader.uniforms.uGlitter = waterUniforms.uGlitter;
    shader.uniforms.uFresnel = waterUniforms.uFresnel;
    shader.uniforms.uCamPos = waterUniforms.uCamPos;   // [sword] re-bound every pass (guard below
    shader.uniforms.uSunAzim = waterUniforms.uSunAzim; // only skips t' STRING prepends — a recompile
    shader.uniforms.uSunLow = waterUniforms.uSunLow;   // must allus get live uniform objects)
    shader.uniforms.uRainRing = waterUniforms.uRainRing;
    shader.uniforms.uSpate = waterUniforms.uSpate;
    shader.uniforms.uSwellAmp = waterUniforms.uSwellAmp;
    shader.uniforms.uSeaState = waterUniforms.uSeaState;
    shader.uniforms.uFallAmp = waterUniforms.uFallAmp;
    shader.uniforms.uMistAmt = mistUniforms.uMistAmt;
    shader.uniforms.uMistY = mistUniforms.uMistY;
    shader.uniforms.uMistCol = mistUniforms.uMistCol;
    shader.uniforms.uWetSky = wetUniforms.uWetSky;
    // Same idempotency guard as addSnow (see there): re-wire uniforms every pass, apply t'
    // GLSL prepends ONCE. Without it, a second onBeforeCompile pass over an already-injected
    // liquid shader redefines every uniform in t' prefix (uFrozen first). WATER_INJECT_MARK
    // is dropped at t' head o' t' fragment prefix below.
    if (shader.fragmentShader.includes(WATER_INJECT_MARK)) return;
    shader.vertexShader = 'attribute float aFreeze;\nattribute float aTop;\nattribute vec3 aFlow;\nattribute vec3 aSurf;\nuniform float uFrozen;\nuniform float uWaterTime;\nuniform float uRippleAmp;\nuniform float uFlowAmp;\nuniform float uSpate;\nuniform float uSwellAmp;\nvarying float vFreeze;\nvarying float vWX;\nvarying float vWY;\nvarying float vWZ;\nvarying float vFlowS;\nvarying vec2 vFlowDir;\nvarying vec3 vSurf;\n' + shader.vertexShader
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n'
        + '  vFreeze = aFreeze;\n'
        + '  vSurf = aSurf;\n'
        // world pos via modelMatrix (t' addSnow idiom) so ripple phase never repeats per chunk
        + '  vec4 wWaterPos = modelMatrix * vec4(transformed, 1.0);\n'
        + '  vWX = wWaterPos.x; vWY = wWaterPos.y; vWZ = wWaterPos.z;\n'
        + '  vFlowS = aFlow.z; vFlowDir = aFlow.xy;\n'
        // [15] isotropic bob, [D0] continuous world-space downstream wavelet (zero block-edge cracks!),
        // [D2] shoreward sea swell (shoaling heave capped inside 0.11), [D11] river spate lift (<=0.11).
        + '  float wIso = sin(uWaterTime * 1.3 + wWaterPos.x * 0.9) * cos(uWaterTime * 1.1 + wWaterPos.z * 0.7);\n'
        + '  float wPh = (wWaterPos.x * 0.85 + wWaterPos.z * 0.85) - uWaterTime * 3.1;\n'
        + '  float wDir = 0.65 * sin(wPh) + 0.35 * cos(wWaterPos.x * 1.4 - wWaterPos.z * 1.1 - uWaterTime * 4.2);\n'
        + '  float wFm = smoothstep(0.01, 0.06, length(aFlow.xy));\n'
        + '  float wSeaMask = step(0.1, aSurf.x);\n'
        + '  float wShore01 = clamp(aSurf.x / 96.0, 0.0, 1.0);\n'
        + '  float wSwellPh = aSurf.x * 0.55 - uWaterTime * 1.55;\n'
        + '  float wSwell = uSwellAmp * (0.45 + 0.55 * (1.0 - wShore01)) * sin(wSwellPh) * wSeaMask;\n'
        + '  float wSpateLift = aSurf.z * uSpate * 0.10;\n'
        + '  float wDisp = clamp(mix(uRippleAmp * wIso + wSwell, uFlowAmp * 0.55 * wDir, wFm) + wSpateLift, -0.11, 0.11);\n'
        + '  transformed.y += aTop * (1.0 - aFreeze * uFrozen) * wDisp;');
    shader.fragmentShader = WATER_INJECT_MARK + '\nuniform float uFrozen;\nuniform float uWaterTime;\nuniform float uFlowAmp;\nuniform float uGlitter;\nuniform float uFresnel;\nuniform vec3 uCamPos;\nuniform vec2 uSunAzim;\nuniform float uSunLow;\nuniform float uRainRing;\nuniform float uSpate;\nuniform float uSwellAmp;\nuniform float uSeaState;\nuniform float uFallAmp;\nuniform float uMistAmt;\nuniform float uMistY;\nuniform vec3 uMistCol;\nuniform vec3 uWetSky;\nvarying float vFreeze;\nvarying float vWX;\nvarying float vWY;\nvarying float vWZ;\nvarying float vFlowS;\nvarying vec2 vFlowDir;\nvarying vec3 vSurf;\n'
      // [sword] t' water handler's own tiny hash (mirror o' addSnow's csHash — separate
      // injection, separate program, so it can't borrow t' snow copy)
      + 'float wHash(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }\n'
      + shader.fragmentShader
      .replace('#include <color_fragment>',
        '#include <color_fragment>\n'
        + '  float ice = uFrozen * vFreeze;\n'
        // Water 3.0 (Fine/Ultra only — uFresnel=0 on Plain): crossing world-space wave facets,
        // emerald-turquoise coastal shallows -> rich sapphire deep sea, sand caustics & lapping shore foam
        + '  float wFacet = 0.0;\n'
        + '  if (uFresnel > 0.01) {\n'
        + '    float wA = sin(vWX * 0.58 + vWZ * 0.42 + uWaterTime * 1.15) * cos(vWX * 0.35 - vWZ * 0.54 + uWaterTime * 0.85);\n'
        + '    float wB = sin(vWX * 1.38 - vWZ * 1.08 - uWaterTime * 1.75) * cos(vWX * 0.88 + vWZ * 1.32 + uWaterTime * 1.35);\n'
        + '    wFacet = (wA * 0.62 + wB * 0.38) * (1.0 - ice);\n'
        + '    diffuseColor.rgb *= 1.0 + wFacet * 0.16;\n'
        + '    if (vSurf.x > 0.1) {\n'
        + '      float cShal = 1.0 - clamp(vSurf.x / 34.0, 0.0, 1.0);\n'
        + '      vec3 deepCol = vec3(0.11, 0.27, 0.44);\n'
        + '      vec3 shalCol = vec3(0.20, 0.54, 0.58);\n'
        + '      // animated shallow sand caustics web near beaches + clear luminous turquoise shoals\n'
        + '      float ca1 = abs(sin(vWX * 1.85 + sin(vWZ * 1.4 + uWaterTime * 1.3)) + cos(vWZ * 1.95 - uWaterTime * 1.1));\n'
        + '      float caust = smoothstep(1.30, 1.95, ca1) * smoothstep(22.0, 2.0, vSurf.x) * (1.0 - ice);\n'
        + '      vec3 seaCol = mix(deepCol, shalCol, pow(cShal, 0.85));\n'
        + '      diffuseColor.rgb = mix(diffuseColor.rgb, seaCol, 0.72 * (1.0 - ice));\n'
        + '      diffuseColor.rgb += vec3(0.16, 0.30, 0.28) * caust * (0.45 + 0.55 * uGlitter);\n'
        + '      // soft organic lapping foam right along the beach edge + faint offshore wave crests\n'
        + '      float lap = smoothstep(3.8, 0.3, vSurf.x) * smoothstep(0.12, 0.86, 0.5 + 0.5 * sin(vSurf.x * 2.2 - uWaterTime * 2.1 + wA * 2.0)) * (1.0 - ice);\n'
        + '      float crest = smoothstep(0.76, 0.94, wFacet) * smoothstep(6.0, 24.0, vSurf.x) * (1.0 - ice);\n'
        + '      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), clamp(lap * 0.58 + crest * 0.28, 0.0, 0.75));\n'
        + '    } else if (length(vFlowDir) > 0.02) {\n'
        + '      float fBank = clamp(length(vFlowDir), 0.0, 1.0);\n'
        + '      vec2 fDir = vFlowDir / max(fBank, 0.001);\n'
        + '      float fAlong = dot(vec2(vWX, vWZ), fDir);\n'
        + '      float fCross = dot(vec2(vWX, vWZ), vec2(-fDir.y, fDir.x));\n'
        + '      // Smooth continuous world-space downstream streamlines (zero block-edge seams!)\n'
        + '      float rRun1 = fAlong * 1.45 - uWaterTime * 4.4;\n'
        + '      float rRun2 = fAlong * 3.4 - uWaterTime * 7.2;\n'
        + '      float sLane1 = sin(fCross * 2.8 + sin(rRun1 * 0.45) * 1.3);\n'
        + '      float sLane2 = cos(fCross * 5.2 - sin(rRun2 * 0.45) * 1.0);\n'
        + '      float rRibbon = smoothstep(0.24, 0.94, 0.5 + 0.5 * sin(rRun1 + sLane1 * 1.5)) * smoothstep(0.15, 0.88, abs(sLane1));\n'
        + '      float rRipple = smoothstep(0.42, 0.96, 0.5 + 0.5 * sin(rRun2 + sLane2 * 1.6));\n'
        + '      float rEddy = (1.0 - fBank) * smoothstep(0.42, 0.94, 0.5 + 0.5 * sin(fAlong * 2.2 - uWaterTime * 3.0 + fCross * 3.8));\n'
        + '      vec3 rivMid = vec3(0.08, 0.36, 0.42);\n'
        + '      vec3 rivEdge = vec3(0.16, 0.46, 0.44);\n'
        + '      diffuseColor.rgb = mix(diffuseColor.rgb, mix(rivEdge, rivMid, fBank), (1.0 - ice) * 0.72);\n'
        + '      float flowFoam = clamp((rRibbon * 0.62 + rRipple * 0.36) * (0.35 + 0.65 * fBank) + rEddy * 0.48, 0.0, 0.86) * (1.0 - ice);\n'
        + '      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.97, 1.0), flowFoam * 0.74);\n'
        + '      diffuseColor.a = clamp(mix(0.60, 0.74, fBank) + flowFoam * 0.16, 0.56, 0.90);\n'
        + '    }\n'
        + '  }\n'
        // [D11] beck in spate: peat-brown moorland runoff (strictly on rivers, vSurf.z)
        + '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.23, 0.13), vSurf.z * uSpate * 0.52 * (1.0 - ice));\n'
        + '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.88, 0.95), ice);\n'
        // [21] gradual freeze-over subtle pale crystal crack veins
        + '  float iceCrack = smoothstep(0.92, 0.99, abs(sin(vWX * 2.1 + sin(vWZ * 1.7)) * cos(vWZ * 2.3 - sin(vWX * 1.3))));\n'
        + '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.98, 1.0), iceCrack * 0.45 * ice);\n'
        // [sword] THE SWORD OF THE SUN (replaces t' owd doubly-periodic sin×sin lattice —
        // t' uniform blob grid James binned). Glitter lives ONLY in a corridor frae t'
        // camera toward t' sun's azimuth: face t' sun ower t' sea an' a blade o' light
        // runs out to it; turn thi back an' max(0,dot) zeroes t' whole term — quiet water.
        // k blends 24 (narrow blazin' blade at a low sun) → 6 (broad soft pool at noon).
        + '  vec2 wGp = vec2(vWX, vWZ);\n'
        + '  wGp -= vFlowDir * dot(wGp, vFlowDir) * 0.5;\n'   // [D0] flow shear kept — beck glints stretch downstream
        + '  vec2 wView = vec2(vWX, vWZ) - uCamPos.xz;\n'
        + '  float wVL = max(length(wView), 1e-3);\n'          // guarded normalize (fragment under t' camera)
        + '  float wAlign = max(0.0, dot(wView / wVL, uSunAzim));\n'
        + '  float wCorr = pow(wAlign, mix(6.0, 24.0, uSunLow)) * (1.0 + uSunLow);\n'
        // cellular, APERIODIC sparkle inside t' corridor (t' addSnow sparkleCell idiom):
        + '  float wH = wHash(floor(wGp * 3.5));\n'
        + '  float wH2 = wHash(floor(wGp * 3.5) + 19.19);\n'
        + '  float wTw = 0.55 + 0.45 * sin(uWaterTime * (1.5 + wH2 * 2.5) + wH2 * 6.2831);\n'
        + '  float wG = step(1.0 - 0.42 * wCorr, wH) * wTw * (0.5 + 0.5 * wH);\n'
        + '  float wDist = smoothstep(5.0, 16.0, wVL);\n'
        + '  diffuseColor.rgb += wG * wCorr * wDist * uGlitter * (1.0 - ice);\n'
        + '  diffuseColor.rgb += wG * wCorr * wDist * uGlitter * (1.0 - ice) * (vSurf.z * uSpate * 0.65);\n'
        // [D0] travelling lace bands running downstream, strongest mid-channel;
        // 3×uFlowAmp keeps 'em subtle (max +0.15) an' Plain-safe (amp 0 → nowt)
        + '  float wBank = length(vFlowDir);\n'
        + '  float wLace = smoothstep(0.55, 0.95, 0.5 + 0.5 * sin(vFlowS * 2.2 - uWaterTime * 3.0)) * wBank;\n'
        + '  diffuseColor.rgb += wLace * uFlowAmp * 3.0 * (1.0 - ice);\n'
        // [D1] weirs alive: downward-scrolling aerated white-water streaks on vertical beck steps
        + '  if (vSurf.y > 0.01 && uFallAmp > 0.001) {\n'
        + '    float wSlide = fract(-vWY * 1.4 + uWaterTime * 2.4 + wHash(floor(vec2(vWX, vWZ))));\n'
        + '    float wWeir = vSurf.y * uFallAmp * (0.45 + 0.45 * wSlide) * (1.0 - ice);\n'
        + '    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 0.98), clamp(wWeir, 0.0, 0.9));\n'
        + '    diffuseColor.a = min(1.0, diffuseColor.a + wWeir * 0.18);\n'
        + '  }\n'
        // [D2] breaking shoreward surf crests near the beach (Whitby sands / bays)
        + '  if (vSurf.x > 0.1 && uSwellAmp > 0.001) {\n'
        + '    float s01 = clamp(vSurf.x / 96.0, 0.0, 1.0);\n'
        + '    float crest = smoothstep(0.68, 0.96, sin(vSurf.x * 0.55 - uWaterTime * 1.55));\n'
        + '    float shoal = smoothstep(0.28, 0.02, s01);\n'
        + '    float fizz = 0.55 + 0.45 * wHash(floor(vec2(vWX, vWZ) * 2.5 + uWaterTime * 0.4));\n'
        + '    float brk = crest * shoal * fizz * (0.45 + 0.55 * uSeaState) * (1.0 - ice);\n'
        + '    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 0.99), clamp(brk, 0.0, 0.85));\n'
        + '    diffuseColor.a = min(1.0, diffuseColor.a + brk * 0.18);\n'
        + '  }\n'
        // [D4] rain-rings: two half-period-offset cellular ripple layers prickling under rain
        + '  if (uRainRing > 0.01) {\n'
        + '    vec2 rc1 = vec2(vWX, vWZ) * 0.85;\n'
        + '    vec2 cid1 = floor(rc1); float rh1 = wHash(cid1);\n'
        + '    float lt1 = fract(uWaterTime * 0.72 + rh1);\n'
        + '    vec2 j1 = vec2(wHash(cid1 + 7.1), wHash(cid1 + 13.7)) * 0.36 - 0.18;\n'
        + '    float r1 = smoothstep(0.055, 0.0, abs(length(fract(rc1) - 0.5 - j1) - lt1 * 0.48)) * (1.0 - lt1);\n'
        + '    vec2 rc2 = vec2(vWX, vWZ) * 0.85 + vec2(0.5, 0.37);\n'
        + '    vec2 cid2 = floor(rc2); float rh2 = wHash(cid2 + 31.3);\n'
        + '    float lt2 = fract(uWaterTime * 0.72 + rh2 + 0.5);\n'
        + '    vec2 j2 = vec2(wHash(cid2 + 19.3), wHash(cid2 + 23.9)) * 0.36 - 0.18;\n'
        + '    float r2 = smoothstep(0.055, 0.0, abs(length(fract(rc2) - 0.5 - j2) - lt2 * 0.48)) * (1.0 - lt2);\n'
        + '    float seaChop = step(0.1, vSurf.x) * uSeaState * 0.7;\n'
        + '    diffuseColor.rgb += (r1 + r2) * 0.24 * uRainRing * (1.0 - ice) * (1.0 - seaChop);\n'
        + '  }')
      // [15] Fine-only fresnel: grazing-angle water reads glassy (alpha lift). Injected at
      // <opaque_fragment> (AFTER normal_fragment_begin) so it reads `normal` — the computed
      // fragment normal three always provides, flat OR smooth — NOT the raw `vNormal` varying,
      // which three strips under FLAT_SHADED an' some program variants (a live compile fail).
      // Matches t' wet-ground fresnel idiom; still writes diffuseColor.a before opaque uses it.
      .replace('#include <opaque_fragment>',
        '  float wFres = pow(1.0 - abs(dot(normalize(vViewPosition), normalize(normal))), 3.0);\n'
        + '  diffuseColor.a = min(1.0, diffuseColor.a + wFres * uFresnel);\n'
        + '  if (uFresnel > 0.01) {\n'
        + '    float isRiv = smoothstep(0.01, 0.08, length(vFlowDir));\n'
        + '    float wRefl = clamp((wFres * mix(0.72, 0.34, isRiv) + max(0.0, wFacet) * mix(0.22, 0.10, isRiv)) * (1.0 - ice), 0.0, mix(0.76, 0.38, isRiv));\n'
        + '    if (vSurf.x > 0.1) diffuseColor.a = clamp(mix(0.66, 0.90, clamp(vSurf.x / 18.0, 0.0, 1.0)) + wFres * 0.25, 0.62, 0.96);\n'
        + '    outgoingLight = mix(outgoingLight, uWetSky * 1.15 + vec3(0.03, 0.07, 0.12), wRefl);\n'
        + '  }\n'
        + '#include <opaque_fragment>')
      .replace('#include <fog_fragment>',
        '#include <fog_fragment>\n'
        + '  #ifdef USE_FOG\n'
        + '  if (uMistAmt > 0.001) {\n'
        + '    float vMist = uMistAmt * (1.0 - exp(-max(0.0, uMistY - vWY) * 0.16)) * smoothstep(48.0, 145.0, vFogDepth);\n'
        + '    gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistCol, clamp(vMist, 0.0, 0.24));\n'
        + '  }\n'
        + '  #endif');
  };
  // [sword]+[1] extends t' key so t' corridor + valley mist fork one fresh liquid program.
  mat.customProgramCacheKey = () => 'liquid-ice-water-sword-mist';
  return mat;
}

export function initMaterials() {
  const atlas = buildAtlas();
  materials = {
    opaque: addSnow(new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true }), 'snow-opaque'),
    cutout: addSnow(new THREE.MeshLambertMaterial({ map: getCutoutAtlas(), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }), 'snow-cutout-glint', true),
    liquid: addWater(new THREE.MeshLambertMaterial({
      map: atlas, vertexColors: true, transparent: true, opacity: 0.78,
      depthWrite: false, side: THREE.DoubleSide,
    })),
  };
  return atlas;
}
export function getMaterials() { return materials; }

// Face tables (threejs voxel convention): two triangles 0,1,2 / 2,1,3
const FACES = [
  { dir: [-1, 0, 0], corners: [[0, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 1, 1, 1, 1], [0, 0, 1, 1, 0]] },
  { dir: [1, 0, 0], corners: [[1, 1, 1, 0, 1], [1, 0, 1, 0, 0], [1, 1, 0, 1, 1], [1, 0, 0, 1, 0]] },
  { dir: [0, -1, 0], corners: [[1, 0, 1, 1, 0], [0, 0, 1, 0, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { dir: [0, 1, 0], corners: [[0, 1, 1, 1, 1], [1, 1, 1, 0, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]] },
  { dir: [0, 0, -1], corners: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [1, 1, 0, 0, 1], [0, 1, 0, 1, 1]] },
  { dir: [0, 0, 1], corners: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1]] },
];

const AO_LEVELS = [0.42, 0.62, 0.8, 1.0];
const FACE_LIGHT = [0.78, 0.78, 0.55, 1.0, 0.68, 0.68]; // directional baked shading

function faceTile(def, faceIdx, x, z) {
  if (faceIdx === 3) return def.tex.t;
  if (faceIdx === 2) return def.tex.b;
  // t' range shows a fire on one side
  if (def.sFront !== undefined && faceIdx === 5) return def.sFront;
  return def.tex.s;
}

// --- per-block top-face variation (S1c): hue jitter + dryness skew + UV rotation ---
// Only TOP faces (f===3) o' t' growing ground — grass tops, leaf canopies, peat
// moor-top — get a seeded brightness jitter, a slow dryness field (exposed tops
// strawier, dale floors lusher) and one o' four texture rotations, so t' moor
// stops reading as a grid of identical tiles. Building blocks (stone, brick,
// planks…) stay perfectly uniform. Mesh-time only, seeded frae WORLD x/z —
// deterministic, identical on both quality tiers, zero per-frame cost.
// TOP_VARY_AMP = 0 restores today's output exactly (identity tint, rotation 0).
export const TOP_VARY_AMP = 1;
const VARIED_TOP_TILES = new Set([
  TILE.GRASS_TOP, TILE.LEAVES, TILE.MONKEY_LEAVES, TILE.ORCHARD_LEAVES, TILE.PEAT,
]);

// [D6] puddle soak-bias by top-tile family: how readily a flat patch of that ground
// holds standing water. Loose/absorbent-but-poorly-drained ground (gravel yards,
// packed dirt lanes, peat hags) pools soonest; dressed stone/cobble a touch less;
// grass drinks it in; free-draining beach sand barely at all. Keyed on def.tex.t
// (t' top tile faceTile returns for f===3). Unlisted tiles take t' default 0.5.
// SOAK_DEFAULT + this table are t' only tuning dials for how eagerly ground puddles.
export const SOAK_DEFAULT = 0.5;
const SOAK_BIAS = new Map([
  [TILE.GRAVEL, 0.85], [TILE.DIRT, 0.85], [TILE.PEAT, 0.85], [TILE.BOG, 0.85],
  [TILE.STONE, 0.7], [TILE.COBBLE, 0.7], [TILE.STONEBRICK, 0.7], [TILE.SLATE, 0.7],
  [TILE.GRASS_TOP, 0.45],
  [TILE.SAND, 0.1],
]);
export function soakBias(tile) { const b = SOAK_BIAS.get(tile); return b === undefined ? SOAK_DEFAULT : b; }
// t' four rotations o' t' corner UV frame (u,v within t' tile rect)
const UV_ROT = [
  (u, v) => [u, v],
  (u, v) => [v, 1 - u],
  (u, v) => [1 - u, 1 - v],
  (u, v) => [1 - v, u],
];
// Pure + exported so a verify script can assert variation at amp 1 and exact
// identity at amp 0 without building a chunk.
export function topFaceVariation(wx, wz, amp = TOP_VARY_AMP) {
  if (!amp) return { r: 1, g: 1, b: 1, rot: 0 };
  const j = 1 + amp * (0.92 + hash2i(wx, wz, 7) * 0.16 - 1); // brightness jitter, 0.92..1.08 at amp 1
  const dry = noise2(wx * 0.02, wz * 0.02, 9);               // slow dryness field in [-1,1]
  const skew = amp * 0.04 * dry;                             // dry -> +red/-blue (strawy); wet -> t' reverse (lush)
  return { r: j * (1 + skew), g: j, b: j * (1 - skew), rot: (hash2i(wx, wz, 8) * 4) | 0 };
}

class GeoBuilder {
  constructor() { this.pos = []; this.norm = []; this.uv = []; this.col = []; this.exp = []; this.frz = []; this.top = []; this.flow = []; this.surf = []; this.gli = []; this.hasGlint = false; this.wet = []; this.hasWet = false; this.sway = []; this.hasSway = false; this.lamp = []; this.hasLamp = false; this.idx = []; this.n = 0; }
  // tops: per-corner aTop floats (liquid only); flow: per-quad [fx, fz, s] aFlow vec3
  // (liquid only). Solid/cutout passes never push 'em, so build() skips t' attributes
  // an' t' big opaque geometry carries nowt extra.
  // glint: per-quad aGlint float ([16] foam = 1). T' builder never wrote aGlint afore
  // — chunk cutout geometry leant on t' disabled-attribute default (0), only
  // floraLayer set it — so t' attribute is baked ONLY when a quad carries a non-zero
  // value; every other geometry stays byte-identical wi' t' default-0 behaviour.
  // wet: per-quad aWet float ([D6] packed hollowCount + soakBias, solid tops only). Same
  // bake-only-when-nonzero idiom as glint — non-top faces an' cutout geometry keep t'
  // disabled-attribute default (0), so t' puddle branch collapses there.
  // sway: [10] PER-CORNER aSway — when truthy, t' TWO top corners (c[4]===1) bake 1, t' two
  // rooted bottom corners bake 0, so t' plant hinges at its base an' t' top waves. Same
  // bake-only-when-nonzero idiom: solid/structural/foam quads pass 0 → attribute omitted →
  // GLSL disabled-attribute default 0 → torches, signs an' ground stay perfectly rigid.
  quad(corners, normal, uvRect, aos, light, exp = 1, frz = 0, tint = null, tops = null, flow = null, glint = 0, wet = 0, sway = 0, lamp = 0, surf = null) {
    const [u0, v0, u1, v1] = uvRect;
    for (const c of corners) {
      this.pos.push(c[0], c[1], c[2]);
      this.norm.push(normal[0], normal[1], normal[2]);
      this.uv.push(u0 + (u1 - u0) * c[3], v0 + (v1 - v0) * c[4]);
      this.exp.push(exp);
      this.sway.push(sway ? c[4] : 0);   // per-corner: top verts (v==1) sway, rooted base stays put
    }
    if (sway) this.hasSway = true;
    this.frz.push(frz, frz, frz, frz);
    this.gli.push(glint, glint, glint, glint);
    if (glint) this.hasGlint = true;
    this.wet.push(wet, wet, wet, wet);
    if (wet) this.hasWet = true;
    this.lamp.push(lamp, lamp, lamp, lamp);
    if (lamp > 0) this.hasLamp = true;
    if (tops) this.top.push(tops[0], tops[1], tops[2], tops[3]);
    if (flow) for (let i = 0; i < 4; i++) this.flow.push(flow[0], flow[1], flow[2]);
    if (surf) for (let i = 0; i < 4; i++) this.surf.push(surf[0], surf[1], surf[2]);
    for (let i = 0; i < 4; i++) {
      const b = AO_LEVELS[aos[i]] * light;
      if (tint) this.col.push(b * tint.r, b * tint.g, b * tint.b);
      else this.col.push(b, b, b);
    }
    // flip quad to avoid AO anisotropy artefacts
    if (aos[0] + aos[3] > aos[1] + aos[2]) {
      this.idx.push(this.n, this.n + 1, this.n + 2, this.n + 2, this.n + 1, this.n + 3);
    } else {
      this.idx.push(this.n + 1, this.n + 3, this.n, this.n, this.n + 3, this.n + 2);
    }
    this.n += 4;
  }
  build(material) {
    if (this.n === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSnowExp', new THREE.Float32BufferAttribute(this.exp, 1));
    g.setAttribute('aFreeze', new THREE.Float32BufferAttribute(this.frz, 1));
    if (this.top.length) g.setAttribute('aTop', new THREE.Float32BufferAttribute(this.top, 1));
    if (this.flow.length) g.setAttribute('aFlow', new THREE.Float32BufferAttribute(this.flow, 3));
    if (this.surf.length) g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.surf, 3));
    if (this.hasGlint) g.setAttribute('aGlint', new THREE.Float32BufferAttribute(this.gli, 1));
    if (this.hasWet) g.setAttribute('aWet', new THREE.Float32BufferAttribute(this.wet, 1));
    if (this.hasSway) g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 1));
    if (this.hasLamp) g.setAttribute('aLamp', new THREE.Float32BufferAttribute(this.lamp, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

export function buildChunkMeshes(world, chunk) {
  const { cx, cz, data } = chunk;
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const solid = new GeoBuilder();
  const cutout = new GeoBuilder();
  const liquid = new GeoBuilder();

  // Per-column sky-exposure: highest opaque block y, used to gate snow to exterior surfaces.
  const skyTop = new Int16Array(CHUNK * CHUNK).fill(-1);
  for (let lz = 0; lz < CHUNK; lz++) for (let lx = 0; lx < CHUNK; lx++) {
    for (let y = HEIGHT - 1; y >= 0; y--) {
      if (isOpaque(data[lx + lz * CHUNK + y * CHUNK * CHUNK])) { skyTop[lx + lz * CHUNK] = y; break; }
    }
  }
  const exposedAt = (lx, y, lz) => (y >= skyTop[lx + lz * CHUNK] ? 1 : 0);

  // Pre-fetch 3x3 neighbour chunk Uint8Arrays once so border/AO lookups never allocate string keys.
  const nbrData = new Array(9).fill(null);
  nbrData[4] = data;
  const hasChunkAt = typeof world.chunkAt === 'function';
  if (hasChunkAt) {
    for (let dcz = -1; dcz <= 1; dcz++) {
      for (let dcx = -1; dcx <= 1; dcx++) {
        if (dcx === 0 && dcz === 0) continue;
        const nc = world.chunkAt(cx + dcx, cz + dcz);
        if (nc && nc.data) nbrData[(dcx + 1) + (dcz + 1) * 3] = nc.data;
      }
    }
  }

  const get = (x, y, z) => {
    if (y < 0) return B.BEDROCK;
    if (y >= HEIGHT) return B.AIR;
    if ((x | z) >= 0 && x < CHUNK && z < CHUNK) {
      return data[x + (z << 4) + (y << 8)];
    }
    if (hasChunkAt) {
      const dcx = x < 0 ? -1 : x >= CHUNK ? 1 : 0;
      const dcz = z < 0 ? -1 : z >= CHUNK ? 1 : 0;
      const nd = nbrData[(dcx + 1) + (dcz + 1) * 3];
      if (nd) return nd[(x & 15) + ((z & 15) << 4) + (y << 8)];
    }
    return world.getBlock(x0 + x, y, z0 + z);
  };
  const occludes = (x, y, z) => isOpaque(get(x, y, z));

  // [6] Baked lamp light BFS: scan this chunk + 7-block border across 3x3 neighbour chunks
  // for TORCH / LANTERN / SAFETY_LAMP / RANGE emitters, cap at LAMP_EMITTER_CAP (24),
  // flood-fill through non-opaque cells in reusable module-level scratch buffers.
  let hasLampField = false;
  {
    const emitters = [];
    // Fast interior scan directly on chunk.data (skipping AIR=0 immediately)
    for (let i = 0; i < data.length; i++) {
      const id = data[i];
      if (id === 0) continue;
      if (id === B.LANTERN || id === B.TORCH || id === B.SAFETY_LAMP || id === B.RANGE) {
        const y = i >> 8, lz = (i >> 4) & 15, lx = i & 15;
        emitters.push([lx, y, lz, id === B.RANGE ? LAMP_RADIUS - 1 : LAMP_RADIUS]);
      }
    }
    // 3x3 neighbour border strips (up to LAMP_RADIUS blocks outside this chunk)
    if (hasChunkAt) {
      for (let dcz = -1; dcz <= 1; dcz++) {
        for (let dcx = -1; dcx <= 1; dcx++) {
          if (dcx === 0 && dcz === 0) continue;
          const nd = nbrData[(dcx + 1) + (dcz + 1) * 3];
          if (!nd) continue;
          const nx0 = dcx === -1 ? CHUNK - LAMP_PAD : 0;
          const nx1 = dcx === 1 ? LAMP_PAD - 1 : CHUNK - 1;
          const nz0 = dcz === -1 ? CHUNK - LAMP_PAD : 0;
          const nz1 = dcz === 1 ? LAMP_PAD - 1 : CHUNK - 1;
          const bxOff = dcx * CHUNK, bzOff = dcz * CHUNK;
          for (let y = 0; y < HEIGHT; y++) {
            const yOff = y << 8;
            for (let lz = nz0; lz <= nz1; lz++) {
              const row = yOff + (lz << 4);
              for (let lx = nx0; lx <= nx1; lx++) {
                const id = nd[row + lx];
                if (id === 0) continue;
                if (id === B.LANTERN || id === B.TORCH || id === B.SAFETY_LAMP || id === B.RANGE) {
                  emitters.push([bxOff + lx, y, bzOff + lz, id === B.RANGE ? LAMP_RADIUS - 1 : LAMP_RADIUS]);
                }
              }
            }
          }
        }
      }
    }
    if (emitters.length > 0) {
      hasLampField = true;
      _lampGrid.fill(0);
      if (emitters.length > LAMP_EMITTER_CAP) {
        // Deterministic closest-to-chunk-center priority so dense festival chunks stay bounded
        emitters.sort((a, b) =>
          (Math.abs(a[0] - 8) + Math.abs(a[2] - 8)) - (Math.abs(b[0] - 8) + Math.abs(b[2] - 8))
        );
        emitters.length = LAMP_EMITTER_CAP;
      }
      let qh = 0, qt = 0;
      for (let i = 0; i < emitters.length; i++) {
        const [ex, ey, ez, lev] = emitters[i];
        const gx = ex + LAMP_PAD, gz = ez + LAMP_PAD;
        const idx = _lampIdx(gx, ey, gz);
        if (lev > _lampGrid[idx]) {
          _lampGrid[idx] = lev;
          _lampQueue[qt++] = idx;
        }
      }
      const strideZ = LAMP_W, strideY = LAMP_W * LAMP_W;
      while (qh < qt) {
        const idx = _lampQueue[qh++];
        const cur = _lampGrid[idx];
        if (cur <= 1) continue;
        const nxt = cur - 1;
        const y = (idx / strideY) | 0;
        const rem = idx - y * strideY;
        const gz = (rem / strideZ) | 0;
        const gx = rem - gz * strideZ;
        const lx = gx - LAMP_PAD, lz = gz - LAMP_PAD;
        // 6-connected propagation through non-opaque cells
        if (gx + 1 < LAMP_W) {
          const ni = idx + 1;
          if (_lampGrid[ni] < nxt && !occludes(lx + 1, y, lz)) { _lampGrid[ni] = nxt; _lampQueue[qt++] = ni; }
        }
        if (gx > 0) {
          const ni = idx - 1;
          if (_lampGrid[ni] < nxt && !occludes(lx - 1, y, lz)) { _lampGrid[ni] = nxt; _lampQueue[qt++] = ni; }
        }
        if (gz + 1 < LAMP_W) {
          const ni = idx + strideZ;
          if (_lampGrid[ni] < nxt && !occludes(lx, y, lz + 1)) { _lampGrid[ni] = nxt; _lampQueue[qt++] = ni; }
        }
        if (gz > 0) {
          const ni = idx - strideZ;
          if (_lampGrid[ni] < nxt && !occludes(lx, y, lz - 1)) { _lampGrid[ni] = nxt; _lampQueue[qt++] = ni; }
        }
        if (y + 1 < HEIGHT) {
          const ni = idx + strideY;
          if (_lampGrid[ni] < nxt && !occludes(lx, y + 1, lz)) { _lampGrid[ni] = nxt; _lampQueue[qt++] = ni; }
        }
        if (y > 0) {
          const ni = idx - strideY;
          if (_lampGrid[ni] < nxt && !occludes(lx, y - 1, lz)) { _lampGrid[ni] = nxt; _lampQueue[qt++] = ni; }
        }
      }
    }
  }
  const lampAt = (lx, y, lz) => {
    if (!hasLampField || y < 0 || y >= HEIGHT) return 0;
    const gx = lx + LAMP_PAD, gz = lz + LAMP_PAD;
    if (gx < 0 || gx >= LAMP_W || gz < 0 || gz >= LAMP_W) return 0;
    return _lampGrid[_lampIdx(gx, y, gz)] / LAMP_RADIUS;
  };

  // [D0] per-COLUMN river flow, memoised (t' y-loop is outermost, so each water column
  // is visited many times). Moors world only — t' stylised geo has no riverFlow (t'
  // worldgen.js typeof idiom), so t' attribute zero-fills an' behaviour collapses to [15].
  const geo = world.gen.geo;
  const flowMemo = new Map();
  const flowAt = (lx, lz) => {
    const k = lx + lz * CHUNK;
    let f = flowMemo.get(k);
    if (f === undefined) {
      const rf = (typeof geo.riverFlow === 'function') ? geo.riverFlow(x0 + lx, z0 + lz) : null;
      f = rf ? [rf.tx * rf.bank, rf.tz * rf.bank, rf.s % FLOW_WRAP] : FLOW_ZERO;
      flowMemo.set(k, f);
    }
    return f;
  };

  // [16] per-COLUMN water depth tint, memoised like flowAt (keyed on t' surface y an'
  // all, so a rare second liquid run higher up t' same column recomputes honestly).
  // Scan stays inside t' column — t' get() closure never leaves this chunk's data.
  const depthMemo = new Map();
  const depthTintAt = (lx, y, lz) => {
    const k = lx + lz * CHUNK;
    let m = depthMemo.get(k);
    if (m === undefined || m.y !== y) {
      let d = 1;
      while (d < 8 && isLiquid(get(lx, y - d, lz))) d++;
      const t = waterDepthTint(d);
      m = { y, tint: t === 1 ? null : { r: t, g: t, b: t } };
      depthMemo.set(k, m);
    }
    return m.tint;
  };
  const foamUV = tileUV(TILE.FOAM);
  let foamN = 0; // [16] foam quads this chunk, capped at FOAM_CAP

  // Reusable scratch buffers for the inner solid-face loop (zero per-face array allocations)
  const _aos = [0, 0, 0, 0];
  const _quadPts = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  const _liqPts = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  const _liqTop = [0, 0, 0, 0];
  const _liqMeta = [0, 0, 0];
  const _fullAo = [3, 3, 3, 3];

  for (let y = 0; y < HEIGHT; y++) {
    const yOff = y << 8;
    for (let lz = 0; lz < CHUNK; lz++) {
      const row = yOff + (lz << 4);
      for (let lx = 0; lx < CHUNK; lx++) {
        const id = data[row + lx];
        if (id === B.AIR) continue;
        const def = BLOCKS[id];

        if (def.model) {
          // Tables, chairs and food: a few small boxes that may join up with the block beside them.
          const cl = hasLampField ? lampAt(lx, y, lz) : 0;
          modelQuads(id, def.model, (dx, dz) => get(lx + dx, y, lz + dz), (f, corners) => {
            for (const c of corners) { c[0] += lx; c[1] += y; c[2] += lz; }
            cutout.quad(corners, FACES[f].dir, tileUV(def.tex.s), _fullAo, FACE_LIGHT[f], 0, 0, null, null, null, 0, 0, 0, cl);
          });
          continue;
        }

        if (isCutout(id)) {
          const uvr = tileUV(def.tex.t);
          const [u0, v0, u1, v1] = uvr;
          if (def.doorOpen) {
            // Swung-open wooden cottage door: tucked against its wall jamb so double doors
            // swing open cleanly to opposite sides, leaving a wide 2-block doorway!
            const cl = hasLampField ? lampAt(lx, y, lz) : 0;
            const sxm = isOpaque(get(lx - 1, y, lz)), sxp = isOpaque(get(lx + 1, y, lz));
            const szm = isOpaque(get(lx, y, lz - 1)), szp = isOpaque(get(lx, y, lz + 1));
            const alongX = (sxm || sxp) && !(szm && szp);
            const exp = exposedAt(lx, y, lz);
            let q;
            if (alongX) {
              const ox = (!sxm && sxp) ? 0.92 : 0.08;
              q = [[lx + ox, y, lz, 0, 0], [lx + ox, y, lz + 1, 1, 0], [lx + ox, y + 1, lz, 0, 1], [lx + ox, y + 1, lz + 1, 1, 1]];
            } else {
              const oz = (!szm && szp) ? 0.92 : 0.08;
              q = [[lx, y, lz + oz, 0, 0], [lx + 1, y, lz + oz, 1, 0], [lx, y + 1, lz + oz, 0, 1], [lx + 1, y + 1, lz + oz, 1, 1]];
            }
            cutout.quad(q, [0, 1, 0], [u0, v0, u1, v1], [3, 3, 3, 3], 0.92, exp, 0, null, null, null, 0, 0, 0, cl);
          } else if (def.plate) {
            // Free Play pressure plate: a thin inset slab lying on the block below.
            const cl = hasLampField ? lampAt(lx, y, lz) : 0;
            const a = 0.0625, b = 0.9375, h = 0.125;
            for (let f = 0; f < FACES.length; f++) {
              if (f === 2) continue; // underside is never seen
              const { dir, corners } = FACES[f];
              cutout.quad(corners.map(c => [lx + (c[0] ? b : a), y + (c[1] ? h : 0), lz + (c[2] ? b : a), c[3], c[4]]),
                dir, uvr, _fullAo, FACE_LIGHT[f], 0, 0, null, null, null, 0, 0, 0, cl);
            }
          } else if (id === B.TORCH || id === B.SIGNPOST || id === B.HOME_FLAG) {
            // structural cutouts stay centred + upright (a torch/signpost/flag shouldn't lean)
            const cl = hasLampField ? lampAt(lx, y, lz) : 0;
            for (const [ax, az, bx, bz] of [[0.15, 0.15, 0.85, 0.85], [0.85, 0.15, 0.15, 0.85]]) {
              cutout.quad(
                [[lx + ax, y, lz + az, 0, 0], [lx + bx, y, lz + bz, 1, 0],
                 [lx + ax, y + 1, lz + az, 0, 1], [lx + bx, y + 1, lz + bz, 1, 1]],
                [0, 1, 0], [u0, v0, u1, v1], [3, 3, 3, 3], 0.95, exposedAt(lx, y, lz),
                0, null, null, null, 0, 0, 0, cl
              );
            }
          } else {
            // plant flora: deterministic per-block yaw + jitter + scale so heather, gorse,
            // ferns etc. read natural rather than a regular grid of identical crosses
            const wx = x0 + lx, wz = z0 + lz;
            const a = hash2i(wx, wz, 1) * Math.PI * 2;
            const cxj = 0.5 + (hash2i(wx, wz, 2) - 0.5) * 0.2;
            const czj = 0.5 + (hash2i(wx, wz, 3) - 0.5) * 0.2;
            const rad = 0.34 + hash2i(wx, wz, 4) * 0.14;   // 0.34..0.48 half-width
            const ht = 0.85 + hash2i(wx, wz, 5) * 0.35;    // 0.85..1.20 height
            const cA = Math.cos(a) * rad, sA = Math.sin(a) * rad;
            const cl = hasLampField ? lampAt(lx, y, lz) : 0;
            for (const [dx, dz] of [[cA, sA], [-sA, cA]]) {
              // [10] sway=1 (top corners hinge in t' wind) + [D8] glint=0.4 (t' dew channel:
              // step(0.75) fails so t' always-on forage beacon stays off, but t' dew term
              // fires) — so every heather/gorse/fern/bracken clump waves AND glistens after rain.
              cutout.quad(
                [[lx + cxj - dx, y, lz + czj - dz, 0, 0], [lx + cxj + dx, y, lz + czj + dz, 1, 0],
                 [lx + cxj - dx, y + ht, lz + czj - dz, 0, 1], [lx + cxj + dx, y + ht, lz + czj + dz, 1, 1]],
                [0, 1, 0], [u0, v0, u1, v1], [3, 3, 3, 3], 0.95, exposedAt(lx, y, lz),
                0, null, null, null, 0.4, 0, 1, cl
              );
            }
          }
          continue;
        }

        if (isLiquid(id)) {
          const uvr = tileUV(def.tex.t);
          const drop = 0.12;
          const flow = flowAt(lx, lz);
          const lwx = x0 + lx, lwz = z0 + lz;
          const ct = geo.coastT(lwx, lwz);
          const isRiv = (id === B.WATER && (y > WATER_LEVEL || (flow[0] !== 0 || flow[1] !== 0))) ? 1 : 0;
          const sDist = (id === B.WATER && y === WATER_LEVEL && ct > 0 && !isRiv && typeof geo.shoreDist === 'function')
            ? geo.shoreDist(lwx, lwz) : 0;
          const hasRivWL = typeof geo.riverWaterLevel === 'function';
          for (let f = 0; f < FACES.length; f++) {
            const { dir, corners } = FACES[f];
            const nb = get(lx + dir[0], y + dir[1], lz + dir[2]);
            if (nb === id || isOpaque(nb)) continue;
            if (isLiquid(nb)) continue;
            const cs = corners.map(c => {
              const yy = (c[1] === 1) ? y + 1 - drop : y;
              return [lx + c[0], yy, lz + c[2], c[3], c[4]];
            });
            const frz = freezableWater(id, ct, B) ? 1 : 0;
            // [D1] weir drop: side face on a river column where neighbour's river surface sits lower
            let weirDrop = 0;
            if (isRiv && dir[1] === 0 && hasRivWL) {
              const wlHere = geo.riverWaterLevel(lwx, lwz);
              const wlNb = geo.riverWaterLevel(lwx + dir[0], lwz + dir[2]);
              if (wlHere != null && wlNb != null && wlHere > wlNb) {
                weirDrop = Math.min(wlHere - wlNb, 3) / 3;
              } else if (wlHere != null && wlNb == null && y > WATER_LEVEL && nb === B.AIR) {
                weirDrop = 0.45;
              }
            }
            // [16] TOP faces only: depth tint (null at depth 1 = today's colour), an'
            // t' foam fringe where sea-level WATER meets solid SAND/GRAVEL abeam, plus [D1]
            // plunge-pool foam collar where an adjoining river column stands higher.
            let tint = null;
            if (f === 3) {
              tint = depthTintAt(lx, y, lz);
              if (id === B.WATER && foamN < FOAM_CAP) {
                let needFoam = false;
                if (y === WATER_LEVEL) {
                  const e = get(lx + 1, y, lz), w = get(lx - 1, y, lz),
                        s = get(lx, y, lz + 1), n = get(lx, y, lz - 1);
                  if (e === B.SAND || e === B.GRAVEL || w === B.SAND || w === B.GRAVEL
                    || s === B.SAND || s === B.GRAVEL || n === B.SAND || n === B.GRAVEL) needFoam = true;
                } else if (isRiv && hasRivWL) {
                  const wlHere = geo.riverWaterLevel(lwx, lwz);
                  if (wlHere != null) {
                    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                      const wlNb = geo.riverWaterLevel(lwx + dx, lwz + dz);
                      if (wlNb != null && wlNb > wlHere) { needFoam = true; break; }
                    }
                  }
                }
                if (needFoam) {
                  foamN++;
                  // 0.01 ABOVE t' surface, into t' CUTOUT builder (depth-writing, drawn
                  // afore t' translucent water); aGlint = 1 rides t' compiled glint
                  // shimmer for free. exp 0: t' snow wash leaves foam be.
                  const fy = y + 1 - drop + 0.01;
                  cutout.quad(
                    [[lx, fy, lz + 1, 1, 1], [lx + 1, fy, lz + 1, 0, 1],
                     [lx, fy, lz, 1, 0], [lx + 1, fy, lz, 0, 0]],
                    [0, 1, 0], foamUV, [3, 3, 3, 3], 1.0, 0, 0, null, null, null, 1);
                }
              }
            }
            // aTop = 1 exactly where t' 0.12 top-drop applied (c[1] === 1) — INCLUDING
            // side-face top edges, so edges ripple wi' t' surface an' no cracks open
            liquid.quad(cs, dir, uvr, [3, 3, 3, 3], FACE_LIGHT[f], 1, frz,
              tint, corners.map(c => c[1]), flow, 0, 0, 0, 0, [sDist, weirDrop, isRiv]);
          }
          continue;
        }

        // solid block faces
        const swx = x0 + lx, swz = z0 + lz; // WORLD coords, so t' pattern doesn't repeat per chunk
        const clear = isClear(id); // glass: cutout pass, and no panes between two joined glass blocks
        for (let f = 0; f < FACES.length; f++) {
          const { dir, corners } = FACES[f];
          const nx = lx + dir[0], ny = y + dir[1], nz = lz + dir[2];
          const nb = get(nx, ny, nz);
          if (isOpaque(nb) || (clear && nb === id)) continue;
          const uvr = tileUV(faceTile(def, f, swx, swz));
          // per-vertex AO (scalar math, zero heap allocations)
          const axis = dir[0] !== 0 ? 0 : dir[1] !== 0 ? 1 : 2;
          const t1 = axis === 0 ? 1 : 0;
          const t2 = axis === 2 ? 1 : 2;
          for (let ci = 0; ci < 4; ci++) {
            const c = corners[ci];
            const s1o = c[t1] === 1 ? 1 : -1;
            const s2o = c[t2] === 1 ? 1 : -1;
            let p1x = nx, p1y = ny, p1z = nz;
            if (t1 === 0) p1x += s1o; else if (t1 === 1) p1y += s1o; else p1z += s1o;
            let p2x = nx, p2y = ny, p2z = nz;
            if (t2 === 0) p2x += s2o; else if (t2 === 1) p2y += s2o; else p2z += s2o;
            let pcx = p1x, pcy = p1y, pcz = p1z;
            if (t2 === 0) pcx += s2o; else if (t2 === 1) pcy += s2o; else pcz += s2o;
            const s1 = occludes(p1x, p1y, p1z) ? 1 : 0;
            const s2 = occludes(p2x, p2y, p2z) ? 1 : 0;
            const co = occludes(pcx, pcy, pcz) ? 1 : 0;
            _aos[ci] = s1 && s2 ? 0 : 3 - (s1 + s2 + co);
          }
          // per-block variation on growing tops only (S1c) — identity when amp is 0
          let tint = null, rot = 0, aWet = 0;
          if (f === 3) {
            if (VARIED_TOP_TILES.has(def.tex.t)) {
              tint = topFaceVariation(swx, swz);
              rot = tint.rot;
            }
            // [D6] puddle bake: hollowCount = how many o' t' 4 horizontal neighbours
            // carry an opaque block one course UP (walls/lips round this patch — a
            // genuine dip). Four extra occludes() beside t' AO scan already here (cheap).
            // Pack aWet = hollowCount (int, 0-4) + soakBias (fraction, tile family). A pit
            // t' player digs bakes hol>0 next remesh, so it collects a puddle next rain.
            let hol = 0;
            if (occludes(lx + 1, y + 1, lz)) hol++;
            if (occludes(lx - 1, y + 1, lz)) hol++;
            if (occludes(lx, y + 1, lz + 1)) hol++;
            if (occludes(lx, y + 1, lz - 1)) hol++;
            aWet = hol + soakBias(faceTile(def, 3, swx, swz));
          }
          const aLamp = hasLampField
            ? Math.max(lampAt(nx, ny, nz), lampEmission(id) > 0 ? lampAt(lx, y, lz) : 0)
            : 0;
          for (let ci = 0; ci < 4; ci++) {
            const c = corners[ci], qp = _quadPts[ci];
            const u = c[3], v = c[4];
            qp[0] = lx + c[0]; qp[1] = y + c[1]; qp[2] = lz + c[2];
            if (rot === 0) { qp[3] = u; qp[4] = v; }
            else if (rot === 1) { qp[3] = v; qp[4] = 1 - u; }
            else if (rot === 2) { qp[3] = 1 - u; qp[4] = 1 - v; }
            else { qp[3] = 1 - v; qp[4] = u; }
          }
          (clear ? cutout : solid).quad(_quadPts, dir, uvr, _aos, FACE_LIGHT[f], f === 3 ? exposedAt(lx, y, lz) : 0, 0, tint, null, null, 0, clear ? 0 : aWet, 0, aLamp);
        }
      }
    }
  }

  const meshes = [];
  const ms = solid.build(materials.opaque);
  const mc = cutout.build(materials.cutout);
  const ml = liquid.build(materials.liquid);
  for (const m of [ms, mc, ml]) {
    if (!m) continue;
    m.position.set(x0, 0, z0);
    meshes.push(m);
  }
  if (ml) ml.renderOrder = 2;
  return meshes;
}

export function disposeChunkMeshes(scene, meshes) {
  for (const m of meshes) {
    scene.remove(m);
    m.geometry.dispose();
  }
}
