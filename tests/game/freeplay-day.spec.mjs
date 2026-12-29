import { test, expect } from '@playwright/test';
import { prepare, login } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const setTime = (page, time) => page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time } });
const dayTime = page => page.evaluate(() => window.moorsteadTest.snapshot().day % 1);

test('freeplay day and night: map time, night sky and both players sleeping', async ({ page, context }, testInfo) => {
  const errors = await prepare(page);
  const other = await context.browser().newContext({ viewport: { width: 800, height: 600 }, serviceWorkers: 'block', baseURL: testInfo.project.use.baseURL });
  const james = await other.newPage(), otherErrors = await prepare(james);
  try {
    await login(page, 'Henry'); await login(james, 'James');
    await setTime(page, .5);
    await expect.poll(() => dayTime(page)).toBeLessThan(.52);
    await expect(page.getByRole('button', { name: '💤 Sleep' })).toBeHidden();
    await page.keyboard.press('KeyN'); await expect(page.locator('.fp-notice')).toContainText('only sleep at night');
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await expect(page.locator('.fp-map-time')).toContainText('Midday · 12:');
    await page.screenshot({ path: testInfo.outputPath('map-midday.png') });
    await page.keyboard.press('KeyM');
    for (const [name, time] of [['dusk', .755], ['night', .9]]) {
      await setTime(page, time); await expect.poll(() => dayTime(page)).toBeGreaterThan(time - .01);
      await page.waitForTimeout(1500); await page.screenshot({ path: testInfo.outputPath(name + '.png') });
    }
    await expect(page.getByRole('button', { name: '💤 Sleep' })).toBeVisible();
    await page.keyboard.press('KeyN'); await expect(page.locator('.fp-sleep')).toContainText('1 of 2 in bed');
    await page.screenshot({ path: testInfo.outputPath('asleep.png') });
    await expect(james.locator('.fp-notice')).toContainText('is in bed. Press N');
    await page.keyboard.press('KeyN'); await expect(page.locator('.fp-sleep')).toBeHidden();
    await page.keyboard.press('KeyN'); await james.getByRole('button', { name: '💤 Sleep' }).click();
    for (const each of [page, james]) {
      await expect(each.locator('.fp-sleep')).toBeHidden({ timeout: 15000 });
      expect(await dayTime(each)).toBeGreaterThan(.26); expect(await dayTime(each)).toBeLessThan(.3);
    }
    await page.screenshot({ path: testInfo.outputPath('morning.png') });
    expect(errors).toEqual([]); expect(otherErrors).toEqual([]);
  } finally { await other.close(); }
});
