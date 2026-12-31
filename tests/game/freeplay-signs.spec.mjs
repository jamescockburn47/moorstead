import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const SIGN = 240, X = 1674, Z = 1780;
const view = (page, ...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);

// Place a sign with the ordinary controls, press R, type, and read it back after a reload and as another player.
test('sign block: press R, type words, and everyone can read them', async ({ page, browser }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .5 } });
  await login(page, 'Henry');
  await view(page, X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
  const ground = await page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [X, Z]);
  await view(page, X + .5, ground + 1, Z + 4.5, 0, -.6);
  await expect.poll(() => page.evaluate(() => !!window.moorsteadTest.target()), { timeout: 15000 }).toBe(true);
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: '1900 Classic', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('menu.png') });
  await page.locator('.fp-catalogue').getByRole('button', { name: 'Sign block', exact: true }).click();
  let revision = (await state(page)).revision;
  await page.getByRole('button', { name: 'Place', exact: true }).click(); await settled(page, ++revision);
  const [at] = await page.evaluate(([x, y, z, id]) => { const out = [];
    for (let i = -8; i <= 8; i++) for (let k = -8; k <= 8; k++) for (let h = -6; h <= 6; h++) if (window.moorsteadTest.cell(x + i, y + h, z + k) === id) out.push([x + i, y + h, z + k]);
    return out; }, [X, ground, Z, SIGN]);
  expect(at).toBeTruthy();
  const front = p => view(p, at[0] + .5, at[1] - .6, at[2] + 3.2, 0, -.15);
  await front(page);
  await expect(page.locator('.fp-talk-hint')).toContainText('Press R to write');
  await page.keyboard.press('KeyR');
  const box = page.getByLabel('What should it say?');
  await expect(box).toBeFocused(); await expect(box).toHaveValue('');
  await page.keyboard.type('Welcome to our <b>castle</b>'); // letters like M, N and R must type, not play
  await page.screenshot({ path: testInfo.outputPath('panel.png') });
  await page.keyboard.press('Enter'); await settled(page, ++revision);
  await expect.poll(async () => (await state(page)).signs.shown).toBe(1);
  await page.waitForTimeout(1200); await page.screenshot({ path: testInfo.outputPath('front.png') });
  await view(page, at[0] + 3.2, at[1] + .4, at[2] + 3.2, .72, -.2); await page.waitForTimeout(800);
  await page.screenshot({ path: testInfo.outputPath('corner.png') });

  // Change it, as a different player who joined later.
  const other = await (await browser.newContext()).newPage(), otherErrors = await prepare(other);
  await login(other, 'James'); await front(other);
  await expect.poll(async () => (await state(other)).signs, { timeout: 60000 }).toMatchObject({ written: 1, shown: 1 });
  await other.keyboard.press('KeyR');
  await expect(other.getByLabel('What should it say?')).toHaveValue('Welcome to our <b>castle</b>');
  await other.getByLabel('What should it say?').fill('Henry & James 🏰');
  await other.getByRole('button', { name: 'Put it on the sign', exact: true }).click();
  await settled(other, ++revision); await settled(page, revision);
  await front(page); await page.waitForTimeout(1200); await page.screenshot({ path: testInfo.outputPath('changed.png') });
  await other.close();

  // Still there after a reload.
  await page.reload(); await page.getByRole('button', { name: /Return as Henry/ }).click();
  await expect.poll(async () => (await state(page))?.ready, { timeout: 45000 }).toBe(true); await front(page);
  await expect.poll(async () => (await state(page)).signs.shown, { timeout: 60000 }).toBe(1);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .95 } });
  await page.waitForTimeout(2500); await page.screenshot({ path: testInfo.outputPath('night.png') });

  // Breaking it takes the words; undo brings them back. R still turns a build elsewhere.
  await page.getByRole('button', { name: 'Break', exact: true }).click(); await settled(page, ++revision);
  await expect.poll(async () => (await state(page)).signs).toMatchObject({ written: 0, shown: 0 });
  await page.getByRole('button', { name: 'Undo', exact: true }).click(); await settled(page, ++revision);
  await expect.poll(async () => (await state(page)).signs).toMatchObject({ written: 1, shown: 1 });
  await view(page, X + 12.5, ground + 4, Z + 12.5, Math.PI, -.4);
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: 'Castle keep', exact: true }).click();
  await expect.poll(async () => (await state(page)).paused).toBe(false);
  await page.keyboard.press('KeyR');
  await expect(page.locator('.fp-selection')).toContainText('90°');
  expect([...errors, ...otherErrors]).toEqual([]);
});

test('sign words ride on a vehicle and return when it is unpacked', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const errors = await prepare(page);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .5 } });
  await login(page, 'James');
  const already = (await state(page)).signs.written; // the other test's sign shares this world
  const send = async (type, fields) => {
    const { revision } = await state(page);
    await expect.poll(() => page.evaluate(([t, f]) => window.moorsteadTest.send(t, f), [type, fields])).toBe(true);
    await settled(page, revision + 1); await page.waitForTimeout(120);
  };
  const x = X + 30, z = Z + 30, y = 50;
  await view(page, x + 1.5, y, z + 5, 0, 0);
  await send('edit', { edits: [[x, y, z, 206], [x + 1, y, z, SIGN], [x + 2, y, z, SIGN]] });
  await send('sign', { pos: [x + 1, y, z], text: 'TAXI' });
  await expect.poll(async () => (await state(page)).signs.written, { timeout: 60000 }).toBe(already + 1);
  await send('vehicle-convert', { core: [x, y, z], from: [x, y, z], to: [x + 2, y, z], mode: 'car' });
  await expect.poll(async () => (await state(page)).signs).toMatchObject({ written: already });
  expect(await page.evaluate(() => window.moorsteadTest.snapshot().signs.shown)).toBeGreaterThan(0);
  await page.waitForTimeout(800); await page.screenshot({ path: testInfo.outputPath('taxi.png') });
  const [vehicle] = (await state(page)).vehicles;
  await send('vehicle-edit', { vehicleId: vehicle.id });
  await expect.poll(async () => (await state(page)).signs).toMatchObject({ written: already + 1 });
  expect(errors).toEqual([]);
});
