// What monsters do to this browser's own player: hearts, being knocked over and fainting.
// Free Play health stays endless; these five hearts only exist while something is chasing thee.
import { canCatch, MONSTERS } from './monster-kinds.js';

export const HEARTS = 5, GRACE = 2.4, HEAL = 8;
const CATCH = 1.45, TUMBLE = 1.3, AFTER_FAINT = 10;

export class MonsterVictim {
  constructor(game) {
    this.game = game; this.hearts = HEARTS; this.rest = 0; this.heal = 0; this.tumble = 0;
    this.bar = document.createElement('div'); this.bar.className = 'fp-hearts'; this.bar.hidden = true; this.bar.setAttribute('role', 'status');
    game.ui.hud.append(this.bar);
  }
  // Nothing may chase or hurt this player just now.
  safe() {
    const g = this.game;
    return !!(g.settings.monsterSafe || !g.ready || g.paused || g.sleep?.abed || g.battle?.me || g.vehicles?.driving || this.fainted);
  }
  show() {
    this.bar.hidden = this.hearts >= HEARTS;
    this.bar.textContent = '❤️'.repeat(this.hearts) + '🖤'.repeat(HEARTS - this.hearts);
    this.bar.setAttribute('aria-label', `${this.hearts} of ${HEARTS} hearts`);
  }
  update(dt, monsters) {
    this.rest = Math.max(0, this.rest - dt); this.tumble = Math.max(0, this.tumble - dt);
    if (!this.rest) this.fainted = false;
    if (this.hearts < HEARTS && (this.heal -= dt) <= 0) { this.hearts++; this.heal = HEAL; this.show(); }
    if (this.rest || this.safe()) return;
    const p = this.game.player.pos;
    const m = monsters.find(o => canCatch(o.mood) && !(o.stun > 0) && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < CATCH && Math.abs(o.pos.y - p.y) < 1.5);
    if (m) this.caught(m);
  }
  caught(m) {
    const g = this.game, p = g.player, kind = MONSTERS[m.kind];
    this.hearts--; this.heal = HEAL; this.rest = GRACE; this.show();
    g.activeBlocks._beep(330, 60, .45, .13, 'sawtooth');
    if (this.hearts <= 0) {
      this.hearts = HEARTS; this.rest = AFTER_FAINT; this.fainted = true; this.tumble = 0; this.show();
      g.home(); g.ui.message(`😵 The ${kind.name} made thee faint! Safe back home. They cannot find thee for ${AFTER_FAINT} seconds.`);
      return;
    }
    if (p.flying) g.fly();
    const dx = p.pos.x - m.pos.x, dz = p.pos.z - m.pos.z, far = Math.hypot(dx, dz) || 1;
    p.vel = { x: dx / far * 9, y: 7, z: dz / far * 9 }; p.onGround = false;
    g.activeBlocks.traps.fling = { x: dx / far * 7, z: dz / far * 7, left: .45 };
    this.tumble = TUMBLE;
    g.ui.message(`${kind.caught} Run!`);
  }
  // Lying on the ground for a moment, then getting up again.
  camera() {
    if (!this.tumble || this.game.settings.reducedMotion) return;
    const t = 1 - this.tumble / TUMBLE, down = t < .25 ? t / .25 : t < .6 ? 1 : (1 - t) / .4, camera = this.game.camera;
    camera.rotation.z = down * 1.15; camera.position.y -= down * .95; camera.updateMatrixWorld();
  }
  clear() { this.hearts = HEARTS; this.rest = this.tumble = 0; this.fainted = false; this.show(); }
  dispose() { this.bar.remove(); }
}
