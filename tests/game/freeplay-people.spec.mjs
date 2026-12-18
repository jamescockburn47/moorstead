import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';

test('people creator: routines, village map home, age/parents, personality, animals, permanent villager & moods', async ({ page }, info) => {
  const errors = await prepare(page);
  await login(page, 'Henry');
  const before = await state(page);

  await page.getByRole('button', { name: 'People', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daily Routines', exact: true })).toBeVisible();

  await page.getByLabel("Person's name").fill('Daisy');
  // Switching to another tab and back preserves the person's typed name!
  await page.getByRole('button', { name: /Town Folk/ }).click();
  await page.getByRole('button', { name: /Create Person/ }).click();
  await expect(page.getByLabel("Person's name")).toHaveValue('Daisy');
  await page.getByLabel('Morning').fill('Walk by the river');
  await page.getByLabel('Midday').fill('Chat with friends');
  await page.getByLabel('Afternoon').fill('Paint ponies');
  await page.getByLabel('Evening').fill('Rest at home');
  await page.screenshot({ path: info.outputPath('people-routines.png') });

  // Lives: click the village map to choose home
  await page.getByRole('button', { name: /Lives/ }).click();
  const homeMap = page.locator('.fp-home-map');
  await expect(homeMap).toBeVisible();
  const box = await homeMap.boundingBox();
  await page.mouse.click(box.x + box.width * 0.56, box.y + box.height * 0.48);
  await expect(page.getByText(/Home chosen at/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('people-lives-map.png') });

  // Age -> Child -> exact age + Whose child is it?
  await page.getByRole('button', { name: /Age/ }).click();
  await page.getByRole('button', { name: 'Child', exact: true }).click();
  await expect(page.getByText(/Now choose your age for the person/)).toBeVisible();
  await expect(page.getByText(/Whose child is it\?/)).toBeVisible();
  await page.getByLabel(/Now choose your age/).fill('9');
  await page.getByLabel(/Whose child is it/).fill('Martha');
  await page.screenshot({ path: info.outputPath('people-age-parents.png') });

  // Gender, Hopes & Dreams, Personality, Outfit & Job
  await page.getByRole('button', { name: /Gender/ }).click();
  await page.getByRole('button', { name: 'Girl', exact: true }).click();
  await page.getByRole('button', { name: /Hopes & Dreams/ }).click();
  await page.getByLabel(/want to be when they grow up/).fill('A brave knight');
  await page.getByLabel(/One of their hobbies/).fill('Painting moorland ponies');
  await page.getByRole('button', { name: /Personality/ }).click();
  await page.getByLabel(/Type their personality/).fill('Cheeky, curious and kind');
  await page.getByRole('button', { name: /Outfit & Job/ }).click();
  await page.getByRole('button', { name: /^Knight/ }).click();

  // Create & move in at chosen map home
  await page.getByRole('button', { name: /Create & Move In at Home/ }).click();
  await settled(page, before.revision + 1);
  await expect.poll(async () => (await state(page)).population.custom).toBeGreaterThanOrEqual(1);

  // Roster: permanent identity (Talk + Remove, no Edit button)
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.getByRole('button', { name: /Town Folk/ }).click();
  await expect(page.locator('.fp-npc-row', { hasText: 'Daisy' })).toBeVisible();
  await expect(page.locator('.fp-npc-row', { hasText: 'Edit' })).toHaveCount(0);

  // Talk: question answer, frown/grumpy on unkind, smile on apology
  await page.locator('.fp-npc-row', { hasText: 'Daisy' }).getByRole('button', { name: 'Talk', exact: true }).click();
  const chatInput = page.locator('.fp-chat-form input');
  await chatInput.fill('How old are you?');
  await page.locator('.fp-chat-form button[type=submit]').click();
  await expect(page.locator('.fp-chat-log')).toContainText('9');

  await chatInput.fill('You are boring!');
  await page.locator('.fp-chat-form button[type=submit]').click();
  await expect(page.locator('.fp-talk-mood')).toContainText('Grumpy');

  await chatInput.fill('You are horrible and mean!');
  await page.locator('.fp-chat-form button[type=submit]').click();
  await expect(page.locator('.fp-talk-mood')).toContainText('In a huff');
  await page.screenshot({ path: info.outputPath('people-talk-grumpy.png') });

  await chatInput.fill('I am really sorry!');
  await page.locator('.fp-chat-form button[type=submit]').click();
  await expect(page.locator('.fp-talk-mood')).toContainText('Smiling');

  // Animals & Pens tab
  await page.getByRole('button', { name: 'Back to play', exact: true }).click();
  await page.getByRole('button', { name: 'People', exact: true }).click();
  await page.getByRole('button', { name: /Animals & Pens/ }).click();
  await expect(page.getByLabel(/Small animal personality/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Place Pen Spawner/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('people-animals-pens.png') });

  // Build menu includes Wooden door (and hides internal open-door state), and placing + opening + closing a real door works with zero errors!
  await page.getByRole('button', { name: 'Back to play', exact: true }).click();
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Wooden door', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wooden door (open)', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Wooden door', exact: true }).click();

  // Position player looking straight at open ground, place a real 2-block Wooden door, then open & close it!
  const doorRev = (await state(page)).revision;
  const spot = await page.evaluate(() => {
    const s = window.moorsteadTest.snapshot().player;
    const tx = Math.floor(s.x), tz = Math.floor(s.z) - 3;
    const ty = Math.floor(window.moorsteadTest.surface(tx, tz) ?? 32);
    window.moorsteadTest.prepareView(tx + 0.5, ty + 1.2, tz + 3.5, 0, -0.35);
    return { tx, ty, tz };
  });
  await page.waitForTimeout(300);
  const hitBefore = await page.evaluate(() => window.moorsteadTest.target());
  expect(hitBefore).toBeTruthy();
  await page.getByRole('button', { name: 'Place', exact: true }).click();
  await settled(page, doorRev + 1);
  const placedPos = [hitBefore.x + hitBefore.face[0], hitBefore.y + hitBefore.face[1], hitBefore.z + hitBefore.face[2]];
  expect(await page.evaluate(([x, y, z]) => window.moorsteadTest.cell(x, y, z), placedPos)).toBe(226);
  expect(await page.evaluate(([x, y, z]) => window.moorsteadTest.cell(x, y + 1, z), placedPos)).toBe(226);

  // Aim at the closed door and click Place to OPEN it (meshes block 227 cutout!)
  await page.evaluate(([x, y, z]) => {
    window.moorsteadTest.prepareView(x + 0.5, y + 0.3, z + 2.5, 0, -0.15);
  }, placedPos);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Place', exact: true }).click();
  await settled(page, doorRev + 2);
  expect(await page.evaluate(([x, y, z]) => window.moorsteadTest.cell(x, y, z), placedPos)).toBe(227);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('door-opened-3d.png') });
  expect((await state(page)).paused).toBe(false);

  // Click Place again to CLOSE it back!
  await page.getByRole('button', { name: 'Place', exact: true }).click();
  await settled(page, doorRev + 3);
  expect(await page.evaluate(([x, y, z]) => window.moorsteadTest.cell(x, y, z), placedPos)).toBe(226);

  expect(errors).toEqual([]);
});
