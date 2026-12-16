// npm run build && node scripts/verify-mobile-title.mjs
// Set TITLE_SHOTS to an output folder for visual review. No game server or accounts needed.
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';

const sizes = [
  [320,568], [360,640], [375,667], [390,844], [412,915], [430,932],
  [344,882], [768,820], [768,1024], [820,1180], [1024,1366],
  [568,320], [640,360], [667,375], [740,360], [844,390], [915,412], [1366,1024],
];
const dist = resolve('dist');
assert(existsSync(resolve(dist,'index.html')), 'Build Moorstead first');
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio'],
});

function checkTitle() {
  const root = document.querySelector('.compact-title');
  const items = [...root.querySelectorAll('.compact-head > *, .world-choices > *')];
  const errors = [];
  const rects = [];
  const head = root.querySelector('header').getBoundingClientRect();
  const nav = root.querySelector('nav').getBoundingClientRect();
  const clear = (nav.top - head.bottom) / innerHeight;
  if (items.length !== 6 || clear < .55) errors.push('Scenery covered');
  if (root.scrollWidth > root.clientWidth || root.scrollHeight > root.clientHeight) errors.push('Overflow');
  for (const item of items) {
    const r = item.getBoundingClientRect();
    const label = item.getAttribute('aria-label') || item.textContent;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight ||
        item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1) errors.push('Clipped ' + label);
    if (rects.some(s => r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom)) errors.push('Overlap ' + label);
    rects.push(r);
    if (item.matches('button,a') && (r.width < 44 || r.height < 44 ||
        !item.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)))) errors.push('Blocked ' + label);
  }
  return { errors, clear };
}

try {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const path = resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (url.origin !== 'http://localhost:4917' || !path.startsWith(dist + sep) || !existsSync(path) || !statSync(path).isFile()) return route.abort();
    return route.fulfill({ path });
  });
  await page.goto('http://localhost:4917/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Number(window.game?.renderer.domElement.style.opacity) > .95);
  const shot = async name => {
    if (process.env.TITLE_SHOTS) await page.screenshot({ path: resolve(process.env.TITLE_SHOTS, name + '.jpg'), quality: 84 });
  };
  for (const [width,height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h, [width,height]);
    const name = width + 'x' + height;
    const { errors, clear } = await page.evaluate(checkTitle);
    assert.deepEqual(errors, [], name + ' ' + errors.join(', '));
    console.log(name, Math.floor(clear*100) + '% clear');
    await shot(name);
  }

  // Genuine first tap exercises the kiosk fullscreen transition.
  await page.setViewportSize({ width: 568, height: 320 });
  const sheet = page.locator('.title-sheet[open]');
  const tap = label => page.locator('.compact-title [aria-label="' + label + '"]').tap();
  await tap('1900 Moors');
  await sheet.waitFor();
  await shot('first-tap');
  await sheet.locator('.login-guest').tap();
  await sheet.locator('.mc-1900').waitFor();
  await tap('Close');
  await tap('Viking Age');
  await sheet.locator('.mc-viking').waitFor();
  await tap('Close');
  await tap('Scenery');
  assert.equal(await sheet.locator('.title-plate-btn').count(), 6);
  await tap('Close');
  await tap('Menu');
  await sheet.locator('#swap-user').tap();
  await sheet.locator('.login-request-toggle').tap();
  await sheet.locator('.request-box input').first().tap();
  assert.equal(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await tap('Close');
  await tap('Menu');
  await sheet.getByText('Admin', { exact: true }).tap();
  await sheet.locator('input[type=password]').waitFor();
  await tap('Close');
  assert.equal(await page.locator('.world-choices a').getAttribute('href').then(h => new URL(h, page.url()).pathname), '/freeplay');
  assert.deepEqual(errors, []);
  console.log('PASS mobile title and menus');
} finally {
  await browser.close();
}
