// Victorian English Draughts (Checkers) across the carriage table with Mr Aldridge.
// Uses the pure rules engine in src/games/draughts.js; persists across station stops.
import { initState, legalMoves, applyMove, winner, bestMove } from './games/draughts.js';

function sqToRC(s) {
  const row = Math.floor(s / 4);
  const col = (s % 4) * 2 + (row % 2 === 0 ? 1 : 0);
  return [row, col];
}

export const newDraughtsMatch = () => ({ state: initState(1900), from: null, last: null });

export function openDraughts(c) {
  if (c.cardEl) return;
  const el = document.createElement('dialog');
  el.className = 'express-dialog draughts';
  el.setAttribute('aria-label', 'Victorian English Draughts');
  el.innerHTML = `<section>
    <small></small><h2>Victorian Draughts</h2>
    <div class="m-level" role="group" aria-label="Draughts difficulty">
      <button>Easy</button><button>Medium</button><button>Hard</button>
    </div>
    <p role="status"></p>
    <div class="m-rules">You are crimson (moving down). Jump diagonally to capture; reach the far row to crown a King ♛. Captures are compulsory.</div>
    <button class="express-close">Back to journey</button>
    <button class="m-again">New match</button>
  </section>
  <div class="d-board" role="grid" aria-label="Draughts board"></div>`;

  const get = s => el.querySelector(s);
  const text = (node, t) => { if (node.textContent !== t) node.textContent = t; };
  const boardEl = get('.d-board'), statusEl = get('p'), again = get('.m-again'), close = get('.express-close');

  const sqBtns = new Map();
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      const dark = (r + col) % 2 === 1;
      const cell = document.createElement(dark ? 'button' : 'div');
      cell.className = 'd-sq ' + (dark ? 'dark' : 'light');
      if (dark) {
        const sq = r * 4 + Math.floor(col / 2);
        cell.dataset.sq = sq;
        cell.onclick = () => tapSq(sq);
        sqBtns.set(sq, cell);
      }
      boardEl.appendChild(cell);
    }
  }

  let timer;
  c.draughtsMatch ??= newDraughtsMatch();
  c.draughtsLevel ??= 2;
  const levels = [...el.querySelectorAll('.m-level button')];
  const levelNames = ['easy', 'medium', 'hard'];
  function chooseLevel(lvl) {
    c.draughtsLevel = lvl;
    levels.forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === lvl)));
  }
  levels.forEach((b, i) => { b.onclick = () => chooseLevel(i + 1); });
  chooseLevel(c.draughtsLevel);

  again.onclick = () => { clearTimeout(timer); c.draughtsMatch = newDraughtsMatch(); render(); };
  close.onclick = () => c._closeCard();
  el.oncancel = e => { e.preventDefault(); c._closeCard(); };
  c.closeMatch = () => { clearTimeout(timer); c.updateMatch = null; };
  c.updateMatch = () => {
    const moving = c.trainMode === 'run';
    const town = c.stations[moving ? c.targetStationIdx : c.stationIdx]?.name;
    const left = Math.ceil(c.legDuration - c.legElapsed);
    text(get('small'), moving ? town + ' in ' + left + 's' : 'At ' + town + ' · Train waiting');
    text(close, !moving && c.game.state === 'riding' ? 'Back to the train' : 'Back to journey');
  };

  function tapSq(sq) {
    const m = c.draughtsMatch;
    const s = m.state;
    if (s.turn !== 0 || winner(s) !== null) return;
    const moves = legalMoves(s);
    const piece = s.board[sq];
    if (piece && piece.owner === 0) {
      if (moves.some(mv => mv.from === sq)) {
        m.from = m.from === sq ? null : sq;
        render();
      } else {
        const mustJump = moves.some(mv => mv.jumps.length > 0);
        text(statusEl, mustJump ? 'A capture is compulsory — choose a highlighted piece!' : 'That piece has no legal move.');
      }
      return;
    }
    if (m.from !== null) {
      const mv = moves.find(x => x.from === m.from && x.to === sq);
      if (mv) {
        c.draughtsMatch = { state: applyMove(s, mv), from: null, last: mv };
        if (!c.carolsMuted) c.game.audio?.chime?.(mv.jumps.length ? 784 : 523, 0.08);
        render();
        scheduleAI();
      }
    }
  }

  function scheduleAI() {
    const s = c.draughtsMatch.state;
    if (s.turn !== 1 || winner(s) !== null) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!el.isConnected) return;
      const cur = c.draughtsMatch.state;
      if (cur.turn !== 1 || winner(cur) !== null) return;
      const mv = bestMove(cur, levelNames[c.draughtsLevel - 1] || 'medium', Date.now() & 0xffff);
      if (mv) {
        c.draughtsMatch = { state: applyMove(cur, mv), from: null, last: mv };
        if (!c.carolsMuted) c.game.audio?.chime?.(mv.jumps.length ? 440 : 392, 0.07);
      }
      render();
    }, 520);
  }

  function render() {
    const m = c.draughtsMatch;
    const s = m.state;
    const w = winner(s);
    const moves = w === null && s.turn === 0 ? legalMoves(s) : [];
    const movable = new Set(moves.map(mv => mv.from));
    const targets = new Set(moves.filter(mv => mv.from === m.from).map(mv => mv.to));

    for (const [sq, btn] of sqBtns) {
      const p = s.board[sq];
      btn.className = 'd-sq dark' +
        (m.from === sq ? ' selected' : '') +
        (targets.has(sq) ? ' target' : '') +
        (p && p.owner === 0 && movable.has(sq) && m.from === null ? ' movable' : '');
      btn.innerHTML = p ? `<i class="d-piece p${p.owner}${p.king ? ' king' : ''}">${p.king ? '♛' : ''}</i>` : '';
      const [r, col] = sqToRC(sq);
      btn.setAttribute('aria-label', `Row ${r + 1} Col ${col + 1}` + (p ? (p.owner === 0 ? ' your piece' : ' Mr Aldridge') : ' empty'));
    }

    if (w === 0) text(statusEl, 'You win! Mr Aldridge tips his bowler hat.');
    else if (w === 1) text(statusEl, 'Mr Aldridge wins this round! Try another match?');
    else if (w === 'draw') text(statusEl, 'A gentleman’s draw after 40 quiet moves.');
    else if (s.turn === 1) text(statusEl, 'Mr Aldridge is studying the board…');
    else if (m.from !== null) text(statusEl, 'Tap a highlighted square to move.');
    else text(statusEl, moves.some(mv => mv.jumps.length > 0) ? 'Your turn — capture is compulsory!' : 'Your turn — pick a crimson piece.');

    c.updateMatch();
  }

  document.body.appendChild(el);
  el.showModal();
  c.cardEl = el;
  c.game.unlockPointer?.();
  render();
  scheduleAI();
}
