import { test, expect } from '@playwright/test';
import { prepare, login, state } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const setTime = (page, time) => page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time } });
const monsters = async page => (await state(page)).monsters;

// Line all six kinds up in the open and photograph them from the front.
async function photograph(page, path) {
  await page.evaluate(() => {
    const { surface, prepareView, monster, snapshot } = window.moorsteadTest, p = snapshot().player;
    // The flattest strip nearby, so nobody is stood in a tree or a beck.
    let best = null, rough = Infinity;
    for (let dx = -24; dx <= 24; dx += 3) for (let dz = -24; dz <= 24; dz += 3) {
      const x = Math.floor(p.x + dx), z = Math.floor(p.z + dz), ys = [];
      for (let i = 0; i < 9; i++) for (let k = 0; k < 6; k++) ys.push(surface(x + i, z + k));
      const spread = Math.max(...ys) - Math.min(...ys);
      if (spread < rough) { rough = spread; best = { x, z, y: Math.max(...ys) + 1 }; }
    }
    for (let i = 0; i < 6; i++) monster(i, best.x + .5 + i * 1.6, best.y, best.z + .5);
    prepareView(best.x + 4.5, best.y + .3, best.z + 6, 0, -.12);
  });
  await page.waitForTimeout(900); await page.screenshot({ path });
}

// Every free monster has either got well away or stopped where it is, and none has shrunk away.
async function morning(page) {
  let before = null;
  await expect.poll(async () => {
    const { list } = await monsters(page), p = (await state(page)).player;
    expect(list.filter(m => m.mood === 4)).toEqual([]);
    const free = list.filter(m => m.mood !== 3 && Math.hypot(m.x - p.x, m.z - p.z) < 30).map(m => [m.kind, Math.round(m.x), Math.round(m.z)].join());
    const settled = free.every(m => before?.includes(m)); before = free; return settled;
  }, { timeout: 120000, intervals: [2500] }).toBe(true);
}

test('freeplay monsters: come at night, are shared, catch, can be switched off for one player, and run away at dawn', async ({ page, context }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  const other = await context.browser().newContext({ viewport: { width: 800, height: 600 }, serviceWorkers: 'block', baseURL: testInfo.project.use.baseURL });
  const james = await other.newPage(), otherErrors = await prepare(james);
  try {
    await setTime(page, .5);
    await login(page, 'Henry'); await login(james, 'James');
    await page.waitForTimeout(3000); expect((await monsters(page)).list).toEqual([]);
    for (const each of [page, james]) {
      await each.getByRole('button', { name: 'Menu', exact: true }).click();
      await each.getByLabel(/Monsters leave me alone/).check(); await each.getByRole('button', { name: 'Back to play' }).click();
    }
    await setTime(page, .85);
    await expect.poll(async () => (await monsters(page)).own, { timeout: 60000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await monsters(james)).list.some(m => !m.mine), { timeout: 30000 }).toBe(true);
    await photograph(page, testInfo.outputPath('all-six.png'));
    expect((await monsters(page)).hearts).toBe(5);

    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByLabel(/Monsters leave me alone/).uncheck(); await page.getByRole('button', { name: 'Back to play' }).click();
    // Stand in the open, where the picture was taken, with something close by.
    await page.evaluate(() => {
      const { prepareView, monster, snapshot } = window.moorsteadTest, p = snapshot().player;
      prepareView(p.x, p.y, p.z - 3, 0, 0); monster(5, p.x + 2.5, p.y, p.z - 3);
    });
    await page.keyboard.press('KeyF');
    await expect.poll(async () => (await monsters(page)).hearts, { timeout: 30000, intervals: [50] }).toBeLessThan(5);
    await expect(page.locator('.fp-hearts')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('caught.png') });
    expect((await monsters(james)).hearts).toBe(5);

    await setTime(page, .3);
    await expect(page.locator('.fp-notice')).toContainText('running away to hide');
    // They used to shrink away on the spot after three seconds.
    await expect.poll(async () => (await monsters(page)).list.every(m => m.mood === 2 || m.mood === 3), { timeout: 10000 }).toBe(true);
    for (let i = 0; i < 5; i++) {
      const { list } = await monsters(page);
      if (i < 3) expect(list.length).toBeGreaterThan(0);
      expect(list.filter(m => m.mood !== 2 && m.mood !== 3)).toEqual([]);
      if (i === 1) await page.screenshot({ path: testInfo.outputPath('running-away.png') });
      await page.waitForTimeout(2000);
    }
    await morning(page); await morning(james);
    expect(errors).toEqual([]); expect(otherErrors).toEqual([]);
  } finally { await other.close(); }
});

test('freeplay monsters: one in a cage is still there in the morning and after coming back', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const errors = await prepare(page);
  await setTime(page, .85); await login(page, 'Henry');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByLabel(/Monsters leave me alone/).check(); await page.getByRole('button', { name: 'Back to play' }).click();
  // A real cage: the trap in the ground, with the bars it makes, then a boggart inside it.
  const at = await page.evaluate(() => {
    const { surface, edit, snapshot, prepareView } = window.moorsteadTest, p = snapshot().player;
    const x = Math.floor(p.x) + 3, z = Math.floor(p.z) - 6, y = Math.max(...[-1, 0, 1].flatMap(i => [-1, 0, 1].map(k => surface(x + i, z + k)))) + 1;
    const edits = [];
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
      edits.push([x + i, y, z + k, i || k ? 1 : 234]);
      for (let h = 1; h <= 3; h++) edits.push([x + i, y + h, z + k, h === 3 || (i && k) || (h === 1 && (i || k)) ? 236 : 0]);
    }
    prepareView(x + .5, y + 2.2, z + 6, 0, -.12);
    return { sent: edit(edits), x, y: y + 1, z };
  });
  expect(at.sent).toBeTruthy();
  await expect.poll(() => page.evaluate(a => window.moorsteadTest.cell(a.x + 1, a.y, a.z), at)).toBe(236);
  await page.evaluate(a => window.moorsteadTest.monster(0, a.x + .5, a.y, a.z + .5), at);
  const caged = async () => (await monsters(page)).list.filter(m => m.mood === 3 && Math.hypot(m.x - at.x - .5, m.z - at.z - .5) < 1).length;
  await expect.poll(caged, { timeout: 20000 }).toBe(1);
  await setTime(page, .3);
  await expect(page.locator('.fp-notice')).toContainText('running away to hide');
  await morning(page);
  await page.waitForTimeout(6000); expect(await caged()).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('morning.png') });
  await page.reload();
  await page.getByRole('button', { name: 'Return as Henry', exact: true }).click();
  await expect.poll(async () => (await state(page))?.ready, { timeout: 45000 }).toBe(true);
  await expect.poll(caged, { timeout: 20000 }).toBe(1);
  expect(errors).toEqual([]);
});
