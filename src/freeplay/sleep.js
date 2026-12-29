import { DAY_SECONDS, describeTime, isNightAt } from './day-clock.js';

const NOD_OFF = 1.6; // seconds of dark before the morning appears

// N at night: vote to sleep. The server moves the shared clock to morning once
// more than half of the players online are in bed.
export class FreeplaySleep {
  constructor(game) {
    this.game = game; this.clock = game.connection.dayClock; this.abed = false; this.waking = null; this.sleepers = [];
    this.night = isNightAt(this.clock.total() % 1);
    const el = (tag, className, text, parent) => {
      const node = document.createElement(tag); node.className = className; node.textContent = text; parent.append(node); return node;
    };
    this.screen = el('div', 'fp-sleep', '', game.ui.root); this.screen.hidden = true;
    this.screen.setAttribute('role', 'status');
    el('strong', '', '💤 Sleeping…', this.screen);
    this.text = el('p', '', '', this.screen);
    this.rise = el('button', '', 'Get up (N)', this.screen); this.rise.type = 'button';
    this.rise.onclick = () => this.getUp();
    this.showButton();
  }
  showButton() { const button = this.game.ui.sleep; if (button) button.hidden = !this.night; }
  toggle() {
    const g = this.game;
    if (this.abed) { this.getUp(); return; }
    if (!g.ready || g.paused) return;
    if (!this.night) { g.ui.message('You can only sleep at night. ' + describeTime(this.clock.total()).text); return; }
    if (g.battle?.me) { g.ui.message('No sleeping in a battle! Leave the army first.'); return; }
    if (g.vehicles?.driving) { g.ui.message('Park first, then you can sleep.'); return; }
    if (!g.connection.sleep(true)) { g.ui.message('Wait until the shared world is ready.'); return; }
    this.abed = true; this.screen.hidden = false; this.text.textContent = 'Goodnight!';
    g.pause(true); document.exitPointerLock?.(); this.rise.focus();
  }
  getUp(message = 'Up and about again.') {
    if (!this.abed || this.waking) return;
    this.game.connection.sleep(false); this.leaveBed(message);
  }
  leaveBed(message) {
    this.abed = false; this.waking = null; this.screen.hidden = true; this.screen.classList.remove('fp-sleep-deep');
    if (!this.game.ui.panel.open) { this.game.pause(false); this.game.ui.canvas.focus(); }
    if (message) this.game.ui.message(message);
  }
  // Every clock message from the server arrives here.
  event(value) {
    if (this.waking) this.waking.total = value.clock, this.waking.at = this.clock.now();
    else if (value.woke && this.abed) {
      // Hold the night until the screen is dark, so the sun does not jump into view.
      this.waking = { total: value.clock, at: this.clock.now(), left: NOD_OFF };
      this.text.textContent = 'Sweet dreams!'; this.screen.classList.add('fp-sleep-deep');
    } else this.clock.sync(value.clock);
    if (!Array.isArray(value.sleepers)) return;
    const before = this.sleepers, me = 'a' + this.game.connection.auth.acct;
    this.sleepers = value.sleepers.filter(id => typeof id === 'string').slice(0, 16);
    if (value.woke) { if (!this.abed) this.game.ui.message('🌅 Everyone slept. Good morning!'); return; }
    if (this.abed) this.text.textContent = `${this.sleepers.length} of ${Number(value.players) || 1} in bed. Waiting for the others to press N…`;
    else {
      const id = this.sleepers.find(pid => pid !== me && !before.includes(pid));
      const name = id && this.game.peers.locations().find(peer => peer.pid === id)?.name;
      if (id) this.game.ui.message(`💤 ${name || 'The other player'} is in bed. Press N to sleep too.`);
    }
  }
  disconnected() { this.sleepers = []; if (this.abed) this.leaveBed(''); }
  update(dt) {
    if (this.waking && (this.waking.left -= dt) <= 0) {
      const { total, at } = this.waking;
      this.clock.sync(total + (this.clock.now() - at) / 1000 / DAY_SECONDS);
      this.leaveBed('');
    }
    const night = isNightAt(this.clock.total() % 1);
    if (night === this.night) return;
    this.night = night; this.showButton();
    if (!night && this.abed) this.getUp('');
    this.game.ui.message(night ? '🌙 Night has fallen and monsters are about! Press N to sleep until morning.' : '🌅 Good morning! Any monsters thou hasn’t trapped are running away to hide.');
  }
  dispose() { this.screen.remove(); if (this.game.ui.sleep) this.game.ui.sleep.hidden = true; }
}
