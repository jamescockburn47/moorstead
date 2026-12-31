// Sitting on chairs and eating food (R). Nothing here is sent specially: eating removes the food
// block like any edit, and others see somebody sitting because they are standing where a seat is.
import { boxCollides } from '../physics.js';
import { nearBlock } from './near-block.js';
import { CHAIR_ID, chairPose, foodById } from './table-blocks.js';
import { HEARTS } from './monster-player.js';

const REACH = 5, SEATED_EYE = 1.5, LEAN = .25, BITE_WAIT = 6, TREAT = 2;
const GET_UP = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyF'];
const around = (world, x, y, z) => (dx, dz) => world.getBlock(x + dx, y, z + dz);

// Where somebody sits on the chair at this block, or null when it is not a chair.
export function seatAt(world, x, y, z) {
  if (world.getBlock(x, y, z) !== CHAIR_ID) return null;
  const pose = chairPose(around(world, x, y, z)), lean = pose.tucked ? LEAN : 0;
  return { x: x + .5 + pose.x * lean, y, z: z + .5 + pose.z * lean, face: pose, chair: [x, y, z] };
}
export const isSeated = (seat, pos) => !!seat && Math.hypot(seat.x - pos.x, seat.z - pos.z) < .12 && Math.abs(seat.y - pos.y) < .12;

export class FreeplayDining {
  constructor(game) { this.game = game; this.seat = null; this.bite = null; this.held = new Set(); this.eaten = 0; }

  taken(x, y, z) {
    const seat = seatAt(this.game.world, x, y, z);
    return this.game.peers.locations().some(peer => isSeated(seat, peer));
  }
  isFood = (id, x, y, z) => !!foodById(id) && !(this.bite && this.bite.x === x && this.bite.y === y && this.bite.z === z);

  // What R would do now: { kind: 'eat' | 'sit' | 'up', at, food }.
  choice() {
    const g = this.game;
    if (this.seat) {
      const food = this.onTable();
      return food ? { kind: 'eat', ...food } : { kind: 'up' };
    }
    if (g.battle?.me) return null;
    const hit = g.ready && !g.vehicles?.driving && g.actions.target(), id = hit && g.world.getBlock(hit.x, hit.y, hit.z);
    const eat = at => ({ kind: 'eat', at, food: foodById(g.world.getBlock(at.x, at.y, at.z)) });
    if (hit && this.isFood(id, hit.x, hit.y, hit.z) && Math.hypot(hit.x + .5 - g.player.pos.x, hit.y - g.player.pos.y, hit.z + .5 - g.player.pos.z) <= REACH) return eat(hit);
    const chair = nearBlock(g, (block, x, y, z) => block === CHAIR_ID && !this.taken(x, y, z), REACH);
    if (chair) return { kind: 'sit', at: chair };
    const food = nearBlock(g, this.isFood, REACH);
    return food && eat(food);
  }
  // Food within arm's reach of the seat: what is being looked at first, then straight ahead, then the rest.
  onTable() {
    const { world, actions } = this.game, { chair: [x, y, z], face } = this.seat, hit = actions.target();
    const side = [-face.z, face.x], spots = [];
    for (const far of [1, 2]) for (const across of [0, 1, -1]) spots.push({ x: x + face.x * far + side[0] * across, y: y + 1, z: z + face.z * far + side[1] * across });
    const looked = hit && spots.find(s => s.x === hit.x && s.y === hit.y && s.z === hit.z);
    const at = [looked, ...spots].find(s => s && this.isFood(world.getBlock(s.x, s.y, s.z), s.x, s.y, s.z));
    return at && { at, food: foodById(world.getBlock(at.x, at.y, at.z)) };
  }

