'use strict';
// Playwright fixtures:
//   app  - a fresh Wanderpost server with the journey "Test Trip" (see test/helpers/server.js)
//   page - opened on the app, splash skipped, outside services simulated, and the test
//          fails if the page throws an error
const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

const MAP_PNG = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'map.png'));

/** Simulated WhatsApp: a publish job that posts one item per status call and marks it sent on the server. */
async function fakeWhatsApp(page, app) {
  let job = null;
  const posted = [];
  await page.route('**/api/publish/**', async route => {
    const url = route.request().url();
    if (url.endsWith('/status')) {
      if (job && job.running) {
        const key = job.keys[job.done];
        await app.api('POST', '/api/releases/sent', { release: job.release, part: job.part, keys: [key], sent: true });
        posted.push(key);
        job.done++;
        job.currentKey = job.keys[job.done] || null;
        job.current = job.currentKey ? 'posting' : null;
        if (job.done >= job.total) job.running = false;
      }
      return route.fulfill({ json: { browser: 'found', login: 'ready', job } });
    }
    if (url.endsWith('/start')) {
      const body = JSON.parse(route.request().postData());
      const rel = (await app.api('GET', '/api/releases')).data;
      const part = rel.releases.find(r => r.release === body.release).parts.find(p => p.part === body.part);
      const keys = part.items.filter(i => !i.sentAt).map(i => i.key);
      job = { ...body, keys, running: true, total: keys.length, done: 0, current: 'posting', currentKey: keys[0],
        error: null, note: null, failedKey: null, why: null, stopRequested: false };
      return route.fulfill({ json: { job } });
    }
    if (url.endsWith('/stop')) { if (job) job.stopRequested = true; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { login: 'ready' } });
  });
  return { posted };
}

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
    page.whatsapp = await fakeWhatsApp(page, app);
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
