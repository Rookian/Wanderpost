'use strict';
// Playwright fixtures:
//   app  - a fresh Wanderpost server with the journey "Test Trip" (see test/helpers/server.js)
//   page - opened on the app, splash skipped, maps, places and spelling simulated, and
//          the test fails if the page throws an error
// WhatsApp Web is simulated in the server (test/helpers/fake-publisher.js), so the real
// publish path runs: app.whatsapp.posted() lists what "went out".
const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

const MAP_PNG = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'map.png'));

const test = base.test.extend({
  app: async ({}, use) => {
    const app = await startServer({ journey: true });
    await use(app);
    await app.stop();
  },
  skipSplash: [true, { option: true }],
  page: async ({ page, app, skipSplash }, use) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    if (skipSplash) await page.addInitScript(() => { try { sessionStorage.setItem('wanderpost-splash', '1'); } catch { /* ignore */ } });
    await page.route('**/daymap**', route => route.fulfill({ body: MAP_PNG, contentType: 'image/png' }));
    await page.route('**/api/place?**', route => route.fulfill({ json: { place: null, provider: 'osm' } }));
    await page.route('**/api/nearby?**', route => route.fulfill({ json: { nearby: [] } }));
    await page.route('**/api/spellcheck', route => route.fulfill({ json: { results: JSON.parse(route.request().postData()).texts.map(() => []) } }));
    page.app = app;
    await use(page);
    base.expect(errors, 'errors on the page').toEqual([]);
  },
});

/** Moves the video in the viewer to t seconds, without playing it (steady in CI). */
async function seek(page, t) {
  await page.locator('#stage video').evaluate(async (v, t) => {
    if (v.readyState < 1) await new Promise(r => v.addEventListener('loadedmetadata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
  }, t);
}
module.exports = { test, expect: base.expect, seek };
