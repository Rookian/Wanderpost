'use strict';
// The pick view's keyboard: turning, hearts, the favorites filter and scenes in slow motion.
const fs = require('fs');
const path = require('path');
const { test, expect, seek } = require('./fixtures');

const readJson = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };

test.beforeEach(async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.getByText('Picking for Release 1')).toBeVisible();
});

test('R turns a photo, F gives it a heart, the Favorites filter shows only hearts', async ({ page, app }) => {
  await page.keyboard.press('r');
  await expect.poll(() => (readJson(app.trip, '_rotations.json') || { rotations: {} }).rotations['IMG_20260309_081200.jpg']).toBe(90);
  await page.keyboard.press('Shift+R');
  await expect.poll(() => readJson(app.trip, '_rotations.json')).toBeNull();   // back to 0: nothing to keep

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('f');
  await expect.poll(() => JSON.stringify(readJson(app.trip, '_loved.json'))).toContain('IMG_20260309_094000.jpg');
  await page.locator('#showLoved').click();
  await expect(page.locator('#list .tile')).toHaveCount(1);
  await page.locator('#showAll').click();
  await expect(page.locator('#list .tile')).toHaveCount(7);
});

test('a video scene in slow motion', async ({ page, app }) => {
  await page.locator('#list .tile:has-text("VID_20260310_152000.mp4")').click();
  await page.keyboard.press('s');                     // slower: 3/4
  await page.keyboard.press('s');                     // 1/2
  await seek(page, 1);
  await page.keyboard.press('i');
  await seek(page, 4);
  await page.keyboard.press('o');
  await expect.poll(() => {
    const cuts = readJson(app.trip, 'VID_20260310_152000.mp4.cuts.json');
    return cuts && cuts.scenes && cuts.scenes[0];
  }).toMatchObject({ speed: 0.5 });
  const scene = readJson(app.trip, 'VID_20260310_152000.mp4.cuts.json').scenes[0];
  expect(scene.start).toBeCloseTo(1, 1);
  expect(scene.end).toBeCloseTo(4, 1);
});
