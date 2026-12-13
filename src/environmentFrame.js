// Centralized per-frame atmosphere, meshed-ring horizon blending, water/foliage shaders,
// and underwater camera submersion fog. Shared across Main Worlds and Free Play.
import { B, CHUNK } from './defs.js';
import {
  setCamPos, setWaterTime, setFlowAmp, setRippleAmp, setFallAmp,
  setFresnel, setGlitter, setLampGlow, setSwayAmp, setGlintTime, setSunAzim,
} from './mesher.js';

// Compute the largest contiguous Chebyshev chunk ring around (px, pz) that has finished meshing.
// Used by HorizonSkirt & fog so distant skirts never float over unmeshed gaps.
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
        if (!world.chunkAt(pcx + dx, pcz + dz)?.meshes) full = false;
      }
    }
    if (full) meshedRing = ring;
    else break;
  }
  return meshedRing;
}

// Smoothly blend camera underwater submersion fog (turquoise North Sea vs emerald moorland beck)
// and hide the sky dome when fully submerged.
export function applyUnderwaterFog({ world, scene, sky, cameraPos, blend, baseNear, baseFar, scratchColor }) {
  if (!scene?.fog) return;
  scene.fog.near = baseNear;
  scene.fog.far = baseFar;
  if (blend > 0.01) {
    const coastal = (world?.gen?.geo?.coastT?.(cameraPos.x, cameraPos.z) || 0) > 0.45;
    scratchColor.setHex(coastal ? 0x0c424d : 0x164a3e);
    scene.fog.color.lerp(scratchColor, blend);
    if (scene.background?.isColor) scene.background.lerp(scratchColor, blend);
    scene.fog.near = baseNear * (1 - blend) + 1.4 * blend;
    scene.fog.far = baseFar * (1 - blend) + 24 * blend;
  }
  if (sky?.dome) sky.dome.visible = blend < 0.82;
}

// Drive the shared water, foliage, horizon, and underwater ecosystem uniforms in one clean call
// (used by Free Play and lightweight previews so visual improvements stay in sync automatically).
export function updateSharedEnvironment({
  world, scene, sky, horizon, underwater, ripples,
  playerPos, cameraPos, season, era = '1900', fine = true,
  dt, elapsed, uwState,
}) {
  setWaterTime(elapsed);
  setGlintTime(elapsed);
  setCamPos(cameraPos.x, cameraPos.y, cameraPos.z);
  setFlowAmp(0.05);
  setFallAmp(0.85);
  setRippleAmp(fine ? 0.055 : 0.025);
  setFresnel(fine ? 0.38 : 0.14);
  setGlitter(fine ? 0.75 : 0.2);
  setLampGlow(fine ? 0.42 : 0.2);
  setSwayAmp(fine ? 0.055 : 0);
  setSunAzim(0.62, 0.78);

  const camInWater = world.getBlock(Math.floor(cameraPos.x), Math.floor(cameraPos.y), Math.floor(cameraPos.z)) === B.WATER;
  uwState.blend += ((camInWater ? 1 : 0) - uwState.blend) * Math.min(1, dt * 8);

  const meshedRing = computeMeshedRing(world, playerPos.x, playerPos.z);
  if (horizon) {
    const mRad = meshedRing * CHUNK + 10;
    horizon.update(playerPos, season, world.renderDist, era, fine, mRad);
  }
  const baseFar = fine ? Math.max((meshedRing + 1) * CHUNK + 95, 140) : world.renderDist * CHUNK - 5;
  applyUnderwaterFog({
    world, scene, sky, cameraPos,
    blend: uwState.blend, baseNear: 28, baseFar,
    scratchColor: uwState.color,
  });
  if (underwater) underwater.update(dt, playerPos, cameraPos, sky, uwState.blend, camInWater);
  return { camInWater, meshedRing };
}
