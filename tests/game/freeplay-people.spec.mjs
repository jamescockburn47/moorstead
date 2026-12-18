import { test, expect } from '@playwright/test';
import { prepare, login, state, settled } from './freeplay-helpers.mjs';

test('people creator: routines, village map home, age/parents, personality, animals, permanent villager & moods', async ({ page }, info) => {
  const errors = await prepare(page);
  await login(page, 'Henry');
  const before = await state(page);

  await page.getByRole('button', { name: 'People', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daily Routines', exact: true })).toBeVisible();

  await page.getByLabel("Person's name").fill('Daisy');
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

  // Build menu includes Wooden door (and hides internal open-door state)
  await page.getByRole('button', { name: 'Back to play', exact: true }).click();
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Wooden door', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wooden door (open)', exact: true })).toHaveCount(0);

  expect(errors).toEqual([]);
});
