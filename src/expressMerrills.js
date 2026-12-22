// The journey owns the position, including an unfinished capture. Only the
// view and the passenger's thinking timer belong to the open dialog.
import { initState, bestMove, legalMoves, applyMove, pieceCounts, MILLS } from './games/merrils.js';

const sides = ['Red', 'Green'];
const rings = ['Outer','Middle','Inner'];
const points = ['top left','top','top right','right','bottom right','bottom','bottom left','left'];
const coords = Array.from({length:24}, (_,i) => {
  const r = 3 - Math.floor(i/8);
  return [4 + r*[-1,0,1,1,1,0,-1,-1][i%8], 4 + r*[-1,-1,-1,0,1,1,1,0][i%8]];
});

// ---- the match, without a page (scripts/verify-express-merrills.mjs plays it) ----
// { state, from: chosen piece, capture: moves awaiting a victim, last: the move just made }
export const newMatch = () => ({ state:initState(), from:null, capture:null, last:null });

export function playMove(m, move) {
  return { state:applyMove(m.state, move), from:null, capture:null, last:{ ...move, by:m.state.turn } };
}

// Red taps point i. Returns { match, hint }: an unchanged match and a reason if it isn't allowed.
export function tapPoint(m, i) {
  const s = m.state, no = hint => ({ match:m, hint });
  if (s.winner !== null || s.turn !== 0) return no(null);
  if (m.capture) {
    const move = m.capture.find(a=>a.remove===i);
    if (move) return { match:playMove(m, move), hint:null };
    return no(s.board[i]===1 ? 'That piece is safe in a mill. Take a marked one.' : 'Take a marked green piece first.');
  }
  const moves = legalMoves(s), placing = s.phase==='placing';
  if (s.board[i]===0) {
    if (placing) return no('That point is taken. Place on an empty one.');
    if (!moves.some(a=>a.from===i)) return no('That piece is blocked. Choose another.');
    return { match:{ ...m, from:m.from===i ? null : i }, hint:null };
  }
  if (s.board[i]===1) return no('That is Mrs Whitmore’s piece. Make a mill to take one.');
  const options = moves.filter(a=>a.to===i && (a.from ?? null)===m.from);
  if (!options.length) return no(m.from===null ? 'Choose one of your red pieces first.' : 'Too far. Slide along a line to the next point.');
  if (options[0].remove === null) return { match:playMove(m, options[0]), hint:null };
  return { match:{ ...m, capture:options }, hint:null };
}

// The board and tallies as they look now, with a mill already standing while its victim is chosen.
export function matchView({ state:s, capture, from }) {
  const board = [...s.board], counts = pieceCounts(s);
  if (capture) {
    if (from !== null) board[from] = null;
    else { counts[s.turn].hand--; counts[s.turn].board++; }
    board[capture[0].to] = s.turn;
  }
  return { board, counts };
}

export function matchStatus({ state:s, capture, from, last }) {
  if (s.winner==='draw') return 'A draw! Fifty moves without a mill.';
  if (s.winner===0) return 'You win! ' + (s.onBoard[1]<3 ? 'She has two pieces left.' : 'She has no move left.');
  if (s.winner===1) return 'Mrs Whitmore wins! ' + (s.onBoard[0]<3 ? 'You have two pieces left.' : 'You have no move left.');
  const took = !!last && last.remove !== null;
  if (s.turn===1) return (took ? 'You took a piece. ' : '') + 'Mrs Whitmore is thinking…';
  if (capture) return 'You made a mill! Take a marked green piece.';
  if (from !== null) return s.onBoard[0]===3 ? 'Three left: fly to any empty point.' : 'Slide to a marked point.';
  return (took ? 'She made a mill and took your piece. ' : '') +
    (s.phase==='placing' ? 'Place a red piece.' : 'Choose a red piece to move.');
}

const RULES = {
  placing:'Take turns placing nine pieces each on empty dots. Line up three on one straight line to take a green piece.',
  moving:'Move one step along a line. With just three pieces, jump to any empty dot. Block Green or leave her with two.',
  gameover:'Start another match or return to the journey.',

};

