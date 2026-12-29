// Centralized per-frame atmosphere, natural aerial-perspective haze, meshed-ring horizon blending,
// unified overlay view clipping, water/foliage shaders, and underwater camera submersion fog.
// Shared across ALL Moorstead worlds (1900, c. 900 AD Viking Age, Title Preview, and Free Play).
import * as THREE from 'three';
import { B, CHUNK, WATER_LEVEL } from './defs.js';
import { moonPhase } from './sky.js';
import { HORIZON_SPAN, horizonInnerRadius } from './horizon.js';
import {
  setCamPos, setWaterTime, setFlowAmp, setRippleAmp, setFallAmp,
  setFresnel, setGlitter, setLampGlow, setSwayAmp, setGlintTime, setSunAzim,
  setSunLow, setSheen, setWetSky, setValleyMist, setCloudTime, setCloudShadow,
} from './mesher.js';

// Natural North York Moors daytime aerial-perspective blue-grey (prevents bleached white tree silhouettes)
const AERIAL_HAZE_FINE = new THREE.Color(0x7ea4c2);
const _mistScratch = new THREE.Color();

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
};

// Compute the largest contiguous Chebyshev chunk ring around (px, pz) that has finished meshing.
// Used by HorizonSkirt & atmosphere across every world so distant skirts never float over unmeshed gaps.
export function computeMeshedRing(world, px, pz) {
  if (!world) return 0;
  const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
  const maxR = world.renderDist || 4;
  let meshedRing = 0;
  for (let ring = 0; ring <= maxR; ring++) {
    let full = true;
    for (let dx = -ring; dx <= ring && full; dx++) {
      for (let dz = -ring; dz <= ring && full; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const c = world.chunkAt(pcx + dx, pcz + dz);
        if (!c || !c.meshes || (Array.isArray(c.meshes) && c.meshes.length === 0)) full = false;
      }
    }
    if (full) meshedRing = ring;
    else break;
  }
  return meshedRing;
}

export function meshedRadiusFromRing(ring) {
  return (ring + 0.5) * CHUNK;
}

// Single visibility-horizon rule for ALL world overlays (rails, roads, trains, village/V3 props, NPCs).
// Requires the column's chunk to actually be meshed (not merely generated in the outer border ring)
// AND within the symmetric render radius around the viewer so rails never poke past terrain/trees.
export function isWithinMeshedView(world, x, z, viewerPos = null, padBlocks = 8) {
  if (!world) return false;
  const liveMeshing = typeof world.isMeshed === 'function' && (world.meshedCount == null || world.meshedCount > 0);
  const ready = liveMeshing
    ? world.isMeshed(x, z)
    : (typeof world.isLoaded === 'function' ? world.isLoaded(x, z) : true);
  if (!ready) return false;
  if (viewerPos && world.renderDist) {
    const maxR = world.renderDist * CHUNK + padBlocks;
    if (Math.max(Math.abs(x - viewerPos.x), Math.abs(z - viewerPos.z)) > maxR) return false;
  }
  return true;
}

