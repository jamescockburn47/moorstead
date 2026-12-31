// The sign block (ID 240, atlas tile 160): its row, blank board art, and the rules for words.
// signs.js draws the words and runs the writing panel. Words are typed by players, so they are
// only ever used as plain text: drawn on a canvas or put in a form field, never as HTML.
import { TILE } from '../defs.js';
import { integer } from './protocol.js';

export const SIGN_ID = 240;
export const MAX_WORDS = 120; // letters; must match MAX_TEXT in freeplay_signs.py
export const SIGN_BLOCK = Object.freeze({ id: SIGN_ID, tile: 160, cap: TILE.PLANKS, name: 'Sign block', cat: 'classic',
  description: 'Write anything you like on it! Walk up to it and press R, type your words, and they show on every side.' });

export function paintSignTile(id, { rect, dot, frame }) {
  if (id !== SIGN_ID) return false;
  rect(0, 0, 16, 16, 0xf0e2bd); frame(0, 0x5f3d20); frame(1, 0x8f6236);
  for (const [x, y] of [[4, 5], [9, 3], [12, 8], [5, 11], [10, 12], [3, 8]]) dot(x, y, 0xe8d8ae);
  for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14]]) dot(x, y, 0xd9b45c);
  return true;
}

// The same tidying the server does, so the preview matches what gets saved.
export function tidyWords(value) {
  const text = String(value ?? '').replace(/\r\n/g, '\n').replace(/\t/g, ' ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim().replace(/\n{2,}/g, '\n');
  return [...text].slice(0, MAX_WORDS).join('');
}

const validWords = text => typeof text === 'string' && text.length > 0 && text.length <= MAX_WORDS * 2;
export function validSignRows(rows) {
  return Array.isArray(rows) && rows.length <= 64 && rows.every(row => Array.isArray(row) && row.length === 4
    && integer(row[0], -8192, 8192) && integer(row[1], 1, 63) && integer(row[2], -8192, 8192)
    && (row[3] === null || validWords(row[3])));
}
// Words carried by a vehicle, as [cell, text]. Anything odd is ignored.
export function vehicleWords(vehicle) {
  if (!Array.isArray(vehicle?.signs)) return [];
  return vehicle.signs.slice(0, 64).filter(row => Array.isArray(row) && vehicle.cells[row[0]]?.[3] === SIGN_ID && validWords(row[1]))
    .map(([index, text]) => [vehicle.cells[index], text]);
}

const letters = word => typeof Intl !== 'undefined' && Intl.Segmenter
  ? [...new Intl.Segmenter().segment(word)].map(part => part.segment) : [...word];

function wrap(text, width, measure, split) {
  const lines = [];
  for (const row of text.split('\n')) {
    let line = '';
    for (let word of row.split(/\s+/).filter(Boolean)) {
      const joined = line ? line + ' ' + word : word;
      if (measure(joined) <= width) { line = joined; continue; }
      if (line) lines.push(line);
      line = word;
      if (measure(word) <= width) continue;
      if (!split) return null;
      line = '';
      for (const letter of letters(word)) {
        if (line && measure(line + letter) > width) { lines.push(line); line = ''; }
        line += letter;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

// The biggest writing that fits a square board. `measure` gives a width for letters one unit tall.
export function layoutWords(text, measure, box, { biggest = box * .42, smallest = box * .06, comfy = box * .14 } = {}) {
  const attempt = (words, size, split) => {
    const lines = wrap(words, box / size, measure, split);
    return lines && lines.length * size * 1.15 <= box ? { size, lines } : null;
  };
  const step = Math.max(1, box / 100);
  // Keep words whole while the writing stays easy to read; after that, long words may be split.
  for (let size = biggest; size >= comfy; size -= step) { const fit = attempt(text, size, false); if (fit) return fit; }
  for (let size = comfy; size > smallest; size -= step) { const fit = attempt(text, size, true); if (fit) return fit; }
  const flat = text.replace(/\n/g, ' ');
  return attempt(flat, smallest, true) || { size: smallest, lines: wrap(flat, box / smallest, measure, true).slice(0, Math.floor(box / smallest / 1.15)) };
}

const FONT = 'system-ui, "Segoe UI", sans-serif';
export function drawWords(ctx, size, text) {
  ctx.clearRect(0, 0, size, size);
  if (!text) return;
  ctx.font = `700 100px ${FONT}`;
  const widths = new Map(), measure = value => {
    if (!widths.has(value)) widths.set(value, ctx.measureText(value).width / 100);
    return widths.get(value);
  };
  const { size: height, lines } = layoutWords(text, measure, size * .72);
  ctx.font = `700 ${height}px ${FONT}`; ctx.fillStyle = '#2a1a0e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, size / 2, size / 2 + (i - (lines.length - 1) / 2) * height * 1.15));
}
