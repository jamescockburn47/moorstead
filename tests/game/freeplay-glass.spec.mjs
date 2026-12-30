import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

// Build a glass wall with the ordinary controls, look through it, and check it still stops a player.
test('glass block: a wall you can see through but not walk through', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .5 } });
  await login(page, 'Henry');
  const X = 1674, Z = 1780, GLASS = 239;
  const view = (...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);
  await view(X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
  const ground = await page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [X, Z]);
  await view(X + .5, ground + 3, Z + 4.5, 0, -.75);
  await expect.poll(() => page.evaluate(() => !!window.moorsteadTest.target()), { timeout: 15000 }).toBe(true);
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: '1900 Classic', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('menu.png') });
  await page.getByRole('button', { name: 'Wall', exact: true }).click();
  await page.locator('.fp-catalogue').getByRole('button', { name: 'Glass block', exact: true }).click();
  await page.waitForTimeout(800); await page.screenshot({ path: testInfo.outputPath('before.png') });
  const before = (await state(page)).revision;
  await page.getByRole('button', { name: 'Place', exact: true }).click(); await settled(page, before + 1);
  const cells = await page.evaluate(([x, y, z, id]) => { const out = [];
    for (let i = -8; i <= 8; i++) for (let k = -8; k <= 8; k++) for (let h = -4; h <= 9; h++) if (window.moorsteadTest.cell(x + i, y + h, z + k) === id) out.push([x + i, y + h, z + k]);
    return out; }, [X, ground, Z, GLASS]);
  expect(cells.length).toBe(25);
  await page.waitForTimeout(2500); await page.screenshot({ path: testInfo.outputPath('glass.png') });
  const wall = cells[12];
  await view(wall[0] + 5.5, wall[1] + 1.5, wall[2] + 6.5, .65, -.15); await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('angle.png') });
  // Fly straight at the middle of it: the glass is solid.
  await view(wall[0] + .5, wall[1] - .3, wall[2] + 4, 0, 0);
  const z = async () => (await state(page)).player.z, start = await z();
  await page.keyboard.down('KeyW');
  await expect.poll(z, { timeout: 20000 }).toBeLessThan(start - 1.5);
  await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
  expect(await z(), 'stopped by the glass').toBeGreaterThan(wall[2] + 1);
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: 'One block', exact: true }).click();
  await page.locator('.fp-catalogue').getByRole('button', { name: 'Glass block', exact: true }).click();
  await view(wall[0] + 3.5, wall[1] + .8, wall[2] + 6.5, .4, -.1); await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('close.png') });
  expect(errors).toEqual([]);
});
