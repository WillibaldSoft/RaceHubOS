const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

// Usage: node tools/smoke.cjs <host-folder> [http://localhost:3127]
const host = path.resolve(process.argv[2]);
const base = process.argv[3] || 'http://localhost:3127';
const hostRequire = createRequire(path.join(host, 'package.json'));
const { chromium } = hostRequire('playwright');
(async () => {
  const health = await (await fetch(base + '/health')).json();
  assert.equal(health.version, '1.27.0');
  const installed = await (await fetch(base + '/api/addon-manager/')).json();
  const addon = installed.data.addons.find((item) => item.id === 'carrera-local');
  assert.equal(addon?.enabled, true);
  assert.equal(addon?.valid, true);
  assert.deepEqual(installed.data.overrides.orphans, []);
  for (const url of ['/api/cars', '/api/catalog', '/api/tracks', '/api/drivers', '/api/sector-timing', '/api/addons/track-planner', '/api/addons/carrera-catalog']) {
    const response = await fetch(base + url);
    assert.equal(response.status, 200, url);
    assert.equal((await response.json()).success, true, url);
  }
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const url of ['/', '/catalog', '/cars', '/tracks', '/import', '/settings', '/settings/race-screen', '/addons']) {
      await page.goto(base + url);
      await page.waitForTimeout(800);
      assert.ok((await page.locator('body').innerText()).length > 100, url);
      assert.deepEqual(errors.splice(0), [], url);
      console.log(`OK ${url}`);
    }
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
