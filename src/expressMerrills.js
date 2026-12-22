// The journey owns the position, including an unfinished capture. Only the
// view and the passenger's thinking timer belong to the open dialog.
import { initState, bestMove, legalMoves, applyMove, MILLS } from './games/merrils.js';

const sides = ['Red', 'Green'];
const rings = ['Outer','Middle','Inner'];
const points = ['top left','top','top right','right','bottom right','bottom','bottom left','left'];
const coords = Array.from({length:24}, (_,i) => {
  const r = 3 - Math.floor(i/8);
  return [4 + r*[-1,0,1,1,1,0,-1,-1][i%8], 4 + r*[-1,-1,-1,0,1,1,1,0][i%8]];
});

export function openMerrills(c) {
  if (c.cardEl) return;
  const el = document.createElement('dialog');
  el.className = 'express-dialog merrills';
  el.setAttribute('aria-label','Christmas Merrills');
  el.innerHTML = `<section>
    <small></small><h2>Christmas Merrills</h2>
    <div class="m-score"></div>
    <p role="status"></p>
    <div class="m-rules">Place nine each, then slide along the lines. Block Mrs Whitmore or leave her with two pieces to win.</div>
    <button class="m-again" hidden>New match</button>
    <button class="express-close">Back to journey</button>
    </section>
    <div class="m-board">
      <svg viewBox="0 0 8 8" aria-hidden="true">
        ${MILLS.map(line=>'<polyline points="'+line.map(i=>coords[i].join(',')).join(' ')+'"/>').join('')}
        <g transform="translate(4 4)">${Array.from({length:6},(_,i)=>
          '<path transform="rotate('+i*60+')" d="M0 0V-.62 M-.16 -.45L0 -.3L.16 -.45"/>').join('')}</g>
      </svg>
    </div>`;
  const get = s => el.querySelector(s);
  const board = get('.m-board'), score = get('.m-score'), status = get('p');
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
  let timer;
  const newMatch = () => ({ state:initState(), from:null, capture:null, last:null });
  c.match ??= newMatch();
  again.onclick = () => { c.match = newMatch(); render(); };
  close.onclick = () => c._closeCard();
  el.oncancel = e => { e.preventDefault(); c._closeCard(); };
  c.closeMatch = () => { clearTimeout(timer); c.updateMatch = null; };
  c.updateMatch = () => {
    const moving = c.trainMode === 'run';
    const town = c.stations[moving ? c.targetStationIdx : c.stationIdx]?.name;
    const title = (moving ? 'Next stop · ' : 'At ') + town;
    if (get('small').textContent !== title) get('small').textContent = title;
    const label = !moving && c.game.state === 'riding' ? 'Back to the train' : 'Back to journey';
    if (close.textContent !== label) close.textContent = label;
  };
  function commit(move) {
    const m = c.match;
    m.state = applyMove(m.state, move);
    m.last = move;
    m.capture = m.from = null;
    if (!c.carolsMuted) c.game.audio?.chime?.(move.remove === null ? 523 : 784,.08);
    render();
  }
  function select(i) {
    const {state, capture, from} = c.match;
    if (capture) return commit(capture.find(move=>move.remove===i));
    if (state.board[i] === state.turn) {
      c.match.from = from === i ? null : i;
    } else {
      const options = legalMoves(state).filter(move=>move.to===i && (move.from ?? null)===from);
      if (!options.length) return;
      if (options[0].remove === null) return commit(options[0]);
      c.match.capture = options;
    }
    render();
  }
  function render() {
    const m = c.match;
    const {state:s, capture, from, last} = m;
    again.hidden = s.winner === null;
    get('.m-rules').hidden = s.placed[0] > 1;
    const over = s.winner !== null, placing = s.phase === 'placing';
    const thinking = !over && s.turn===1;
    const moves = over || thinking ? [] : capture || legalMoves(s);
    const shown = [...s.board];
    if (capture) {
      if (from !== null) shown[from] = null;
      shown[capture[0].to] = s.turn;
    }
    score.innerHTML = sides.map((side,i)=>'<b class="side'+i+'">'+(i ? '✦ ' : '♥ ')+
      (i ? 'Mrs Whitmore' : 'You')+' · '+(placing ? 9-s.placed[i]-(capture && i===s.turn ? 1 : 0)+' left' : s.onBoard[i]+' in play')+'</b>').join(' ');
    status.textContent = over ? (s.winner==='draw' ? 'A draw!' : s.winner ? 'Mrs Whitmore wins!' : 'You win!') :
      thinking ? 'Mrs Whitmore is thinking…' :
      capture ? 'You made a mill! Take a marked green piece.' :
        placing ? 'Place a red piece. Line up three to take one.' :
        from === null ? 'Choose a red piece to move.' :
        s.onBoard[s.turn]===3 ? 'Fly to any empty point.' : 'Choose a linked point.';
    buttons.forEach((b,i)=>{
      const side = shown[i];
      b.disabled = !moves.some(a=>capture ? a.remove===i : a.from===i || ((a.from ?? null)===from && a.to===i));
      const mark = !b.disabled && (capture || (from!==null && side===null));
      b.className = (side===null ? '' : 'side'+side) + (mark ? ' target' :
        !capture && from===i ? ' selected' : last?.to===i && !capture ? ' last' : '');
      b.textContent = side===null ? '' : side ? '✦' : '♥';
      b.setAttribute('aria-label', rings[Math.floor(i/8)]+' '+points[i%8]+', '+(sides[side] || 'empty'));
    });
    if (thinking) timer = setTimeout(()=>commit(bestMove(s,2,Date.now())),480);
  }
  document.exitPointerLock?.();
  c.game.clearKeys();
  c.cardEl = el;
  document.body.appendChild(el);
  c.updateMatch();
  render();
  el.showModal();
}
