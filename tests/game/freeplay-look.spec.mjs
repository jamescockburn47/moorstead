import { test, expect } from '@playwright/test';
import { prepare, login, state } from './freeplay-helpers.mjs';

// The Plain graphics setting switches shadows and glow off and on again while playing.
// Without a graphics card the game opens on the light look, so only that is checked there.
test('graphics: the Plain setting turns shadows and glow off and back on', async ({ page }) => {
  const errors = await prepare(page); await login(page, 'Henry');
  const look = async () => (await state(page)).graphics;
  const software = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), e = gl.getExtension('WEBGL_debug_renderer_info');
    return /swiftshader|llvmpipe/i.test(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)); });
  const start = software ? 'plain' : 'fine';
  expect(await look()).toMatchObject({ quality: start, shadows: !software });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const plain = page.getByLabel('Plain graphics (best for tablets)');
  await plain.check(); expect(await look()).toMatchObject({ quality: 'plain', shadows: false });
  await plain.uncheck(); expect(await look()).toMatchObject({ quality: start, shadows: !software });
  await page.waitForTimeout(1500);
  expect(errors).toEqual([]);
});
