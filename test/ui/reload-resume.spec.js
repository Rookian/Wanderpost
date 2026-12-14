'use strict';
// After a reload for a new version, Wanderpost comes back where you were: the same view
// and file, and full screen if you were in it. A question in full screen keeps it.
const { test, expect } = require('./fixtures');
/* global rememberResume -- the page's own function, used in page.evaluate */

test('a reload for a new version keeps the view, the file and full screen', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const name = await page.locator('#list .tile.sel').getAttribute('title');
  await page.keyboard.press('Enter');
  await expect(page.locator('body.focus')).toBeVisible();

  // What the page does when the server reports a new version.
  await page.evaluate(() => { rememberResume(); location.reload(); });
  await page.waitForLoadState('load');
  await expect(page.locator('body.focus')).toBeVisible();
  await expect(page.locator('body.mode-pick')).toBeVisible();
  expect(await page.locator('#list .tile.sel').getAttribute('title')).toBe(name);
});

test('a question in full screen does not end full screen', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('body.focus')).toBeVisible();
  page.once('dialog', d => d.dismiss());
  await page.keyboard.press('Delete');      // "Delete …?" – No
  await page.waitForTimeout(500);
  await expect(page.locator('body.focus')).toBeVisible();
});
