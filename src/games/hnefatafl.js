// src/games/hnefatafl.js — Authentic 7x7 Viking Hnefatafl (Brandubh) rules engine.
// Conforms strictly to src/games/ENGINE-CONTRACT.md: pure, JSON-serialisable state,
// zero DOM/Three/Math.random dependencies.
//
// Board: 7x7 grid, index = r * 7 + c (r = 0..6 top->bottom, c = 0..6 left->right).
// Algebraic labels: columns a..g, rows 7..1 (e.g., centre throne (3,3) is 'd4').
//
// Sides:
//   Player 0 (Challenger): King ('K') + 4 Housecarl Defenders ('D').
//     Wins when the King reaches any of the 4 corner fortresses (a7, g7, a1, g1).
//   Player 1 (NPC): 8 Viking Raiders ('A').
//     Wins when the King is captured (surrounded on all 4 orthogonal sides by
//     Raiders, corner fortresses, an empty throne, or the board edge).
//
// Custodian Capture:
//   Moving any piece orthogonally so it sandwiches an enemy non-King piece
//   between itself and a friendly piece (or a corner / empty throne) captures
//   that enemy piece. Multiple captures in one move are resolved simultaneously.
import { mulberry32 } from '../noise.js';

export const GAME_ID = 'hnefatafl';
export const GAME_LABEL = 'Hnefatafl (Viking Chess)';

const SIZE = 7;
const THRONE = 24; // (3, 3) = d4
const CORNERS = new Set([0, 6, 42, 48]);
const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DRAW_PLIES = 60;

export function idxToLabel(idx) {
  const r = Math.floor(idx / SIZE), c = idx % SIZE;
  return String.fromCharCode(97 + c) + String(SIZE - r);
}

export function labelToIdx(lbl) {
  if (typeof lbl !== 'string' || lbl.length !== 2) return -1;
  const c = lbl.charCodeAt(0) - 97;
  const r = SIZE - parseInt(lbl[1], 10);
  if (c < 0 || c >= SIZE || r < 0 || r >= SIZE || Number.isNaN(r)) return -1;
  return r * SIZE + c;
}

function ownerOf(piece) {
  if (piece === 'K' || piece === 'D') return 0;
  if (piece === 'A') return 1;
  return -1;
}

export function initState(seed = 0) {
  void seed;
  const board = new Array(SIZE * SIZE).fill(null);
  // Classic 7x7 Brandubh starting cross
  board[THRONE] = 'K';
  for (const idx of [17, 23, 25, 31]) board[idx] = 'D';
  for (const idx of [3, 10, 21, 22, 26, 27, 38, 45]) board[idx] = 'A';
  return { board, turn: 0, pliesSinceCapture: 0 };
}

export function currentPlayer(state) {
  return state.turn;
}

function isRestricted(idx) {
  return idx === THRONE || CORNERS.has(idx);
}

export function legalMoves(state) {
  const { board, turn } = state;
  const moves = [];
  for (let i = 0; i < board.length; i++) {
    const p = board[i];
    if (!p || ownerOf(p) !== turn) continue;
    const isKing = p === 'K';
    const r0 = Math.floor(i / SIZE), c0 = i % SIZE;
    const from = idxToLabel(i);
    for (const [dr, dc] of DIRS) {
      let r = r0 + dr, c = c0 + dc;
      while (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
        const j = r * SIZE + c;
        if (board[j] !== null) break; // blocked by any piece
        if (!isRestricted(j) || isKing) {
          moves.push({ from, to: idxToLabel(j) });
        }
        r += dr; c += dc;
      }
    }
  }
  return moves;
}

function isHostileSupport(board, idx, moverOwner) {
  const p = board[idx];
  if (p !== null) return ownerOf(p) === moverOwner;
  // Empty corners are hostile to both sides; an empty throne is also hostile
  return CORNERS.has(idx) || idx === THRONE;
}

function isKingCaptured(board) {
  const kIdx = board.indexOf('K');
  if (kIdx < 0) return true;
  const kr = Math.floor(kIdx / SIZE), kc = kIdx % SIZE;
  for (const [dr, dc] of DIRS) {
    const nr = kr + dr, nc = kc + dc;
    // Board edge acts as a wall aiding the encirclement
    if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) continue;
    const ni = nr * SIZE + nc;
    const adj = board[ni];
    if (adj === 'A') continue;
    if (adj === null && (ni === THRONE || CORNERS.has(ni))) continue;
    return false;
  }
  return true;
}

