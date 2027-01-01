import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';
import { freeplayFixtureOptions } from '../../scripts/playtest-options.mjs';

const X = 1674, Z = 1780, y = 52, PLANKS = 8, GLASS = 239, DOOR = 226, SIGN = 240, TABLE = 241, CHAIR = 242, PIE = 243;
const view = (page, ...at) => page.evaluate(a => window.moorsteadTest.prepareView(...a), at);

// A day with pies always on the table: supper, then bed in two rooms. One has a villager's name on
// its sign, and the other is for anybody.
test('villagers come for supper, then sleep in rooms with a sign on them until morning', async ({ page }, testInfo) => {
  test.setTimeout(240000);
  const shot = name => page.screenshot({ path: testInfo.outputPath(name + '.png') });
  const clock = time => page.request.post(freeplayFixtureOptions().origin + '/clock', { data: { time } });
  const errors = await prepare(page);
  await clock(.6); await login(page, 'Henry');
  await view(page, X + .5, 58, Z + .5, 0, -1.5);
  await expect.poll(() => page.evaluate(([x, z]) => window.moorsteadTest.rendered(x, z), [X, Z]), { timeout: 60000 }).toBe(true);
  const send = async (type, fields) => {
    const { revision } = await state(page);
    await expect.poll(() => page.evaluate(([t, f]) => window.moorsteadTest.send(t, f), [type, fields])).toBe(true); await settled(page, revision + 1);
    await page.waitForTimeout(150); // the server spaces out shared actions
  };
  for (const fill of [PLANKS, 0]) for (let k = -5; k <= 9; k++) { // a level floor with clear air above it
    const edits = []; for (let i = -7; i <= 7; i++) for (const dy of fill ? [-1] : [0, 1, 2, 3]) edits.push([X + i, y + dy, Z + k, fill]);
    await send('edit', { edits });
  }
  const walls = [];
  for (let i = -5; i <= 5; i++) for (let k = -3; k <= 3; k++) {
    walls.push([X + i, y + 3, Z + k, GLASS]); // see-through roof, so the picture shows who is in bed
    if (i % 5 && Math.abs(k) < 3) continue;
    for (let dy = 0; dy < 3; dy++) walls.push([X + i, y + dy, Z + k, k === 3 && Math.abs(i) === 2 && dy < 2 ? DOOR : PLANKS]);
  }
  for (let i = 0; i < walls.length; i += 60) await send('edit', { edits: walls.slice(i, i + 60) });
  await send('edit', { edits: [[X - 3, y + 1, Z + 4, SIGN], [X + 3, y + 1, Z + 4, SIGN]] });
  await send('sign', { pos: [X - 3, y + 1, Z + 4], text: "Ada's room" }); await send('sign', { pos: [X + 3, y + 1, Z + 4], text: 'Sleepy Inn' });
  for (const [i, name] of ['Ada Raw', 'Ned Medd', 'Bess Agar'].entries()) await send('npc-spawn', { role: ['baker', 'farmer', 'villager'][i], name, pos: [X - 5 + i * 2, y, Z + 6], profile: { ageGroup: 'adult', age: 30, gender: i % 2 ? 'boy' : 'girl', clothesSeed: 5 + i, personality: 'friendly' } });
  await view(page, X + .5, y + 8.5, Z + 8, 0, -.95);
  await send('edit', { edits: [[X, y, Z + 7, TABLE], [X + 1, y, Z + 7, TABLE], [X, y, Z + 8, CHAIR], [X + 1, y, Z + 8, CHAIR], [X + 2, y, Z + 7, CHAIR], [X, y + 1, Z + 7, PIE], [X + 1, y + 1, Z + 7, PIE]] });
  const abed = async () => (await state(page)).bedtime.folk.filter(f => f.phase === 'there');
  expect(await abed()).toEqual([]);
  const guests = async () => (await state(page)).tableFolk.tables.flatMap(t => t.guests);
  await page.waitForTimeout(4000); expect(await guests()).toEqual([]); // the afternoon: not yet
  await clock(.71);
  await expect.poll(async () => (await guests()).filter(g => g.phase === 'there').length, { timeout: 40000 }).toBe(3);
  await view(page, X + 3.6, y + 2.4, Z + 10.4, .6, -.45); await page.waitForTimeout(1000); await shot('supper');
  await view(page, X + .5, y + 8.5, Z + 8, 0, -.95);
  await clock(.9);
  await expect.poll(async () => (await abed()).length, { timeout: 90000 }).toBe(3);
  for (const f of await abed()) expect(f.x < X).toBe(f.name === 'Ada Raw');
  await page.waitForTimeout(1500); await shot('asleep');
  await view(page, X + 3, y + 1, Z + 1.9, .35, -.5); await page.waitForTimeout(800); await shot('bedside');
  await page.waitForTimeout(5000); expect((await abed()).length).toBe(3);
  await view(page, X + .5, y + 8.5, Z + 8, 0, -.95);
  expect(await guests()).toEqual([]);
  await clock(.35);
  await expect.poll(async () => (await state(page)).bedtime.folk.length, { timeout: 15000 }).toBe(0);
  await page.waitForTimeout(300); await shot('morning');
  const times = (await state(page)).frameTimes.slice().sort((a, b) => a - b); console.log('frame ms, middle and worst:', times[times.length >> 1], times.at(-1));
  expect(errors).toEqual([]);
});
