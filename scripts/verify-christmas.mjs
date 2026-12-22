// Exercise a built game in a disposable browser profile. Run against local Vite preview only.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const server = await preview({ preview: { host: '127.0.0.1', port: 4193 } });
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  page.on('websocket', ws => errors.push(ws.url()));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base || /^\/(dash|brain|api)\//.test(url.pathname)) {
      errors.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    window.AudioContext = window.webkitAudioContext = undefined;
  });
  await page.goto(base + '/?christmas');
  const save = write => page.evaluate(seed => new Promise((resolve, reject) => {
    const req = indexedDB.open('moorcraft', 1);
    req.onupgradeneeded = () => { for (const key of ['meta','chunks']) req.result.createObjectStore(key); };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['meta','chunks'], seed ? 'readwrite' : 'readonly');
      const meta = tx.objectStore('meta'), chunks = tx.objectStore('chunks');
      if (seed) { meta.put({ savedAt: 1275 }, 'game'); chunks.put('untouched', '0,0'); }
      const a = meta.get('game'), b = chunks.getAll();
      tx.oncomplete = () => { db.close(); resolve([a.result, b.result]); };
      tx.onabort = () => reject(tx.error);
    };
  }), write);
  const old = await save(true);
  assert.equal(await page.evaluate(() => !!game.world), false);
  await page.locator('.express-start button').tap();
  const ready = () => page.waitForFunction(() => game.state === 'playing', null, { timeout: 60000 });
  await ready();
  await page.evaluate(async () => {
    game.pingTimer = game.autosaveTimer = 0;
    await game.saveNow();
    const c = game.christmasExpress;
    const f = c.fathers[0].pos, p = game.player.pos;
    if ((p.x-f.x)*Math.sin(game.player.yaw)+(p.z-f.z)*Math.cos(game.player.yaw) < 2) throw Error('Facing away from Father Christmas');
  });
  await page.keyboard.press('e');
  await page.locator('.express-action').tap();
  await page.waitForFunction(() => game.christmasExpress.trainMode === 'run');
  // Follow only the visible cues, with Web Audio disabled.
  await page.evaluate(() => {
    const order = [];
    window.bellOrder = order;
    document.querySelector('.express-play').click();
    const msg = document.querySelector('.round-message');
    const observer = new MutationObserver(() => {
      const note = /^Bell (\d)/.exec(msg.textContent);
      if (note) order.push(Number(note[1])-1);
      if (msg.textContent.startsWith('Your turn')) observer.disconnect();
    });
    observer.observe(msg, { childList:true });
  });
  await page.waitForFunction(() => document.querySelector('.round-message').textContent.startsWith('Your turn'));
  const order = await page.evaluate(() => window.bellOrder);
  assert.equal(order.length, 3);
  for (const note of order) await page.locator('.round-options button').nth(note).tap();
  assert.equal(await page.evaluate(() => game.christmasExpress.stamps.size), 1);
  await page.keyboard.press('Escape');
  await page.locator('.express-round').waitFor({state:'detached'});
  await page.keyboard.press('b');
  await page.keyboard.press('Escape');
  await page.locator('[data-view=overhead]').tap();
  assert.equal(await page.evaluate(() => game.rideView), 'overhead');
  await page.locator('[data-view=seat]').tap();
  // Advance the real train controller without waiting for every rendered frame.
  for (let leg = 1; leg <= 4; leg++) {
    const state = await page.evaluate(() => {
      const c = game.christmasExpress, geo = game.world.gen.geo;
      if (game.state !== 'riding') throw Error('Lost the train');
      for (let i=0; i<3000; i++) {
        c.stepTrain(.05, geo);
        if (c.trainMode === 'dwell') break;
      }
      c.update(.016);
      return [c.routeCursor,c.trainMode,c.stations[c.stationIdx].name];
    });
    console.log('Arrived', state);
    assert.deepEqual(state.slice(0,2), [leg, 'dwell']);
    if (leg === 1) {
      await page.locator('.express-skip').tap();
      await page.locator('.express-close').tap();
    }
    await page.keyboard.press('b');
    if (leg === 4) break;
    await page.waitForFunction(() => {
      const c = game.christmasExpress;
      const pr = c.parcels.find(x=>x.stIdx === c.stationIdx);
      return pr._verifiedLoaded;
    }, null, {timeout: 90000});
    if (leg === 1) {
      await page.locator('.express-play').tap();
      for (let i=0; i<3; i++) {
        const town = await page.locator('.post-letter b').innerText();
        await page.locator('.round-options button').filter({hasText:town}).tap();
      }
      assert.equal(await page.evaluate(() => game.christmasExpress.stamps.size),2);
      await page.locator('.express-close').tap();
    }
    await page.evaluate(() => {
      const c = game.christmasExpress;
      const pr = c.parcels.find(x=>x.stIdx === c.stationIdx);
      game.player.pos = {...pr.pos};
      c.update(.016);
      c.talkToFatherChristmas();
      if (c.completed || c.cardEl) throw Error('Early postcard');
      c._hop();
    });
  }
  await page.keyboard.press('e');
  await page.locator('.express-dialog').waitFor();
  assert.equal(await page.evaluate(() => game.christmasExpress.found.size),3);
  assert.match(await page.locator('dialog').innerText(), /All three parcels/);
  assert.match(await page.locator('dialog').innerText(), /2\/7/);
  for (const count of [0,2,3]) {
    await page.evaluate(n => {
      const c = game.christmasExpress;
      c._closeCard();
      c.completed = false;
      c.found = new Set(c.parcels.slice(0,n).map(p=>p.id));
      c.talkToFatherChristmas();
    },count);
    assert.equal(await page.locator('.express-gold').count(),count===3?1:0);
    assert.match(await page.locator('dialog').innerText(),/Happy Christmas/);
  }
  await page.locator('.express-action').tap();
  await ready();
  assert.equal(await page.evaluate(() => game.christmasExpress.found.size), 0);
  await page.reload();
  assert.deepEqual(await save(false), old);
  assert.deepEqual(errors, []);
  console.log('PASS Christmas Express, silent mode, station progression, postcards, replay, backend isolation and save preservation');
} finally {
  await browser.close();
  server.httpServer.close();
}
