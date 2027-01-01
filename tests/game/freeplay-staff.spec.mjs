import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const TABLE = 241, CHAIR = 242, X = 1674, Z = 1780, y = 52;
const view = (page, ...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);

// Ask a villager to be a waiter: they look after the guests by themselves, and keep the job.
test('a villager asked to be a waiter takes orders, serves them and still has the job after a reload', async ({ page }, testInfo) => {
  test.setTimeout(300000);
  const shot = name => page.screenshot({ path: testInfo.outputPath(name + '.png') });
  const clock = time => page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time } });
  const errors = await prepare(page);
  await clock(.47); await login(page, 'Henry');
  await view(page, X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
  const send = async (type, fields) => {
    const { revision } = await state(page);
    await expect.poll(() => page.evaluate(([t, f]) => window.moorsteadTest.send(t, f), [type, fields])).toBe(true); await settled(page, revision + 1);
    await page.waitForTimeout(150); // the server spaces out shared actions
  };
  for (const fill of [8, 0]) for (let k = -6; k <= 6; k++) { // a level floor with clear air above it
    const edits = []; for (let i = -6; i <= 7; i++) for (const dy of fill ? [-1] : [0, 1, 2, 3]) edits.push([X + i, y + dy, Z + k, fill]);
    await send('edit', { edits });
  }
  const set = []; for (const i of [-2, 2]) set.push([X + i, y, Z, TABLE], [X + i + 1, y, Z, TABLE], [X + i, y, Z + 1, CHAIR], [X + i + 1, y, Z - 1, CHAIR]);
  await send('edit', { edits: [...set, [X, y, Z - 4, 240]] }); await send('sign', { pos: [X, y, Z - 4], text: 'Le Gourmet' });
  const person = (name, dx, dz, n) => send('npc-spawn', { role: 'baker', name, pos: [X + dx, y, Z + dz], profile: { ageGroup: 'adult', age: 30, gender: 'girl', clothesSeed: n, personality: 'friendly' } });
  await person('Ada Raw', -4, 3, 5); await person('Ned Medd', 5, 4, 6); await person('Bess Agar', 5, -4, 7);
  await view(page, X + 4.4, y + 2.2, Z + 5.4, .6, -.42);

  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.getByRole('button', { name: /Town Folk/ }).click();
  await page.locator('.fp-npc-row', { hasText: 'Ada Raw' }).getByRole('button', { name: 'Talk', exact: true }).click();
  const before = (await state(page)).revision;
  await page.locator('.fp-chat-quick').getByRole('button', { name: 'Will you be a waiter, please?' }).click();
  await expect(page.locator('.fp-chat-log .fp-chat-npc').last()).toContainText(/waiter|apron/);
  await settled(page, before + 1); await expect(page.locator('.fp-chat-quick')).toContainText('stop being a waiter'); await shot('asked');
  await page.keyboard.press('Escape');

  const staff = async () => (await state(page)).tableFolk.staff, crew = async () => (await staff()).sites[0]?.crew[0];
  await expect.poll(async () => (await crew())?.name, { timeout: 20000 }).toBe('Ada Raw'); expect((await staff()).sites[0].name).toBe('Le Gourmet');
  await expect.poll(async () => (await crew())?.step, { timeout: 60000, intervals: [100] }).toBe('ask');
  await expect.poll(async () => (await state(page)).tableFolk.orders.length, { timeout: 30000, intervals: [100] }).toBeGreaterThan(0); await shot('order');
  await expect.poll(async () => !!(await crew())?.carry, { timeout: 30000, intervals: [100] }).toBe(true); await page.waitForTimeout(700); await shot('carry');
  await expect.poll(async () => (await staff()).served, { timeout: 30000, intervals: [100] }).toBeGreaterThan(0); await page.waitForTimeout(500); await shot('served');
  await expect.poll(async () => (await staff()).served, { timeout: 60000 }).toBe(2);
  expect((await state(page)).revision).toBe(before + 1); // serving changes nothing in the shared world

  await clock(.47); await page.reload(); await login(page, 'Henry'); await view(page, X + 4.4, y + 2.2, Z + 5.4, .6, -.42);
  await expect.poll(async () => (await crew())?.name, { timeout: 60000 }).toBe('Ada Raw');
  expect(errors).toEqual([]);
});