// Pure, headless-testable atmospheric haze curve shared by 1900, Viking, and Free Play.
// - On Fine/Ultra with HorizonSkirt active: stretches fog smoothly across both the voxel world AND
//   the far-moor LOD hills (keeping middle-distance trees natural & crisp, dissolving hills smoothly
//   inside HorizonSkirt's outer rim instead of slamming a harsh white wall at 58..98m or 28m).
// - On Plain (no HorizonSkirt) or during thick fog / Great Fog / dread: stays strictly inside the
//   meshed frontier or tightens dramatically for local weather.
export function computeAtmosphereRange({
  fogFar = 98,
  moorFog = 0,
  dread = 0,
  weather = 'clear',
  meshedRadius = null,
  renderDist = 7,
  ultra = false,
  fine = true,
  hasHorizon = true,
  grey = 0,
  dayness = 1,
  golden = 0,
}) {
  const gf = clamp01(moorFog || 0);
  const dr = clamp01(dread || 0);
  const innerR = horizonInnerRadius(renderDist, meshedRadius);
  const horizonOuter = innerR + HORIZON_SPAN;

  // Tight close-weather fallback ONLY when HorizonSkirt is absent (never turns mobile into a 36m grey fog wall!)
  const meshedCap = meshedRadius != null ? Math.max(36, meshedRadius - 6) : Math.max(36, renderDist * CHUNK - 6);
  const plainFar = !hasHorizon ? Math.min(fogFar, meshedCap) : fogFar;
  const plainBand = (10 + plainFar * 0.18) * (1 - gf) + Math.max(2.5, plainFar * 0.15) * gf;
  const plainNear = Math.max(plainFar * (0.3 + 0.5 * gf), plainFar - plainBand);

  if (!hasHorizon) {
    return {
      near: plainNear,
      far: plainFar,
      innerR,
      horizonOuter,
      fogBand: Math.min(0.55, Math.max(0.08, 16 / Math.max(1, plainFar))),
      hazeTintAmt: 0,
    };
  }

  // Open-air factor: 0 in thick fog/Great Fog/dread, ~0.38 rain, ~0.65 misty, 1.0 clear
  const openWeather = weather === 'fog' ? 0 : clamp01((fogFar - 55) / 43);
  const open = openWeather * (1 - clamp01(gf * 3)) * (1 - clamp01(dr * 2.5));
  const blend = smoothstep(0.0, 0.28, open);

  // Keep full haze occlusion strictly inside HorizonSkirt's outer rim so the sky seam is invisible,
  // while keeping the snowy Yorkshire Moors clearly visible on BOTH desktop Fine/Ultra AND mobile Plain!
  const maxOpenFar = Math.min(ultra ? 440 : (fine ? 400 : 250), horizonOuter * 0.94);
  const targetOpenFar = 148 + open * Math.max(0, maxOpenFar - 148);
  const far = plainFar + (targetOpenFar - plainFar) * blend;

  // Keep foreground and wide middle-distance crisp (eliminates premature grey edge & mobile fog wall!)
  const activeMeshed = Math.min(meshedRadius != null ? meshedRadius : renderDist * CHUNK, renderDist * CHUNK);
  const targetOpenNear = Math.min(far * 0.42, Math.max(fine ? 64 : 48, activeMeshed * 0.72));
  const near = plainNear + (targetOpenNear - plainNear) * blend;

  // Wide enough sky horizon gradient so tall middle-distance trees/ridges blend naturally into air
  // instead of cutting bright white silhouettes against deep zenith blue
  const rawBand = Math.min(0.55, Math.max(0.18, 22 / Math.max(1, plainFar)));
  const fogBand = Math.min(0.55, Math.max(0.20, rawBand * (0.88 + 0.35 * clamp01(grey || 0))));

  // Calm daytime aerial slate-blue shift (preserves warm golden-hour & dark night tones)
  const hazeTintAmt = 0.24 * blend * clamp01(dayness) * (1 - clamp01(grey) * 0.5) * (1 - clamp01(golden) * 0.75);

  return { near, far, innerR, horizonOuter, fogBand, hazeTintAmt };
}

// Unified atmosphere pass called right after sky.update() in Main World (1900, Viking, Title)
// AND in Free Play — guarantees every world shares the exact same horizon, natural haze, sky-seam,
// wet-sky reflection tint, and valley mist behavior.
export function applyWorldAtmosphere({
  world, scene, sky, horizon, playerPos, season,
  era = '1900', fine = true, ultra = false,
  mistOverride = null, grey = 0,
}) {
  const meshedRing = computeMeshedRing(world, playerPos.x, playerPos.z);
  const meshedR = meshedRadiusFromRing(meshedRing);

  if (horizon) {
    // Always keep HorizonSkirt active (1 single lightweight draw call!) so mobile / Plain
    // players still see the full snowy Yorkshire Moors valleys & hills from every train window!
    horizon.update(playerPos, season, world.renderDist, era, true, meshedR);
  }

  const sol = sky?.sol;
  const dayness = sol ? sol.dayness : 1;
  const golden = sol ? Math.max(0, Math.min(1, sol.golden || 0)) * (sol.sunAlt > -0.05 ? 1 : 0) : 0;
  const range = computeAtmosphereRange({
    fogFar: sky?.fogFar ?? 98,
    moorFog: sky?.moorFog ?? 0,
    dread: sky?.dread ?? 0,
    weather: sky?.weather ?? 'clear',
    meshedRadius: meshedR,
    renderDist: world?.renderDist || 7,
    ultra,
    fine,
    hasHorizon: !!horizon,
    grey,
    dayness,
    golden,
  });

  if (scene?.fog) {
    if (range.hazeTintAmt > 0.001) {
      scene.fog.color.lerp(AERIAL_HAZE_FINE, range.hazeTintAmt);
      if (sky?.domeMat?.uniforms?.bottomColor) {
        sky.domeMat.uniforms.bottomColor.value.copy(scene.fog.color);
      }
      if (scene.background?.isColor) {
        scene.background.copy(scene.fog.color);
      }
    }
    scene.fog.near = range.near;
    scene.fog.far = range.far;
  }

  if (fine && sky?.domeMat?.uniforms?.uFogBand) {
    sky.domeMat.uniforms.uFogBand.value = range.fogBand;
  }

  if (fine && scene?.fog) {
    const fc = scene.fog.color;
    setWetSky(fc.r, fc.g, fc.b);
    // Below-sea-level valley mist removed globally (clear visibility from above & below sea level).
    setValleyMist(0);
  } else {
    setValleyMist(0);
  }

  return { meshedRing, meshedRadius: meshedR, range };
}

