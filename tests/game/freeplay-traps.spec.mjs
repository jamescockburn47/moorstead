import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';

// Build each trap with the ordinary controls, looking straight down from the air, then
// switch flight off and drop onto it. Only the starting viewpoint is prepared.
test('traps: own Build section, safe to build, sprung by standing on them', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  await login(page, 'Henry');
  const cell = (x, y, z) => page.evaluate(([x, y, z]) => window.moorsteadTest.cell(x, y, z), [x, y, z]);
  const act = async name => {
    const before = (await state(page)).revision;
    await page.getByRole('button', { name, exact: true }).click();
    await settled(page, before + 1);
  };
  const pick = async (name, section = 'Traps') => {
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await page.getByRole('button', { name: section, exact: true }).click();
    if (section === 'Traps') await expect(page.getByText('TNT trap: dig a hole')).toBeVisible();
    await page.locator('.fp-catalogue').getByRole('button', { name, exact: true }).click();
  };
  const above = async (x, z, up = 5) => {
    await page.evaluate(([x, z]) => window.moorsteadTest.prepareView(x + .5, 58, z + .5, 0, -1.5), [x, z]);
    await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [x, z]), { timeout: 45000 }).toBe(true);
    const ground = await page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [x, z]);
    await page.evaluate(([x, y, z]) => window.moorsteadTest.prepareView(x + .5, y, z + .95, 0, -1.5), [x, ground + up, z]);
    const aimed = () => page.evaluate(() => window.moorsteadTest.target()?.y);
    await expect.poll(aimed, { timeout: 15000 }).toBeGreaterThanOrEqual(ground - 1);
    if (await aimed() === ground) await act('Break'); // clear heather first
    expect(await aimed()).toBe(ground - 1);
    return ground - 1;
  };
  const drop = async () => { await page.getByRole('button', { name: /^Fly/ }).click(); };

  const X = 1674, Z = 1780, top = await above(X, Z);
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByRole('button', { name: 'Traps', exact: true }).click();
  await expect(page.locator('.fp-catalogue button')).toHaveCount(11);
  await page.screenshot({ path: testInfo.outputPath('traps-section.png') });
  await page.locator('.fp-catalogue').getByRole('button', { name: 'TNT barrel', exact: true }).click();
  for (let i = 0; i < 3; i++) await act('Break');
  await act('Place');
  await pick('Pressure plate'); await act('Place');
  await page.evaluate(([x, y, z]) => window.moorsteadTest.prepareView(x + .5, y + 1.6, z + 2.6, 0, -1.05), [X, top, Z]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('plate-in-hole.png') });
  await page.evaluate(([x, y, z]) => window.moorsteadTest.prepareView(x + .5, y, z + .95, 0, -1.5), [X, top + 6, Z]);
  await pick('Planks', '1900 Classic'); await act('Place');
  expect([await cell(X, top - 2, Z), await cell(X, top - 1, Z)]).toEqual([213, 230]);
  const covered = await cell(X, top, Z); expect(covered).not.toBe(0);
  const built = (await state(page)).revision;
  await page.waitForTimeout(1500);
  expect((await state(page)).revision, 'building it does not set it off').toBe(built);
  await drop();
  await settled(page, built + 1);
  expect([await cell(X, top - 2, Z), await cell(X, top, Z)], 'standing on it blows a crater').toEqual([0, 0]);
  await page.screenshot({ path: testInfo.outputPath('tnt-trap.png') });

  const CX = X + 24, ctop = await above(CX, Z);
  await pick('Cage trap'); await act('Place');
  const before = (await state(page)).revision;
  await drop(); await settled(page, before + 1);
  expect(await cell(CX + 1, ctop + 2, Z)).toBe(236);
  await page.waitForTimeout(1500);
  await page.evaluate(([x, y, z]) => window.moorsteadTest.prepareView(x + .5, y + 4, z + 7, 0, -.35), [CX, ctop, Z]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('cage.png') });

  // A row of every trap block, for the eye.
  const RX = CX + 16, rtop = await above(RX, Z);
  const names = ['Pressure plate', 'Trick floor', 'Spring trap', 'Sticky trap', 'Sheep trap', 'Cage bars'];
  for (let i = 0; i < names.length; i++) { await above(RX + i, Z); await pick(names[i]); await act('Place'); }
  await page.evaluate(([x, y, z]) => window.moorsteadTest.prepareView(x + 3, y + 3, z + 5, 0, -.45), [RX, rtop, Z]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('trap-blocks.png') });
  expect(errors).toEqual([]);
});
