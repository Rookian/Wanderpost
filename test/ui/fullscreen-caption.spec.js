'use strict';
// Captions in full screen: for a picked photo, for the scene at the playhead of a video,
// and from Compose; the same caption as in Compose's editor.
const fs = require('fs');
const path = require('path');
const { test, expect, seek } = require('./fixtures');

const media = trip => { try { return JSON.parse(fs.readFileSync(path.join(trip, '_posts.json'), 'utf8')).media || {}; } catch { return {}; } };

test('write captions in full screen', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  const box = page.locator('#focusCaption');
  const ta = box.locator('textarea');

  await test.step('a photo not picked: no caption box; picked: one', async () => {
    await page.keyboard.press('Enter');
    await expect(page.locator('body.focus')).toBeVisible();
    await expect(box).toBeHidden();
    await page.keyboard.press('p');
    await expect(box).toBeVisible();
    await ta.fill('Sunrise at the pier');
    await expect.poll(() => JSON.stringify(media(app.trip))).toContain('Sunrise at the pier');
    // Typing is text, not shortcuts: "p" didn't unpick, the box is still there.
    await expect(box).toBeVisible();
    await page.keyboard.press('Escape');   // leaves the box
    await expect(ta).not.toBeFocused();
  });

  await test.step('a video: the caption of the scene at the playhead', async () => {
    await page.locator('#filmstrip .fthumb[title^="VID_"]').first().click();
    await seek(page, 0.5); await page.keyboard.press('i'); await seek(page, 1.5); await page.keyboard.press('o');
    await seek(page, 3); await page.keyboard.press('i'); await seek(page, 4); await page.keyboard.press('o');
    await seek(page, 1);
    await expect(box).toBeVisible();
    await expect(box.locator('span')).toContainText('scene 1');
    await ta.fill('First scene');
    await page.keyboard.press('Escape');
    await seek(page, 2.2);
    await expect(box).toBeHidden();      // between the scenes: no post
    await seek(page, 3.5);
    await expect(box.locator('span')).toContainText('scene 2');
    await expect(ta).toHaveValue('');
    await seek(page, 1);
    await expect(ta).toHaveValue('First scene');
  });

  await test.step('in Compose, the editor shows what was written in full screen', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('#tabArrange').click();
    await page.locator('#gallery .gsec-new .card[data-key]').first().click();
    await expect(page.locator('#pCaption')).toHaveValue('Sunrise at the pier');
  });
});

test('from Compose: double-click a post, write its caption in full screen', async ({ page, app }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('p');
  await page.locator('#tabArrange').click();
  const card = page.locator('#gallery .gsec-new .card[data-key]').first();
  await card.dblclick();
  const ta = page.locator('#focusCaption textarea');
  await expect(ta).toBeVisible();
  await ta.fill('Breakfast with a view');
  if (process.env.SHOT) await page.screenshot({ path: '/tmp/fc1.png' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await card.click();
  await expect(page.locator('#pCaption')).toHaveValue('Breakfast with a view');

  // A text post: its picture in the viewer, with its caption.
  await page.locator('#pTextAfter').click();
  const text = page.locator('#gallery .gsec-new .card[data-key^="txt:"]').first();
  await text.dblclick();
  const vt = page.locator('#viewerCaption textarea');
  await expect(vt).toBeVisible();
  await vt.fill('More soon');
  await page.keyboard.press('Escape');
  await page.locator('#viewerClose').click();
  await text.click();
  await expect(page.locator('#pCaption')).toHaveValue('More soon');
});

/* global video -- the page's own function, used in page.evaluate */
test('a video post opened from Compose: its caption stays, its scene plays in a loop', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#list .tile', { hasText: 'VID_' }).first().click();
  await seek(page, 2); await page.keyboard.press('i'); await seek(page, 3); await page.keyboard.press('o');
  await page.locator('#tabArrange').click();
  await page.locator('#gallery .gsec-new .card[data-key]').first().dblclick();
  const box = page.locator('#focusCaption');
  await expect(box).toBeVisible();
  await box.locator('textarea').fill('Up in the clouds');
  await page.keyboard.press('Escape');

  // Playing runs past the scene's end: it starts the scene again, the caption stays.
  await page.evaluate(() => video().play());
  await page.waitForTimeout(2500);
  const t = await page.evaluate(() => video().currentTime);
  expect(t).toBeGreaterThanOrEqual(1.9);
  expect(t).toBeLessThanOrEqual(3.3);
  await expect(box).toBeVisible();
  await expect(box.locator('textarea')).toHaveValue('Up in the clouds');

  // Clicked somewhere else on the timeline: still this post's caption.
  await page.evaluate(() => { video().pause(); video().currentTime = 5; });
  await expect(box).toBeVisible();
  await expect(box.locator('textarea')).toHaveValue('Up in the clouds');
});
