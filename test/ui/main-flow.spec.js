'use strict';
// The main flow, as a traveller uses it: start a release, pick photos and a video
// scene, write a caption, add a day intro and a collage, review & publish to the
// (simulated) WhatsApp, and see the release as sent.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const readJson = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };
const tile = name => `#list .tile:has-text("${name}")`;

test('pick, compose, review & publish a release', async ({ page, app }) => {
  await page.goto(app.url);
  await expect(page.getByText('No releases yet.')).toBeVisible();

  await test.step('1 · Pick photos and a video scene', async () => {
    await page.getByRole('button', { name: 'New release' }).click();
    await expect(page.getByText('Picking for Release 1')).toBeVisible();
    await page.keyboard.press('p');                       // the first photo
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('p');                       // the second
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('p');                       // the third
    await expect.poll(() => (readJson(app.trip, '_favorites.json') || {}).favorites)
      .toEqual(['IMG_20260309_081200.jpg', 'IMG_20260309_094000.jpg', 'IMG_20260309_183500.jpg']);
    await page.locator(tile('VID_20260310_152000.mp4')).click();
    await page.keyboard.press('Space');
    await page.waitForTimeout(1200);
    await page.keyboard.press('i');
    await page.waitForTimeout(1200);
    await page.keyboard.press('o');
    await expect.poll(() => {
      const cuts = readJson(app.trip, 'VID_20260310_152000.mp4.cuts.json');
      return cuts && cuts.scenes ? cuts.scenes.length : 0;
    }).toBe(1);
    await expect(page.getByText(/Picking for Release 1 · 4 posts/)).toBeVisible();
  });

  await test.step('2 · Compose: caption, day intro, collage', async () => {
    await page.locator('#tabArrange').click();
    await page.locator('#gallery .card[data-key="img:IMG_20260309_183500.jpg"]').click();
    await page.locator('#pCaption').fill('Sunset on the beach 🌅');
    await expect.poll(() => JSON.stringify(readJson(app.trip, '_posts.json') || {})).toContain('Sunset on the beach');
    const before = await page.locator('#gallery .card').count();
    await page.locator('#gallery .gday .dayintro', { hasText: 'Day intro' }).first().click();
    await expect(page.locator('#gallery .card')).toHaveCount(before + 1);
    await page.locator('#gallery button', { hasText: 'Collage' }).first().click();
    await page.locator('.cphoto[title="IMG_20260309_081200.jpg"]').click();
    await page.locator('.cphoto[title="IMG_20260309_094000.jpg"]').click();
    await page.locator('.ctpl[title="Two polaroids"]').click();
    await page.locator('#collageGo').click();
    await expect(page.locator('#collageDlg')).not.toBeVisible();
    await expect.poll(() => JSON.stringify(readJson(app.trip, '_posts.json') || {})).toContain('collage');
  });

  await test.step('3 · Review & publish', async () => {
    await page.locator('#gallery .gsec-new button', { hasText: 'Review & publish' }).click();
    await expect(page.locator('#postsDlg')).toBeVisible();
    await expect(page.locator('#postsGo')).toBeEnabled();
    await page.locator('#postsGo').click();
    await expect(page.locator('#postsPhase')).toContainText('Published', { timeout: 60_000 });
    await page.locator('#postsClose').click();
  });

  await test.step('the release folder holds every post, all marked as sent', async () => {
    const { releases } = (await app.api('GET', '/api/releases')).data;
    expect(releases).toHaveLength(1);
    const part = releases[0].parts[0];
    // day intro, collage of photos 1 and 2 (no posts of their own), photo 3, video scene
    expect(part.items.map(i => i.type)).toEqual(['text', 'text', 'image', 'video']);   // intro and collage are pictures made from text posts
    expect(part.items.every(i => i.sentAt)).toBe(true);
    expect(page.whatsapp.posted).toEqual(part.items.map(i => i.key));
    const dir = path.join(app.trip, 'WhatsApp', 'Releases', releases[0].release, part.part);
    for (const it of part.items) expect(fs.existsSync(path.join(dir, it.file)), it.file).toBe(true);
    expect(part.items.some(i => i.type === 'video')).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'captions.txt'), 'utf8')).toContain('Sunset on the beach');
  });

  await test.step('the releases page shows what went out', async () => {
    await page.locator('#tabReleases').click();
    await expect(page.getByText(/photos? and videos? sent/)).toBeVisible();
    await expect(page.locator('#gallery, #postsCol').getByText('Release 1').first()).toBeVisible();
  });
});
