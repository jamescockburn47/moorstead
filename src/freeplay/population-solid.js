// Which Free Play animals are solid to each other; src/animalBump.js has the rules for every world.
import { bumpAnimals, stepBounce } from '../animalBump.js';
import { stepGroundedMob } from '../mobMotion.js';

const solid = [];

// `visitors` are the sheep weapon's landed sheep, which walk about for a while after a shot.
export function bumpPopulation(pop, dt, visitors) {
  solid.length = 0;
  for (const list of [pop.custom.values(), pop.penAnimals, pop.members]) {
    for (const m of list) if (m.animal && !m.spawner && m.pos && m.rig?.group.visible) solid.push(m);
  }
  for (const v of visitors) solid.push(v);
  pop.bumps = (pop.bumps || 0) + bumpAnimals(pop.world, solid, dt);
}

// Carry an animal back from a bump. False once it is walking for itself again.
export function stepBounced(world, m, dt) {
  const b = stepBounce(world, m, dt);
  if (!b) return false;
  stepGroundedMob(world, m, b.x, b.z, dt, { isAnimal: true, updateYaw: false });
  return true;
}
