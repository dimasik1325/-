// Optional integration test: npm install --no-save playwright && npx playwright install chromium
// Run the dev/preview server first, then: node tests/browser-smoke.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('sector-settings', JSON.stringify({ sensitivity: 1, volume: 0, shadows: false })));
  await page.goto(`${process.env.BASE_URL || 'http://localhost:5173'}/?test=1`);
  await page.click('#credits-open');
  assert.ok((await page.locator('#credits-full').textContent()).includes('CC BY 4.0'));
  await page.click('#credits-close');
  await page.click('[data-tab="armory"]');
  assert.equal(await page.locator('.weapon-card').count(), 3);
  await page.click('[data-tab="play"]');
  await page.evaluate(() => window.sectorTest.start());
  let snapshot = await page.evaluate(() => window.sectorTest.snapshot());
  assert.equal(snapshot.state, 'playing');
  assert.equal(snapshot.importedBots, 5);
  assert.equal(snapshot.importedWeapons, 3);
  assert.equal(snapshot.modelsLoaded, true);
  await page.evaluate(() => { window.sectorTest.shoot(); window.sectorTest.shoot(); });
  assert.equal((await page.evaluate(() => window.sectorTest.snapshot())).ammo, 28);
  await page.evaluate(() => { window.sectorTest.reload(); window.sectorTest.tick(2.5); });
  assert.equal((await page.evaluate(() => window.sectorTest.snapshot())).ammo, 30);
  await page.keyboard.down('KeyW');
  await page.evaluate(() => window.sectorTest.tick(.5));
  await page.keyboard.up('KeyW');
  assert.ok((await page.evaluate(() => window.sectorTest.snapshot())).position.z < 23);
  for (const [key, name] of [['Digit2', 'M4A1'], ['Digit3', 'МАКАРОВ ПМ'], ['Digit1', 'AK-47']]) {
    await page.keyboard.press(key);
    assert.equal(await page.locator('#weapon-name').textContent(), name);
  }
  await page.evaluate(() => window.sectorTest.aimAtBot(1));
  await page.waitForTimeout(700);
  await page.evaluate(() => { for (let i = 0; i < 6; i++) { window.sectorTest.shoot(); window.sectorTest.tick(.12); } });
  assert.ok((await page.evaluate(() => window.sectorTest.snapshot())).alive < 5);
  await page.evaluate(() => { window.sectorTest.win(); window.sectorTest.tick(4.1); });
  assert.equal((await page.evaluate(() => window.sectorTest.snapshot())).round, 2);
  assert.equal((await page.evaluate(() => window.sectorTest.snapshot())).importedBots, 5);
  // Shared materials and textures must survive every round, not be disposed with a clone.
  await page.evaluate(() => { for (let i = 0; i < 4; i++) { window.sectorTest.win(); window.sectorTest.tick(4.1); } });
  assert.equal((await page.evaluate(() => window.sectorTest.snapshot())).state, 'menu');
  assert.deepEqual(errors, []);
  console.log('PASS: credits, menu, four GLBs, five bots, three guns, ammo, reload, movement, hitboxes and full match');
} finally { await browser.close(); }
