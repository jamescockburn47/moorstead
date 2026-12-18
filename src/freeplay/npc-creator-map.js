// Interactive clickable village map picker for choosing where a new person lives.
import { fitMap, projectMap } from './map-math.js';
import { indoorFloorAt } from './population-ground.js';
import { element } from './ui.js';

export function mountVillageHomePicker(parent, game, draft, onChange) {
  let zoom = 'village'; // 'village' (close 96m span) or 'wide' (240m span)
  const controls = element('div', 'fp-creator-subrow', null, parent);
  const status = element('p', 'fp-creator-hint', '', parent);
  const canvas = element('canvas', 'fp-map-canvas fp-home-map', null, parent);
  canvas.width = 560;
  canvas.height = 300;
  canvas.setAttribute('aria-label', 'Click on the map to choose where your person lives');

  const btn = (label, fn) => {
    const el = element('button', '', label, controls);
    el.type = 'button';
    el.addEventListener('click', fn);
    return el;
  };
  btn('Zoom: Village', () => { zoom = 'village'; draw(); });
  btn('Zoom: Wide', () => { zoom = 'wide'; draw(); });
  btn('Use where I stand', () => {
    const p = game.player.pos;
    const x = Math.round(p.x), z = Math.round(p.z);
    const y = Math.max(2, Math.min(62, Math.floor(p.y)));
    draft.home = [x, y, z];
    onChange?.(draft.home);
    draw();
  });

  let activeFrame = null;

  function computeFrame() {
    const pts = [game.player.pos];
    if (game.homeBase?.pos) pts.push(game.homeBase.pos);
    if (draft.home) pts.push({ x: draft.home[0], z: draft.home[2] });
    for (const m of (game.population?.customList?.() || []).slice(0, 12)) {
      if (m.home) pts.push({ x: m.home.x, z: m.home.z });
    }
    return fitMap(zoom === 'village' ? [game.player.pos] : pts, {
      width: canvas.width, height: canvas.height, padding: 28,
      minSpan: zoom === 'village' ? 96 : 240,
    });
  }

  function draw() {
    const frame = computeFrame();
    if (!frame) return;
    activeFrame = frame;
    const ctx = canvas.getContext('2d');
    const geo = game.world?.gen?.geo;
    const cols = 35, rows = 20;
    const cw = canvas.width / cols, ch = canvas.height / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = frame.cx + (canvas.height / 2 - (r + 0.5) * ch) / frame.scale;
        const wz = frame.cz + ((c + 0.5) * cw - canvas.width / 2) / frame.scale;
        const h = game.world?.surfaceY?.(wx, wz) ?? geo?.height?.(wx, wz) ?? 30;
        ctx.fillStyle = h <= 22 ? '#577f88' : h >= 42 ? '#817176' : h >= 33 ? '#736d55' : '#667956';
        ctx.fillRect(c * cw, r * ch, cw + 1, ch + 1);
      }
    }
    if (geo?.railPaths) {
      ctx.strokeStyle = '#c8b686'; ctx.lineWidth = 2;
      for (const { path } of geo.railPaths()) {
        ctx.beginPath();
        path.pts.forEach((pt, i) => {
          const q = projectMap(pt, frame);
          if (q) { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
        });
        ctx.stroke();
      }
    }
    if (geo?.villages) {
      ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
      for (const v of geo.villages) {
        const q = projectMap(v, frame);
        if (!q || q.x < 0 || q.x > canvas.width || q.y < 14 || q.y > canvas.height - 10) continue;
        ctx.fillStyle = '#f3e6c4'; ctx.fillRect(q.x - 2, q.y - 2, 4, 4);
        ctx.strokeStyle = '#1f3632'; ctx.lineWidth = 3;
        ctx.strokeText(v.name, q.x, q.y - 7); ctx.fillText(v.name, q.x, q.y - 7);
      }
    }
    // Existing custom homes
    for (const m of (game.population?.customList?.() || [])) {
      if (!m.home || m.spawner) continue;
      const q = projectMap({ x: m.home.x, z: m.home.z }, frame);
      if (!q || q.x < 6 || q.x > canvas.width - 6 || q.y < 6 || q.y > canvas.height - 6) continue;
      ctx.fillStyle = '#9fe2f0'; ctx.strokeStyle = '#132d32'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(q.x, q.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Player dot
    const pq = projectMap(game.player.pos, frame);
    if (pq) {
      ctx.fillStyle = '#fff5d0'; ctx.strokeStyle = '#132d32'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(pq.x, pq.y, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Selected home pin
    if (draft.home) {
      const hq = projectMap({ x: draft.home[0], z: draft.home[2] }, frame);
      if (hq) {
        ctx.fillStyle = '#ffbf3f'; ctx.strokeStyle = '#2c1d08'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(hq.x, hq.y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
        ctx.strokeStyle = '#132d32'; ctx.lineWidth = 3.5;
        ctx.strokeText('🏠 Home', hq.x, hq.y - 13);
        ctx.fillStyle = '#ffe99c';
        ctx.fillText('🏠 Home', hq.x, hq.y - 13);
      }
      status.textContent = `Home chosen at (${draft.home[0]}, ${draft.home[2]}) — click anywhere on the map to move it.`;
    } else {
      status.textContent = 'Click anywhere on the village map to choose where your person lives!';
    }
  }

  canvas.addEventListener('click', (e) => {
    if (!activeFrame) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const wx = Math.round(activeFrame.cx + (canvas.height / 2 - py) / activeFrame.scale);
    const wz = Math.round(activeFrame.cz + (px - canvas.width / 2) / activeFrame.scale);
    const indoorY = game.world ? indoorFloorAt(game.world, wx, wz, Math.floor(game.player.pos.y)) : null;
    const geoH = game.world?.surfaceY?.(wx, wz) ?? game.world?.gen?.geo?.height?.(wx, wz) ?? 32;
    const wy = indoorY != null ? indoorY : Math.max(2, Math.min(62, Math.round(geoH) + 1));
    draft.home = [wx, wy, wz];
    onChange?.(draft.home);
    draw();
  });

  draw();
}