  act() {
    if (this.bite) return true; // still chewing
    const choice = this.choice();
    if (!choice) return false;
    if (choice.kind === 'eat') this.eat(choice); else if (choice.kind === 'sit') this.sit(choice.at); else this.getUp();
    return true;
  }
  sit({ x, y, z }) {
    const g = this.game, p = g.player, seat = seatAt(g.world, x, y, z);
    if (!seat) return;
    if (p.flying) g.fly();
    this.before = { ...p.pos }; this.seat = seat; this.eye = p.eye;
    this.held = new Set(GET_UP.filter(key => g.input.keys[key])); // keys still down from walking up do not count
    g.input.jumpTapped = false;
    p.pos.x = seat.x; p.pos.y = seat.y; p.pos.z = seat.z; p.vel = { x: 0, y: 0, z: 0 }; p.eye = SEATED_EYE; p.fallStart = null; p.onGround = true;
    p.yaw = Math.atan2(-seat.face.x, -seat.face.z); p.pitch = -.5;
    g.audio?.place?.();
  }
  // Back to where the player came from if there is room, else beside the chair, else on top of it.
  getUp(move = true) {
    const { world, player: p } = this.game, seat = this.seat;
    if (!seat) return;
    this.seat = null; p.eye = this.eye;
    if (!move) return;
    const { x, y, z } = this.before, [cx, cy, cz] = seat.chair, { x: fx, z: fz } = seat.face;
    const room = s => !boxCollides(world, s.x, s.y, s.z, p.hw, p.h);
    const spots = [[-fx, -fz], [-fz, fx], [fz, -fx], [fx, fz]].map(([dx, dz]) => ({ x: cx + .5 + dx, y: cy + .001, z: cz + .5 + dz }));
    const near = Math.hypot(x - seat.x, y - seat.y, z - seat.z) < 3 ? [{ x, y, z }] : [];
    Object.assign(p.pos, [...near, ...spots].find(room) || { x: cx + .5, y: cy + 1.001, z: cz + .5 });
    p.vel = { x: 0, y: 0, z: 0 };
  }
  eat({ at, food }) {
    // The treat comes once the shared world agrees the food has gone, so nobody eats it twice.
    if (!this.game.send('edit', { edits: [[at.x, at.y, at.z, 0]] })) return;
    this.bite = { ...at, food, left: BITE_WAIT };
  }
  swallow({ x, y, z, food }) {
    const g = this.game, victim = g.monsters?.victim;
    this.eaten++; g.audio?.eat?.();
    for (let i = 0; i < 12; i++) g.activeBlocks?.spawnParticle(x + .5, y + .25, z + .5, (Math.random() - .5) * 2, 1 + Math.random() * 2, (Math.random() - .5) * 2, food.crumbs, .7);
    const hurt = victim && victim.hearts < HEARTS;
    if (hurt) { victim.hearts = Math.min(HEARTS, victim.hearts + TREAT); victim.show(); }
    g.ui.message(`😋 Yum! ${food.name}.${hurt ? ' That gave thee hearts back.' : ''}`);
  }

  // Runs before the player moves. True while the player is sitting still.
  update(dt) {
    const g = this.game, p = g.player, bite = this.bite;
    if (bite) {
      if (g.world.getBlock(bite.x, bite.y, bite.z) !== bite.food.id) { this.bite = null; this.swallow(bite); }
      else if ((bite.left -= dt) <= 0) this.bite = null;
    }
    if (!this.seat) return false;
    // Sent home, carried off or knocked over: let go without moving anybody.
    if (!isSeated(this.seat, p.pos) || p.vel.x || p.vel.y || p.vel.z || p.flying || g.vehicles?.driving || g.battle?.me) {
      const shoved = isSeated(this.seat, p.pos), vel = { ...p.vel };
      this.getUp(shoved); p.vel = vel; return false;
    }
    const [x, y, z] = this.seat.chair, now = seatAt(g.world, x, y, z);
    if (!now) { this.getUp(); return false; }
    if (now.x !== this.seat.x || now.z !== this.seat.z) { // the table came or went: move with the chair
      this.seat = now; p.pos.x = now.x; p.pos.z = now.z;
    }
    for (const key of this.held) if (!g.input.keys[key]) this.held.delete(key);
    if (g.input.jumpTapped || GET_UP.some(key => g.input.keys[key] && !this.held.has(key))) { g.input.jumpTapped = false; this.getUp(); return false; }
    return true;
  }

  // Updates the tablet button and gives the on-screen hint. `busy`: something else has R just now.
  offer(busy) {
    const choice = busy && !this.seat ? null : this.choice(), button = this.game.ui.dine;
    const name = choice?.food?.name.toLowerCase();
    const label = !choice ? '' : choice.kind === 'eat' ? '😋 Eat' : choice.kind === 'sit' ? '🪑 Sit' : '🪑 Get up';
    if (button.hidden === !!choice) button.hidden = !choice;
    if (choice && button.textContent !== label) button.textContent = label;
    return choice && { hint: choice.kind === 'eat' ? `😋 Press R to eat the ${name}` : choice.kind === 'sit' ? '🪑 Press R to sit down' : '🪑 Press R or walk to get up' };
  }
  stats() { return { seat: this.seat && { ...this.seat.face, chair: this.seat.chair }, eaten: this.eaten }; }
  dispose() { this.seat = this.bite = null; }
}
