// Christmas Express Merrills, played through the same taps the page uses:
//   node scripts/verify-express-merrills.mjs
import assert from 'node:assert/strict';
import { newMatch, playMove, tapPoint, matchView, matchStatus } from '../src/expressMerrills.js';
import { ADJ, MILLS, applyMove, bestMove, legalMoves, pieceCounts } from '../src/games/merrils.js';
import { newSession, renderBoard } from '../src/gameTable.js';

const tap = (m, i) => tapPoint(m, i).match;
const position = (red, green, extra = {}) => {
  const board = Array(24).fill(null);
  red.forEach(i => { board[i] = 0; }); green.forEach(i => { board[i] = 1; });
  return { ...newMatch(), state: { board, phase: 'moving', turn: 0, placed: [9, 9],
    onBoard: [red.length, green.length], movesSinceMill: 0, winner: null, ...extra } };
};

// ---- one placement a turn, and nothing moves while she thinks ----
{
  let m = tap(newMatch(), 0);
  assert.deepEqual(m.state.placed, [1, 0]);
  assert.equal(m.state.turn, 1);
  assert.equal(tap(m, 5), m, 'a second tap must not place twice');
  assert.match(matchStatus(m), /thinking/);
  m = playMove(m, legalMoves(m.state).find(a => a.to === 9));
  assert.deepEqual([m.last.to, m.last.by], [9, 1]);
  for (const i of [0, 9]) { const r = tapPoint(m, i); assert.equal(r.match, m); assert.ok(r.hint); }
}

// ---- a mill while placing: tallies include it, and the capture survives being put away ----
{
  let m = position([0, 1], [8, 9, 10, 20], { phase: 'placing', placed: [2, 4] });
  m = tap(m, 2);
  assert.ok(m.capture);
  assert.deepEqual(m.state.placed, [2, 4], 'nothing is final until a victim is chosen');
  assert.deepEqual(matchView(m).counts, [{ hand: 6, board: 3, taken: 0 }, { hand: 5, board: 4, taken: 0 }]);
  m = structuredClone(m);                       // closed and reopened
  assert.match(tapPoint(m, 8).hint, /safe in a mill/);
  assert.match(tapPoint(m, 5).hint, /marked/);
  m = tap(m, 20);
  assert.deepEqual(matchView(m).counts, [{ hand: 6, board: 3, taken: 1 }, { hand: 5, board: 3, taken: 0 }]);
  assert.equal(m.last.remove, 20);
  assert.match(matchStatus(m), /You took a piece/);
}

// ---- sliding, choosing again, blocked pieces, break and re-form a mill ----
{
  let m = position([0, 1, 2, 12], [8, 10, 20, 21]);
  assert.match(tapPoint(m, 5).hint, /Choose one of your red/);
  m = tap(m, 0); assert.equal(m.from, 0);
  assert.equal(tap(m, 0).from, null, 'tap again to put it down');
  assert.match(tapPoint(m, 5).hint, /Too far/);
  m = tap(m, 7);                                // break the mill
  assert.equal(m.state.board[7], 0); assert.equal(m.state.board[0], null); assert.equal(m.capture, null);
  m = playMove(m, legalMoves(m.state).find(a => a.from === 21 && a.to === 22));
  m = tap(tap(m, 7), 0);                        // re-form it
  assert.ok(m.capture, 're-forming a mill earns another capture');
  const blocked = position([0, 12, 13, 14], [1, 7, 20, 21]);
  assert.match(tapPoint(blocked, 0).hint, /blocked/);
}

// ---- flying at three ----
{
  const m = position([0, 3, 12], [8, 10, 20, 22]);
  assert.match(matchStatus(tap(m, 0)), /fly/);
  assert.equal(tap(tap(m, 0), 23).state.board[23], 0);
}

// ---- both winners, player 0 included, and the draw ----
{
  let m = tap(tap(tap(position([0, 1, 3, 12], [8, 10, 20]), 3), 2), 20);
  assert.equal(m.state.winner, 0);
  assert.match(matchStatus(m), /^You win! She has two/);
  assert.deepEqual(legalMoves(m.state), [], 'a finished game has no moves, whoever won');
  assert.throws(() => applyMove(m.state, { type: 'move', from: 8, to: 9, remove: null }), /illegal/);
  assert.equal(bestMove(m.state, 2, 1), null);
  assert.equal(tap(m, 0), m);
  // she closes the last gap: four red corners, all boxed in
  m = playMove(position([16, 18, 20, 22], [17, 19, 21, 15], { turn: 1 }), { type: 'move', from: 15, to: 23, remove: null });
  assert.equal(m.state.winner, 1);
  assert.match(matchStatus(m), /Mrs Whitmore wins! You have no move/);
  m = tap(tap(position([0, 3, 12, 14], [8, 10, 20, 22], { movesSinceMill: 49 }), 0), 7);
  assert.equal(m.state.winner, 'draw');
  assert.match(matchStatus(m), /draw/);
}

// ---- whole matches by tapping, against the real opponent ----
const ends = new Set();
for (let seed = 1; seed <= 12; seed++) {
  let m = newMatch(), plies = 0;
  while (m.state.winner === null) {
    assert.ok(++plies < 500, 'match must finish');
    const before = m.state;
    const want = bestMove(before, seed % 2 ? 1 : 3, seed * 100 + plies); // a beginner, then an expert
    if (before.turn === 0) {
      if (want.type === 'move') m = tap(m, want.from);
      m = tap(m, want.to);
      if (want.remove !== null) { assert.ok(m.capture); m = tap(m, want.remove); }
    } else m = playMove(m, bestMove(before, seed % 4 ? 2 : 1, seed * 100 + plies));
    const { last, state: s } = m, who = before.turn;
    assert.equal(last.by, who);
    if (s.winner === null) assert.equal(s.turn, 1 - who);
    if (before.phase === 'placing') {
      assert.equal(last.type, 'place');
      assert.equal(s.placed[who], before.placed[who] + 1);
    } else {
      assert.equal(last.type, 'move');
      if (before.onBoard[who] > 3) assert.ok(ADJ[last.from].includes(last.to), 'slides follow the lines');
    }
    const made = MILLS.some(l => l.includes(last.to) && l.every(p => p === last.to || (p !== last.from && before.board[p] === who)));
    assert.equal(last.remove !== null, made && before.onBoard[1 - who] > 0, 'captures come from mills, and only mills');
    pieceCounts(s).forEach((n, p) => {
      assert.equal(n.board, s.board.filter(v => v === p).length);
      assert.equal(n.hand + n.board + pieceCounts(s)[1 - p].taken, 9, 'every piece is accounted for');
    });
  }
  assert.deepEqual(m.state.placed, [9, 9]);
  ends.add(m.state.winner);
}
assert.ok(ends.has(0) && ends.has(1), 'both sides can win: ' + [...ends]);

// ---- the inn's board shows the same tallies ----
assert.match(renderBoard(newSession({ gameId: 'merrils', opponent: {}, wager: 0, seed: 1 })), /Thee\s+in hand 9 · on board 0 · taken 0/);

console.log('PASS Express Merrills: taps, tallies, mills, flight, both winners, draw and 12 whole matches');
