import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';

// Two animals placed by hand are walked into each other: they must bounce, never merge.
test('animals bounce off each other', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const errors = await prepare(page);
  await login(page, 'Henry');
  const X = 1674, Z = 1780;
  const view = (...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);
  await view(X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 45000 }).toBe(true);
  const ground = await page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [X, Z]);
  for (const [kind, dx] of [['sheep', 0], ['cow', 6]]) {
    await view(X + dx + .5, ground + 6, Z + .95, 0, -1.5);
    await page.getByRole('button', { name: 'People', exact: true }).click();
    await page.getByRole('button', { name: /Animals & Pens/ }).click();
    await page.locator(`.fp-npc-card[data-animal-id=${kind}]`).click();
    await page.getByRole('button', { name: 'Place Single Animal', exact: true }).click();
    const before = (await state(page)).revision;
    await page.getByRole('button', { name: 'Place', exact: true }).click();
    await settled(page, before + 1);
  }
  const pair = ([x, z]) => window.moorsteadTest.animals().filter(m => m.custom && Math.hypot(m.pos.x - x, m.pos.z - z) < 30);
  await expect.poll(() => page.evaluate(`(${pair})([${X},${Z}]).length`)).toBe(2);
  await view(X + 3.5, ground + 3.2, Z + 8.5, 0, -.3);
  await page.waitForTimeout(800); // the camera and light settle
  await page.screenshot({ path: testInfo.outputPath('before.png') });

  // Watch every frame from inside the page, so a brief overlap cannot slip past.
  await page.evaluate(`(() => {
    const [a, b] = (${pair})([${X},${Z}]), log = window.bumpLog = { least: 99, most: 0, hit: false };
    const go = (m, o) => { m.state = 'stroll'; m.timer = 60; m.path = null; m.goal = { x: o.pos.x, y: o.pos.y, z: o.pos.z }; };
    const watch = () => {
      const gap = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
      if (a.bounce && b.bounce) log.hit = true;
      if (!log.hit) { go(a, b); go(b, a); } else log.most = Math.max(log.most, gap);
      log.least = Math.min(log.least, gap);
      requestAnimationFrame(watch);
    };
    watch();
  })()`);
  await expect.poll(() => page.evaluate(() => window.bumpLog.hit), { timeout: 40000, intervals: [60] }).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('bump.png') });
  await page.waitForTimeout(700);
  await page.screenshot({ path: testInfo.outputPath('after.png') });
  const log = await page.evaluate(() => window.bumpLog);
  expect(log.least).toBeGreaterThan(.95);
  expect(log.most).toBeGreaterThan(log.least + .5);
  expect((await state(page)).population.bumps).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
