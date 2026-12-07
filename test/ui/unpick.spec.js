'use strict';
// Unpick in Compose: the post leaves the release altogether, and Pick shows the file free again.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const favorites = trip => { try { return JSON.parse(fs.readFileSync(path.join(trip, '_favorites.json'), 'utf8')); } catch { return null; } };

test('unpick a post in Compose', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('p');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('p');
  await expect(page.getByText(/Picking for Release 1 · 2 posts/)).toBeVisible();
  await page.locator('#tabArrange').click();
  const cards = page.locator('#gallery .gsec-new .card[data-key]');
  await expect(cards).toHaveCount(2);
  const first = await cards.first().getAttribute('data-key');
  await cards.first().click();
  await page.locator('#pUnpick').click();
  await expect(cards).toHaveCount(1);
  await expect(page.locator('#toast')).toContainText('unpicked');
  await expect.poll(() => JSON.stringify(favorites(app.trip))).not.toContain(first.replace(/^img:/, ''));
  // With the key too.
  await cards.first().click();
  await page.keyboard.press('u');
  await expect(cards).toHaveCount(0);
  await page.locator('#tabPick').click();
  await expect(page.getByText(/Picking for Release 1 · 0 posts/)).toBeVisible();
});
