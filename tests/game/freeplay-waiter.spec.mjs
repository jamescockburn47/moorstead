import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const TABLE = 241, CHAIR = 242, X = 1674, Z = 1780, y = 52;
const FOODS = { pie: 243, bread: 244, cake: 245, apples: 246 };
const view = (page, ...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);

// Play restaurants: ask a villager what they would like, see them sit down, and serve it.
test('a villager orders from the waiter, sits down to wait and says thank you', async ({ page }, testInfo) => {
  test.setTimeout(200000);
  const shot = name => page.screenshot({ path: testInfo.outputPath(name + '.png') });
  const errors = await prepare(page);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .5 } });
  await login(page, 'Henry');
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
  await send('edit', { edits: [[X, y, Z, TABLE], [X + 1, y, Z, TABLE], [X, y, Z + 1, CHAIR], [X + 1, y, Z - 1, CHAIR]] });
  await send('edit', { edits: [[X - 1, y, Z - 2, 240]] }); await send('sign', { pos: [X - 1, y, Z - 2], text: 'Le Gourmet' });
  await send('npc-spawn', { role: 'baker', name: 'Ada Raw', pos: [X - 3, y, Z + 2], profile: { ageGroup: 'adult', age: 30, gender: 'girl', clothesSeed: 5, personality: 'friendly' } });
  await view(page, X + 3.4, y + 1.6, Z + 3.4, .78, -.42);

  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.getByRole('button', { name: /Town Folk/ }).click();
  await page.locator('.fp-npc-row', { hasText: 'Ada Raw' }).getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(page.locator('.fp-chat-quick')).toContainText("I'm your waiter");
  await page.locator('.fp-chat-form input').fill("Hello, I'm your waiter. What would you like today?");
  await page.locator('.fp-chat-form button[type=submit]').click();
  const answer = page.locator('.fp-chat-log .fp-chat-npc').last();
  await expect(answer).toContainText(/pie|bread|cake|apples/);
  await expect(answer).toContainText('Le Gourmet');
  const [order] = (await state(page)).tableFolk.orders;
  expect((await answer.textContent()).toLowerCase()).toContain(Object.keys(FOODS).find(name => FOODS[name] === order.food));
  await page.locator('.fp-chat-form input').fill('What is this restaurant called?');
  await page.locator('.fp-chat-form button[type=submit]').click();
  await expect(page.locator('.fp-chat-log .fp-chat-npc')).toHaveCount(2); await expect(answer).toContainText('Le Gourmet');
  await shot('order');
  await page.keyboard.press('Escape');

  const ada = async () => (await state(page)).tableFolk.tables[0]?.guests.find(g => g.name === 'Ada Raw');
  await expect.poll(async () => (await ada())?.phase, { timeout: 60000 }).toBe('there');
  await page.waitForTimeout(1500); await shot('waiting');
  await send('edit', { edits: [[X, y + 1, Z, order.food]] });
  await expect.poll(async () => (await state(page)).tableFolk.orders.length, { timeout: 20000 }).toBe(0);
  await expect.poll(async () => (await state(page)).tableFolk.tables[0]?.said, { timeout: 8000, intervals: [100] }).toMatch(/thank|waiter/i);
  await page.waitForTimeout(400); await shot('served');
  expect(errors).toEqual([]);
});
