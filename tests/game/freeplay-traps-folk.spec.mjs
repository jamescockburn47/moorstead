import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';

// Lay a floor of one trap, put an animal on it and only watch: its own wandering must set
// a trap off. The player hovers out of reach the whole time.
test('animals and villagers set traps off by themselves', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  await login(page, 'Henry');
  const act = async name => {
    const before = (await state(page)).revision;
    await page.getByRole('button', { name, exact: true }).click();
    await settled(page, before + 1);
    return (await state(page)).revision;
  };
  const view = (x, y, z, pitch) => page.evaluate(a => window.moorsteadTest.prepareView(...a), [x, y, z, 0, pitch]);
  const floorOf = async (trap, x, z) => {
    await view(x + .5, 58, z + .5, -1.5);
    await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [x, z]), { timeout: 45000 }).toBe(true);
    const ground = await page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [x, z]);
    await view(x + .5, ground + 6, z + .95, -1.5);
    await page.getByRole('button', { name: 'Build', exact: true }).click();
    await page.getByRole('button', { name: 'Floor', exact: true }).click();
    await page.getByLabel('Brush size').selectOption('7');
    await page.getByRole('button', { name: 'Traps', exact: true }).click();
    await page.locator('.fp-catalogue').getByRole('button', { name: trap, exact: true }).click();
    await act('Place');
    // The brush grows from one corner: aim at the middle, so the animal cannot just step off.
    await view(x + 3.5, ground + 6, z + 3.95, -1.5);
    return page.evaluate(([x, z]) => window.moorsteadTest.surface(x, z), [x + 3, z + 3]);
  };
  const animal = async kind => {
    await page.getByRole('button', { name: 'People', exact: true }).click();
    await page.getByRole('button', { name: /Animals & Pens/ }).click();
    await page.locator(`.fp-npc-card[data-animal-id=${kind}]`).click();
    await page.getByRole('button', { name: 'Place Single Animal', exact: true }).click();
    return act('Place');
  };

  const X = 1674, Z = 1780;
  let top = await floorOf('Cage trap', X, Z);
  await animal('sheep');
  await view(X + 3.5, top + 5, Z + 12, -.5);
  const bars = () => page.evaluate(([x, y, z]) => {
    let n = 0;
    for (let dx = -3; dx <= 10; dx++) for (let dz = -3; dz <= 10; dz++) for (let dy = -1; dy <= 4; dy++) if (window.moorsteadTest.cell(x + dx, y + dy, z + dz) === 236) n++;
    return n;
  }, [X, top, Z]);
  await expect.poll(bars, { message: 'the sheep caged itself', timeout: 60000 }).toBeGreaterThan(10);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('sheep-caged.png') });

  top = await floorOf('Spring trap', X + 24, Z);
  await animal('cow');
  await view(X + 27.5, top + 5, Z + 14, -.2);
  await expect.poll(async () => (await state(page)).population.flying, { timeout: 60000, intervals: [100] }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('cow-flung.png') });
  expect(errors).toEqual([]);
});
