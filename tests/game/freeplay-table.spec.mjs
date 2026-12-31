import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const TABLE = 241, CHAIR = 242, PIE = 243, X = 1674, Z = 1780;
const view = (page, ...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);
const cell = (page, ...at) => page.evaluate(a => window.moorsteadTest.cell(...a), at);

// Lay a table with the ordinary controls, sit down with R, eat, and see the other player sitting too.
test('table and chair: sit down with R, put food on the table and eat it', async ({ page, browser }, testInfo) => {
  test.setTimeout(240000);
  const shot = (name, who = page) => who.waitForTimeout(1200).then(() => who.screenshot({ path: testInfo.outputPath(name + '.png') }));
  const errors = await prepare(page);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .5 } });
  await login(page, 'Henry');
  await view(page, X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
  const y = 52, send = async edits => {
    const { revision } = await state(page);
    await expect.poll(() => page.evaluate(e => window.moorsteadTest.edit(e), edits)).toBe(true); await settled(page, revision + 1);
    await page.waitForTimeout(150); // the server spaces out shared actions
  };
  const floor = []; for (let i = -3; i <= 4; i++) for (let k = -4; k <= 3; k++) floor.push([X + i, y - 1, Z + k, 8]);
  await send(floor);
  // Two tables make one long one; chairs all round, and a lone table with four chairs.
  await send([[X, y, Z, TABLE], [X + 1, y, Z, TABLE], [X, y, Z + 1, CHAIR], [X + 1, y, Z + 1, CHAIR], [X, y, Z - 1, CHAIR], [X + 2, y, Z, CHAIR]]);
  await view(page, X + 3.6, y + 1.6, Z + 3.4, .75, -.55); await shot('laid');
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: 'Table & Food', exact: true }).click(); await shot('menu');
  await page.locator('.fp-catalogue').getByRole('button', { name: 'Pie', exact: true }).click();

  // Aiming at the side of the table still puts the pie on top.
  await view(page, X - 2.2, y + .2, Z + .5, -Math.PI / 2, -.4);
  await expect.poll(() => page.evaluate(() => window.moorsteadTest.target()?.x)).toBe(X);
  let { revision } = await state(page);
  await page.getByRole('button', { name: 'Place', exact: true }).click(); await settled(page, ++revision);
  expect(await cell(page, X, y + 1, Z)).toBe(PIE);
  await send([[X + 1, y + 1, Z, 245]]); revision++;

  await view(page, X + .5, y, Z + 3.2, 0, -.5);
  await expect(page.locator('.fp-talk-hint')).toContainText('Press R to sit down'); await shot('before');
  await page.keyboard.press('KeyR');
  await expect.poll(async () => (await state(page)).dining.seat).toMatchObject({ x: 0, z: -1, chair: [X, y, Z + 1] });
  await expect(page.locator('.fp-talk-hint')).toContainText('eat the pie'); await shot('seated');

  const other = await (await browser.newContext()).newPage(), otherErrors = await prepare(other);
  await login(other, 'James'); await view(other, X - 2.4, y + .6, Z + 2.6, -.95, -.3);
  await expect.poll(() => cell(other, X, y, Z), { timeout: 60000 }).toBe(TABLE);
  await other.waitForTimeout(4000); await shot('other-player-sees', other);
  // James cannot take Henry's chair, but has one of their own.
  await view(other, X + .5, y, Z - 2.4, Math.PI, -.4);
  await other.keyboard.press('KeyR');
  await expect.poll(async () => (await state(other)).dining.seat?.chair).toEqual([X, y, Z - 1]); await shot('face-to-face', other);
  await other.close();

  await page.keyboard.press('KeyR'); await settled(page, ++revision);
  await expect.poll(async () => (await state(page)).dining.eaten).toBe(1);
  expect(await cell(page, X, y + 1, Z)).toBe(0);
  await expect(page.locator('.fp-talk-hint')).toContainText('eat the cake');
  await page.getByRole('button', { name: '😋 Eat', exact: true }).click(); await settled(page, ++revision); // as on a tablet
  await expect.poll(async () => (await state(page)).dining.eaten).toBe(2);
  await page.keyboard.press('KeyW', { delay: 200 });
  await expect.poll(async () => (await state(page)).dining.seat).toBe(null);
  expect((await state(page)).player.z).toBeGreaterThan(Z + 1.9);
  await expect.poll(() => page.evaluate(() => window.moorsteadTest.send('undo'))).toBe(true); await settled(page, ++revision);
  expect(await cell(page, X + 1, y + 1, Z)).toBe(245);
  await send([[X - 1, y, Z - 3, TABLE], [X - 1, y, Z - 4, CHAIR], [X - 1, y, Z - 2, CHAIR], [X - 2, y, Z - 3, CHAIR], [X, y, Z - 3, CHAIR],
    [X - 1, y + 1, Z - 3, 246], [X, y + 1, Z, 244]]);
  await view(page, X + 1.6, y + 1.8, Z - .4, .75, -.7); await shot('all-sorts');
  expect([...errors, ...otherErrors]).toEqual([]);
});
