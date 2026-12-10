'use strict';
// Shifting a cut scene along the timeline by dragging it: same length, new start.
const fs = require('fs');
const path = require('path');
const { test, expect, seek } = require('./fixtures');

const scenes = trip => {
  try { const c = JSON.parse(fs.readFileSync(path.join(trip, 'VID_20260310_152000.mp4.cuts.json'), 'utf8')); return c.scenes || c; } catch { return null; }
};

// The scene bars are drawn anew when the scenes are saved: wait until one stands still.
async function boxOf(page, loc) {
  for (let i = 0; i < 30; i++) {
    await expect(loc).toBeVisible();
    const b = await loc.boundingBox();
    if (b) return b;
    await page.waitForTimeout(100);
  }
  throw new Error('no box');
}

test('drag a scene along the timeline', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#list .tile', { hasText: 'VID_' }).first().click();
  await seek(page, 1); await page.keyboard.press('i'); await seek(page, 2); await page.keyboard.press('o');
  await expect.poll(() => (scenes(app.trip) || []).length).toBe(1);
  const seg = page.locator('#tlScenes .seg').first();
  const tl = await boxOf(page, page.locator('#timeline'));
  const b = await boxOf(page, seg);
  // 2 s to the right (the test video is 6 s long).
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.move(b.x + b.width / 2 + tl.width * 2 / 6, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => scenes(app.trip)[0].start).toBeGreaterThan(2.8);
  const sc = scenes(app.trip)[0];
  expect(sc.start).toBeLessThan(3.2);
  expect(sc.end - sc.start).toBeCloseTo(1, 1);

  // Not past the end of the video.
  const b2 = await boxOf(page, seg);
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.move(tl.x + tl.width + 200, b2.y + b2.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => scenes(app.trip)[0].end).toBeGreaterThan(5.8);
  expect(scenes(app.trip)[0].end - scenes(app.trip)[0].start).toBeCloseTo(1, 1);
});
