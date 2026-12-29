import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

// Place the trap with the ordinary controls, drop onto it, and look from both players' screens.
test('fire cage trap: shuts a player in burning bars, the other player sees it, and it goes out afterwards', async ({ page, context }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  const other = await context.browser().newContext({ viewport: { width: 960, height: 600 }, serviceWorkers: 'block', baseURL: testInfo.project.use.baseURL });
  const james = await other.newPage(), otherErrors = await prepare(james);
  try {
    await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .5 } });
    await login(page, 'Henry'); await login(james, 'James');
    const X = 1674, Z = 1780, view = (who, ...at) => who.evaluate(a => window.moorsteadTest.prepareView(...a), at);
    const rendered = who => expect.poll(() => who.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
    await view(page, X + .5, 58, Z + .5, 0, -1.5); await view(james, X + .5, 58, Z + 6, 0, -1); await rendered(page); await rendered(james);
    const act = async name => { const before = (await state(page)).revision; await page.getByRole('button', { name, exact: true }).click(); await settled(page, before + 1); };
    const ground = await page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [X, Z]);
    await view(page, X + .5, ground + 5, Z + .95, 0, -1.5);
    await expect.poll(() => page.evaluate(() => window.moorsteadTest.target()?.y), { timeout: 15000 }).toBeGreaterThanOrEqual(ground - 1);
    if (await page.evaluate(() => window.moorsteadTest.target().y) === ground) await act('Break');
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await page.getByRole('button', { name: 'Traps', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath('traps-section.png') });
    await page.locator('.fp-catalogue').getByRole('button', { name: 'Fire cage trap', exact: true }).click();
    await act('Place');
    const built = (await state(page)).revision, top = ground;
    await page.waitForTimeout(1200); expect((await state(page)).revision, 'safe to build').toBe(built);
    await page.getByRole('button', { name: /^Fly/ }).click(); await settled(page, built + 1);
    await expect(page.locator('.fp-hud.fp-burning')).toBeVisible();
    expect(await page.evaluate(([x, y, z]) => window.moorsteadTest.cell(x, y, z), [X + 1, top + 1, Z])).toBe(238);
    await page.waitForTimeout(800); await page.screenshot({ path: testInfo.outputPath('inside.png') });
    await view(james, X + 4, top + 4, Z + 6.5, .52, -.28);
    await expect.poll(async () => (await state(james)).alight, { timeout: 20000 }).toBeGreaterThan(0);
    await james.waitForTimeout(1500); await james.screenshot({ path: testInfo.outputPath('outside.png') });
    // Out of the cage: the flames die down, for both of them.
    await view(page, X + 12, top + 6, Z + 12, .8, -.4);
    await expect(page.locator('.fp-hud.fp-burning')).toHaveCount(0, { timeout: 60000 });
    // A monster in its place.
    await page.evaluate(([x, y, z]) => window.moorsteadTest.monster(2, x + .5, y, z + .5), [X, top + 1, Z]);
    await view(page, X + 3.5, top + 3.6, Z + 5, .55, -.3);
    await expect.poll(async () => (await state(page)).alight, { timeout: 20000 }).toBeGreaterThan(0);
    await page.waitForTimeout(1500); await page.screenshot({ path: testInfo.outputPath('monster.png') });
    expect(errors).toEqual([]); expect(otherErrors).toEqual([]);
  } finally { await other.close(); }
});
