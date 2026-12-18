// Automatic Pen Spawner controller for Free Play animals.
// Keeps up to 3 animals spawned right inside each placed Pen Spawner's pen.
import * as THREE from 'three';
import { mulberry32, strSeed } from '../noise.js';
import { nearbySurface } from './population-ground.js';
import { npcRoleById } from './npc-catalogue.js';

export function stepPenSpawners(pop, dt) {
  pop._spawnerTick = (pop._spawnerTick ?? 1.5) - dt;
  if (pop._spawnerTick > 0) return;
  pop._spawnerTick = 4.0;
  for (const sp of pop.custom.values()) {
    const spec = npcRoleById(sp.role);
    if (!spec?.spawner || !sp.rig || !sp.pos) continue;
    const kind = spec.animalKind;
    const existing = pop.penAnimals.filter(a => a.spawnerId === sp.id);
    if (existing.length >= 3) continue;
    const rng = mulberry32(strSeed(`${sp.id}:pen:${existing.length}:${Math.floor(pop.clock)}`));
    const ang = rng() * Math.PI * 2;
    const dist = 1.2 + rng() * 2.2;
    const spot = nearbySurface(pop.world, sp.pos.x + Math.cos(ang) * dist, sp.pos.z + Math.sin(ang) * dist);
    if (!spot) continue;
    const aSpec = npcRoleById(kind);
    pop.penAnimals.push({
      id: `pen:${sp.id}:${existing.length}`, spawnerId: sp.id, kind, role: kind, variant: existing.length,
      custom: false, animal: true, spawner: false,
      name: sp.name && !sp.name.includes('Spawner') ? sp.name : (aSpec?.name || kind),
      home: { x: sp.pos.x, y: sp.pos.y, z: sp.pos.z }, penHome: { x: sp.pos.x, y: sp.pos.y, z: sp.pos.z },
      profile: sp.profile, pos: new THREE.Vector3(spot.x, spot.y, spot.z), rig: null,
      phase: rng() * Math.PI * 2, yaw: rng() * Math.PI * 2,
      state: 'stroll', timer: 2 + rng() * 3, goal: null, partner: null, socialCool: 0,
      mood: 'neutral', expression: 'neutral', exprTimer: 0, huffTimer: 0, outfitSeed: 0,
      launch: null, recovery: 0, moved: 0, talking: false,
      hw: 0.4, h: 1.1, vel: { x: 0, y: 0, z: 0 }, onGround: true, passGate: false,
    });
    pop.refresh = 0;
  }
  const activeIds = new Set([...pop.custom.keys()]);
  for (let i = pop.penAnimals.length - 1; i >= 0; i--) {
    const a = pop.penAnimals[i];
    if (!activeIds.has(a.spawnerId)) {
      if (a.rig) { pop.models.release(a.rig); a.rig = null; }
      pop.penAnimals.splice(i, 1);
    }
  }
}