// Smoothly blend camera underwater submersion fog (turquoise North Sea vs emerald moorland beck)
// and hide the sky dome / horizon skirt when deeply submerged. Shared across all worlds.
export function applyUnderwaterFog({
  world, scene, sky, horizon = null, cameraPos, blend, baseNear, baseFar, scratchColor, uwIsRiver = null,
}) {
  if (!scene?.fog) return;
  scene.fog.near = baseNear;
  scene.fog.far = baseFar;
  if (blend > 0.002) {
    const day = (sky && sky.sol) ? sky.sol.dayness : 1.0;
    const lum = 0.24 + 0.76 * day;
    let isRiver = uwIsRiver;
    if (isRiver == null) {
      const coastal = (world?.gen?.geo?.coastT?.(cameraPos.x, cameraPos.z) || 0) > 0.45;
      isRiver = !coastal;
    }
    scratchColor.setRGB((isRiver ? 0.09 : 0.06) * lum, (isRiver ? 0.38 : 0.36) * lum, (isRiver ? 0.33 : 0.44) * lum);
    // Keep underwater crystal-clear with only a gentle tint (no thick 1.4..26m mist wall)
    scene.fog.color.lerp(scratchColor, blend * 0.22);
    scene.fog.near = baseNear;
    scene.fog.far = baseFar;
    if (sky?.dome && !sky.dome.visible) sky.dome.visible = true;
    if (horizon?.mesh) horizon.mesh.visible = !!horizon.enabled;
  } else {
    if (sky?.dome && !sky.dome.visible) sky.dome.visible = true;
    if (horizon?.mesh) horizon.mesh.visible = !!horizon.enabled;
  }
}

// Drive the shared water, foliage, atmosphere, horizon, and underwater ecosystem uniforms in one call
// (used by Free Play so all visual & atmospheric upgrades stay in lockstep with Main Worlds).
export function updateSharedEnvironment({
  world, scene, sky, horizon, underwater, ripples,
  playerPos, cameraPos, season, era = '1900', fine = true, ultra = false,
  dt, elapsed, uwState,
}) {
  setWaterTime(elapsed);
  setGlintTime(elapsed);
  setCamPos(cameraPos.x, cameraPos.y, cameraPos.z);
  setSheen(fine ? 0.5 : 0);
  setFlowAmp(fine ? 0.05 : 0);
  setFallAmp(fine ? 0.85 : 0);
  setRippleAmp(fine ? 0.05 : 0);
  setFresnel(fine ? 0.35 : 0);
  const dayness = sky?.sol?.dayness ?? 1;
  // The moon takes over the water glint from the sun once it is the brighter lamp.
  const moonGlint = sky?.lun ? clamp01((-(sky.sol?.sunAlt ?? 1) - 0.02) * 6) * clamp01((sky.lun.alt + 0.05) * 8)
    * (0.5 - 0.5 * Math.cos(moonPhase(sky.day) * Math.PI * 2)) * 0.45 : 0;
  setGlitter(fine ? Math.max(0.75 * dayness, moonGlint) : 0);
  // Lamps barely show by day and glow fully at night.
  setLampGlow(0.18 + (1 - dayness) * 0.82);
  setSwayAmp(fine ? 0.06 : 0.04);
  if (fine && sky?.sol?.dir) {
    const sd = moonGlint > 0.75 * dayness ? sky.lun.dir : sky.sol.dir;
    const hl = Math.hypot(sd[0], sd[2]) || 1;
    setSunAzim(sd[0] / hl, sd[2] / hl);
    setSunLow(clamp01(1 - Math.max(0, sd[1]) * 1.1));
    setCloudTime(sky.cloudT || elapsed);
    const cover = sky.domeMat?.uniforms?.uClouds?.value ?? 0.3;
    setCloudShadow(Math.min(0.35, 1.4 * cover * (sky.sol.dayness ?? 1)));
  } else {
    setSunAzim(0.62, 0.78);
    setCloudShadow(0);
  }

  const atm = applyWorldAtmosphere({
    world, scene, sky, horizon, playerPos, season, era, fine, ultra,
  });

  const camInWater = world.getBlock(Math.floor(cameraPos.x), Math.floor(cameraPos.y), Math.floor(cameraPos.z)) === B.WATER;
  uwState.blend += ((camInWater ? 1 : 0) - uwState.blend) * Math.min(1, dt * 8);
  if (uwState.blend < 0.002) uwState.blend = 0;

  applyUnderwaterFog({
    world, scene, sky, horizon, cameraPos,
    blend: uwState.blend, baseNear: atm.range.near, baseFar: atm.range.far,
    scratchColor: uwState.color,
  });
  if (underwater) underwater.update(dt, playerPos, cameraPos, sky, uwState.blend, camInWater);
  return { camInWater, meshedRing: atm.meshedRing, range: atm.range };
}
