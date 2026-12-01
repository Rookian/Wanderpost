'use strict';
// The size of a photo in its collage frame: smaller down to the whole photo, back to
// filling the frame, with the buttons and the slider.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const readJson = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };
const collageOf = trip => ((readJson(trip, '_posts.json') || {}).texts || []).find(t => t.collage)?.collage;

test('make a photo in a collage frame smaller and bigger', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('p');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('p');
  await expect(page.getByText(/Picking for Release 1 · 2 posts/)).toBeVisible();
  await page.locator('#tabArrange').click();
  await page.locator('#gallery button', { hasText: 'Collage' }).first().click();
  // The photo shown in Compose is in the collage already; one more makes two.
  await page.locator('.cphoto:not(.on)').first().click();
  await expect(page.locator('.cphoto.on')).toHaveCount(2);
  await page.locator('.ctpl[title="Diagonal cut"]').click();

  await expect(page.locator('#collageSizeField')).toBeVisible();
  await expect(page.locator('#collageSizeLabel')).toHaveText('Size of photo 1');
  await expect(page.locator('#collageFill')).toHaveClass(/\bon\b/);
  await page.locator('#collageFit').click();
  await expect(page.locator('#collageFit')).toHaveClass(/\bon\b/);
  await expect(page.locator('#collageSize')).toHaveValue('0');

  // The second photo: clicked in the preview (lower part of the diagonal cut), then bigger.
  const box = await page.locator('#collageCanvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.85);
  await expect(page.locator('#collageSizeLabel')).toHaveText('Size of photo 2');
  await page.locator('#collageSize').fill('100');
  await page.locator('#collageGo').click();

  await expect.poll(() => collageOf(app.trip)?.images.map(i => i.zoom)).toEqual([expect.any(Number), 3]);
  const c = collageOf(app.trip);
  expect(c.images[0].zoom).toBeLessThan(1);
  expect(c.sel).toBeUndefined();
});
