import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const TABLE = 241, CHAIR = 242, PIE = 243, X = 1674, Z = 1780, y = 52;
const view = (page, ...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);

// Lay a table among some villagers and only watch: they come, sit, and have a party.
test('villagers come to food on a table, sit down and have a party', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const shot = name => page.screenshot({ path: testInfo.outputPath(name + '.png') });
  const errors = await prepare(page);
  await page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time: .46 } }); // the start of dinner
  await login(page, 'Henry');
  await view(page, X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
  const send = async (type, fields) => {
    const { revision } = await state(page);
    await expect.poll(() => page.evaluate(([t, f]) => window.moorsteadTest.send(t, f), [type, fields])).toBe(true); await settled(page, revision + 1);
    await page.waitForTimeout(150); // the server spaces out shared actions
  };
  for (const fill of [8, 0]) for (let k = -7; k <= 7; k++) { // a level floor with clear air above it
    const edits = []; for (let i = -7; i <= 8; i++) for (const dy of fill ? [-1] : [0, 1, 2, 3]) edits.push([X + i, y + dy, Z + k, fill]);
    await send('edit', { edits });
  }
  await send('edit', { edits: [[X, y, Z, TABLE], [X + 1, y, Z, TABLE], [X, y, Z + 1, CHAIR], [X + 1, y, Z + 1, CHAIR], [X, y, Z - 1, CHAIR], [X + 1, y, Z - 1, CHAIR], [X + 2, y, Z, CHAIR]] });
  const profile = (ageGroup, age, clothesSeed) => ({ ageGroup, age, gender: 'girl', clothesSeed, personality: 'friendly' });
  for (const [role, name, dx, dz, p] of [['baker', 'Ada Raw', -5, 3, profile('adult', 30, 5)], ['farmer', 'Ned Medd', 6, 4, profile('elderly', 70, 9)],
    ['child', 'Dot Agar', -4, -5, profile('child', 8, 12)], ['villager', 'Tom Boyes', 6, -5, profile('adult', 40, 21)]]) await send('npc-spawn', { role, name, pos: [X + dx, y, Z + dz], profile: p });
  await view(page, X + 4.4, y + 1.6, Z + 4.2, .78, -.42);
  await page.waitForTimeout(2500); await shot('before');
  expect((await state(page)).tableFolk.tables).toEqual([]);

  await send('edit', { edits: [[X, y + 1, Z, PIE]] });
  await page.waitForTimeout(1800); await shot('coming');
  const table = async () => (await state(page)).tableFolk.tables[0];
  await expect.poll(async () => (await table())?.guests.filter(g => g.phase === 'there').length, { timeout: 60000 }).toBeGreaterThanOrEqual(4);
  const acts = new Set();
  const WANTED = ['eat', 'pour', 'cheers', 'drink', 'play', 'bang'];
  const done = async () => WANTED.every(act => acts.has(act)) && (await state(page)).tableFolk.eaten > 0;
  for (let i = 0; i < 900 && !await done(); i++) {
    const now = await table(); if (!now) break;
    for (const act of new Set(now.guests.map(g => g.act).filter(Boolean))) if (!acts.has(act)) { acts.add(act); await page.waitForTimeout(900); await shot('act-' + act); }
    if (now.round === 'chat' && !acts.has('chat')) { acts.add('chat'); await page.waitForTimeout(1200); await shot('act-chat'); }
    await page.waitForTimeout(200);
  }
  for (const act of WANTED) expect([...acts]).toContain(act);
  expect((await state(page)).tableFolk.eaten).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