export function applyMove(state, move) {
  const fromIdx = typeof move.from === 'number' ? move.from : labelToIdx(move.from);
  const toIdx = typeof move.to === 'number' ? move.to : labelToIdx(move.to);
  if (fromIdx < 0 || toIdx < 0) throw new Error('invalid hnefatafl move');
  const board = state.board.slice();
  const piece = board[fromIdx];
  const mover = ownerOf(piece);
  board[fromIdx] = null;
  board[toIdx] = piece;

  let captured = false;
  const r = Math.floor(toIdx / SIZE), c = toIdx % SIZE;
  for (const [dr, dc] of DIRS) {
    const mr = r + dr, mc = c + dc;
    const br = r + dr * 2, bc = c + dc * 2;
    if (mr < 0 || mr >= SIZE || mc < 0 || mc >= SIZE) continue;
    const mi = mr * SIZE + mc;
    const target = board[mi];
    if (!target || target === 'K' || ownerOf(target) === mover) continue;
    if (br < 0 || br >= SIZE || bc < 0 || bc >= SIZE) continue;
    const bi = br * SIZE + bc;
    if (isHostileSupport(board, bi, mover)) {
      board[mi] = null;
      captured = true;
    }
  }
  // If Raiders moved, check whether the King is now completely surrounded
  if (mover === 1 && isKingCaptured(board)) {
    const kIdx = board.indexOf('K');
    if (kIdx >= 0) board[kIdx] = null;
    captured = true;
  }

  return {
    board,
    turn: 1 - state.turn,
    pliesSinceCapture: captured ? 0 : state.pliesSinceCapture + 1,
  };
}

export function winner(state) {
  const kIdx = state.board.indexOf('K');
  if (kIdx < 0) return 1;            // King captured -> Raiders win
  if (CORNERS.has(kIdx)) return 0;   // King escaped -> Defenders win
  if (state.pliesSinceCapture >= DRAW_PLIES) return 'draw';
  if (legalMoves(state).length === 0) return 1 - state.turn;
  return null;
}

function evalBoard(state, pov) {
  const w = winner(state);
  if (w === pov) return 10000;
  if (w === 1 - pov) return -10000;
  if (w === 'draw') return 0;

  const b = state.board;
  let def = 0, atk = 0, kIdx = -1;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 'D') def++;
    else if (b[i] === 'A') atk++;
    else if (b[i] === 'K') kIdx = i;
  }
  const kr = Math.floor(kIdx / SIZE), kc = kIdx % SIZE;
  // King's Manhattan distance to the nearest corner fortress
  const distCorner = Math.min(
    kr + kc,
    kr + (6 - kc),
    (6 - kr) + kc,
    (6 - kr) + (6 - kc)
  );
  let kingThreats = 0;
  for (const [dr, dc] of DIRS) {
    const nr = kr + dr, nc = kc + dc;
    if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) { kingThreats += 0.4; continue; }
    if (b[nr * SIZE + nc] === 'A') kingThreats += 1;
  }
  // Positive score favours Player 0 (Defenders)
  const score0 = def * 18 - atk * 11 + (10 - distCorner) * 7 - kingThreats * 14;
  return pov === 0 ? score0 : -score0;
}

export function bestMove(state, level = 2, seed = 0) {
  const moves = legalMoves(state);
  if (!moves.length) return null;
  const rng = mulberry32(seed | 0);
  const pov = state.turn;

  // Level 1: plays decent captures/escapes with occasional casual slips
  if (level <= 1) {
    let best = moves[0], bestS = -Infinity;
    for (const m of moves) {
      const next = applyMove(state, m);
      const s = evalBoard(next, pov) + (rng() - 0.5) * 35;
      if (s > bestS) { bestS = s; best = m; }
    }
    return best;
  }

  // Level 2 & 3: greedy evaluation + (at level 3) check opponent's immediate lethal reply
  let best = moves[0], bestS = -Infinity;
  for (const m of moves) {
    const next = applyMove(state, m);
    let s = evalBoard(next, pov) + (rng() - 0.5) * (level >= 3 ? 2 : 8);
    if (level >= 3 && winner(next) === null) {
      const replies = legalMoves(next);
      for (let i = 0; i < replies.length; i++) {
        const rNext = applyMove(next, replies[i]);
        const rw = winner(rNext);
        if (rw === 1 - pov) { s -= 5000; break; }
      }
    }
    if (s > bestS) { bestS = s; best = m; }
  }
  return best;
}