export function openMerrills(c) {
  if (c.cardEl) return;
  const el = document.createElement('dialog');
  el.className = 'express-dialog merrills';
  el.setAttribute('aria-label','Christmas Merrills');
  el.innerHTML = `<section>
    <small></small><h2>Christmas Merrills</h2>
    <div class="m-level" role="group" aria-label="Merrills difficulty">
      <button>Easy</button><button>Medium</button><button>Hard</button>
    </div>
    <div class="m-score">${sides.map((_,i)=>`<div class="side${i}"><b>${i ? '✦ Mrs Whitmore' : '♥ You'}</b>${
      ['To place','On board','Taken'].map(t=>`<span><i></i>${t}</span>`).join('')}</div>`).join('')}</div>
    <p role="status"></p>
    <div class="m-rules"></div>
    <button class="m-guide" aria-expanded="false">How to play</button>
    <button class="express-close">Back to journey</button>
    <button class="m-again">New match</button>
    </section>
    <div class="m-board">
      <svg viewBox="0 0 8 8" aria-hidden="true">
        ${MILLS.map(line=>'<polyline points="'+line.map(i=>coords[i].join(',')).join(' ')+'"/>').join('')}
        <g transform="translate(4 4)">${Array.from({length:6},(_,i)=>
          '<path transform="rotate('+i*60+')" d="M0 0V-.62 M-.16 -.45L0 -.3L.16 -.45"/>').join('')}</g>
      </svg>
    </div>
    <article class="m-instructions" hidden>
      <h2>How to play Merrills</h2>
      <div class="m-example" aria-label="A mill of three red pieces"><b>♥</b><b>♥</b><b>♥</b></div>
      <ol>
        <li><strong>Place.</strong> You’re red. Tap an empty dot, then Mrs Whitmore places a green piece. You each start with nine.</li>
        <li><strong>Make a mill.</strong> Fill three dots on one straight line, like the row above. No bends or diagonals. Block her rows, too!</li>
        <li><strong>Take one.</strong> Each new mill lets you remove a marked green piece. Pieces in mills are safe unless all her pieces are in mills.</li>
        <li><strong>Move.</strong> Once both of you have placed all nine, tap a piece and slide it along a line to a neighbouring empty dot. With only three left, you can jump anywhere empty.</li>
        <li><strong>Win.</strong> Leave her with just two pieces or no legal move. After placing, 50 moves without a mill means a draw.</li>
      </ol>
      <footer>The train waits at every station. Close the board to explore, then resume your match on the next leg.</footer>
      <button class="m-return">Back to the board</button>
    </article>`;
  const get = s => el.querySelector(s);
  const text = (node, t) => { if (node.textContent !== t) node.textContent = t; };
  const board = get('.m-board'), tallies = [...el.querySelectorAll('.m-score i')], status = get('p');
  const again = get('.m-again'), close = get('.express-close');
  const buttons = coords.map(([x,y],i)=>{
    const b = document.createElement('button');
    b.style.left = x*12.5+'%';
    b.style.top = y*12.5+'%';
    b.dataset.point = i;
    b.onclick = () => select(i);
    board.appendChild(b);
    return b;
  });
  const guide = get('.m-guide'), rules = get('.m-instructions');
  function explain(show) {
    rules.hidden = !show;
    get('section').hidden = board.hidden = show;
    guide.setAttribute('aria-expanded',String(show));
    el.classList.toggle('reading',show);
    (show ? get('.m-return') : guide).focus({preventScroll:true});
    el.scrollTop = 0;
  }
  guide.onclick = () => explain(true);
  get('.m-return').onclick = () => explain(false);
  let timer;
  c.match ??= newMatch();
  c.merrillsLevel ??= 2;
  const levels = [...el.querySelectorAll('.m-level button')];
  function chooseLevel(level) {
    c.merrillsLevel = level;
    levels.forEach((b,i)=>b.setAttribute('aria-pressed',String(i+1===level)));
  }
  levels.forEach((b,i)=>{ b.onclick=()=>chooseLevel(i+1); });
  chooseLevel(c.merrillsLevel);
  again.onclick = () => { c.match = newMatch(); render(); };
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
  function advance(match) {
    const played = match.last !== c.match.last;
    c.match = match;
    if (played && !c.carolsMuted) c.game.audio?.chime?.(match.last.remove === null ? 523 : 784,.08);
    render();
  }
  function select(i) {
    const { match, hint } = tapPoint(c.match, i);
    if (match !== c.match) advance(match);
    else if (hint) text(status, hint);
  }
  // Only text and classes change here. Every block above the board keeps its height
  // (style.css), so the board can't move under a finger.
  function render() {
    clearTimeout(timer);
    const m = c.match, {state:s, capture, from, last} = m;
    const { board:shown, counts } = matchView(m);
    const over = s.winner !== null, thinking = !over && s.turn===1;
    const moves = over || thinking ? [] : capture || legalMoves(s);
    again.classList.toggle('m-off', !over);
    again.disabled = !over;
    text(get('.m-rules'), capture ? 'Choose one marked green piece to remove. Pieces in mills are safe unless all her pieces are in mills.' : RULES[s.phase]);
    counts.forEach((n,i)=>[n.hand,n.board,n.taken].forEach((v,k)=>text(tallies[i*3+k], String(v))));
    text(status, matchStatus(m));
    buttons.forEach((b,i)=>{
      const side = shown[i];
      const legal = moves.some(a=>capture ? a.remove===i : a.from===i || ((a.from ?? null)===from && a.to===i));
      const mark = legal && (capture || (from!==null && side===null));
      const trail = capture || !last ? '' : last.to===i ? 'last' :
        side!==null ? '' : last.remove===i ? 'gone' : last.from===i ? 'was' : '';
      // aria-disabled, not disabled: focus stays put and a wrong tap gets an explanation
      b.setAttribute('aria-disabled', String(!legal));
      b.className = [side===null ? '' : 'side'+side,
        mark ? 'target' : !capture && from===i ? 'selected' : trail].filter(Boolean).join(' ');
      text(b, side===null ? '' : side ? '✦' : '♥');
      b.setAttribute('aria-label', rings[Math.floor(i/8)]+' '+points[i%8]+', '+(sides[side] || 'empty')+
        (mark ? capture ? ', can be taken' : ', can move here' : ''));
    });
    if (thinking) timer = setTimeout(()=>advance(playMove(c.match, bestMove(c.match.state,c.merrillsLevel,Date.now()))),480);
  }
  document.exitPointerLock?.();
  c.game.clearKeys();
  c.cardEl = el;
  document.body.appendChild(el);
  c.updateMatch();
  render();
  el.showModal();
}
