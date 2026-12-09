'use strict';
// A thumbnail the server is still making shows a shimmer, not a black box; once it is
// there the shimmer goes; one that can't be made looks muted.
const { test, expect } = require('./fixtures');

test('thumbnails: shimmer while loading, muted when missing', async ({ page, app }) => {
  let release;
  const held = new Promise(r => { release = r; });
  await page.route('**/thumb?*', async route => {
    if (route.request().url().includes('081200')) return route.fulfill({ status: 500, body: 'no' });
    await held;
    await route.continue();
  });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  const loading = page.locator('#list img.thumb-loading');
  await expect(loading.first()).toBeVisible();
  await expect(page.locator('#list img.thumb-failed')).toHaveCount(1);   // the one that failed
  release();
  await expect(loading).toHaveCount(0);
});
