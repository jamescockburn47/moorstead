// Plants, rails and lanes once blinked out whenever anybody changed any block, and people and
// animals once turned black when the browser restarted its graphics. Neither may come back.
import { test, expect } from '@playwright/test';
import { prepare, login } from './freeplay-helpers.mjs';

const catchGame = page => page.evaluate(async () => {
  const { FreeplayScenery } = await import('/src/freeplay/scenery.js'), P = FreeplayScenery.prototype, update = P.update;
  P.update = function (dt) { window.__scenery = this; return update.call(this, dt); };
});
const lookAt = (page, x, z, up, yaw, pitch) => page.evaluate(([x, z, up, yaw, pitch]) => {
  const t = window.moorsteadTest; t.prepareView(x, (t.surface(x, z) ?? 40) + up, z, yaw, pitch);
}, [x, z, up, yaw, pitch]);

test('plants, rails and lanes stay on screen while blocks change', async ({ page }) => {
  await prepare(page); await login(page, 'Henry'); await catchGame(page);
  const x = 1644, z = 1648; await lookAt(page, x, z, 8, 1.57, -.25);
  await page.waitForFunction(() => {
    const s = window.__scenery;
    return s?.flora?.meshes.length && !s.flora._pending && s.rails.meshes.length && s.roads.meshes.length;
  }, null, { timeout: 40000 });
  await page.waitForTimeout(4000);
  const seen = await page.evaluate(async ([x, z]) => {
    const s = window.__scenery, t = window.moorsteadTest;
    const count = layer => layer.meshes.reduce((n, m) => n + (m.isInstancedMesh ? m.count : 1), 0);
    const now = () => ({ flora: count(s.flora), rails: count(s.rails), roads: count(s.roads) });
    const before = now(), low = { ...before }, ground = t.surface(x + 6, z + 6);
    let gaps = 0, frames = 0, sent = 0, placed = 0, next = performance.now();
    const until = performance.now() + 6000;
    while (performance.now() < until) {
      if (performance.now() >= next && sent < 10) { // a block in the air, then one dug from the turf
        t.edit([sent % 2 ? [x + 6 + sent, ground - 1, z + 6, 0] : [x + 6 + sent, ground + 9, z + 6, 1]]);
        sent++; next += 450;
      }
      await new Promise(requestAnimationFrame);
      const n = now(); frames++;
      if (!n.flora || !n.rails || !n.roads) gaps++;
      for (const k in low) low[k] = Math.min(low[k], n[k]);
    }
    for (let i = 0; i < 10; i++) if (t.cell(x + 6 + i, i % 2 ? ground - 1 : ground + 9, z + 6) === (i % 2 ? 0 : 1)) placed++;
    return { before, low, gaps, frames, placed };
  }, [x, z]);
  console.log('STEADY', process.env.TAG || '', JSON.stringify(seen));
  expect(seen.placed).toBe(10);
  expect(seen.gaps, 'frames with something missing').toBe(0);
  expect(seen.low.flora).toBeGreaterThan(seen.before.flora * .9);
});

test('people and animals keep their colours when graphics restart', async ({ page, browser }) => {
  await prepare(page); await login(page, 'Henry'); await catchGame(page);
  await lookAt(page, 1644, 1648, 8, 1.57, -.25); await page.waitForTimeout(4000);
  // How many painted textures are there, and how many are blank (one spare label always is)?
  const paint = () => page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d', { willReadFrequently: true }), seen = new Set(); let blank = 0;
    window.__scenery.game.scene.traverse(o => { for (const m of [o.material].flat()) {
      const image = m?.map?.isCanvasTexture && m.map.image; if (!image || seen.has(image)) continue;
      seen.add(image); g.clearRect(0, 0, 32, 32); g.drawImage(image, 0, 0, 32, 32);
      if (!g.getImageData(0, 0, 32, 32).data.some(Boolean)) blank++;
    } });
    return { seen: seen.size, blank };
  });
  const before = await paint(); expect(before.seen).toBeGreaterThan(3);
  const lost = page.evaluate(() => new Promise(done => document.querySelector('canvas').addEventListener('webglcontextrestored', () => done(true), { once: true })));
  const cdp = await browser.newBrowserCDPSession(); await cdp.send('Browser.crashGpuProcess').catch(() => {});
  expect(await lost).toBe(true); await page.waitForTimeout(1500);
  expect(await paint()).toEqual(before);
  await expect(page.getByText('Reload to return to the saved world')).toBeHidden();
  expect(await page.evaluate(() => window.__scenery.game.paused)).toBe(false);
});
