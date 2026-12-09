'use strict';
// Publishing up to a chosen day: the later days stay in the draft for the next release.
const { test, expect } = require('./fixtures');

test('publish only the first day; the second stays in the draft', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.getByText('Picking for Release 1')).toBeVisible();
  for (const name of ['IMG_20260309_081200.jpg', 'IMG_20260309_094000.jpg', 'IMG_20260310_070500.jpg', 'IMG_20260310_101500.jpg']) {
    await page.locator(`#list .tile:has-text("${name}")`).click();
    await page.keyboard.press('p');
  }
  await expect(page.getByText(/Picking for Release 1 · 4 posts/)).toBeVisible();

  await page.locator('#tabArrange').click();
  await page.locator('#gallery .gsec-new button', { hasText: 'Review & publish' }).click();
  const days = page.locator('#postsDays');
  await expect(days).toBeVisible();
  await expect(days.locator('option')).toHaveText([/^only .*· 1 day, 3 posts$/, /^all 2 days · 5 posts$/]);   // + the automatic day intro
  await days.selectOption({ index: 0 });
  await page.locator('#postsGo').click();
  await expect(page.locator('#postsPhase')).toContainText('Published', { timeout: 60_000 });
  await page.locator('#postsClose').click();

  const { releases } = (await app.api('GET', '/api/releases')).data;
  const keys = releases[0].parts[0].items.map(i => i.key);
  expect(keys).toHaveLength(3);
  expect(keys.filter(k => k.startsWith('img:'))).toEqual(['img:IMG_20260309_081200.jpg', 'img:IMG_20260309_094000.jpg']);
  expect(app.whatsapp.posted()).toEqual(releases[0].parts[0].items.map(i => i.file));

  // the draft still holds the second day: it is the next step of the same release
  await page.locator('#tabReleases').click();
  await expect(page.locator('.draft-card')).toContainText('2 posts');
  await expect(page.locator('.draft-card > b')).toHaveText('Release 1');

  // The draft's card lists the step that went out and what is still to publish.
  const steps = page.locator('.draft-card .steps .step');
  await expect(steps).toHaveCount(2);
  await expect(steps.nth(0)).toContainText('Release 1A');
  await expect(steps.nth(0)).toContainText('3 posts');
  await expect(steps.nth(0)).toContainText(/Mon.*9/);
  await expect(steps.nth(0)).toContainText('sent');
  await expect(steps.nth(1)).toContainText('Release 1B');
  await expect(steps.nth(1)).toContainText(/Tue.*10/);
  await expect(steps.nth(1)).toContainText('still to publish');
  // Below: one line for the release over its step, no "Release 2" of its own.
  const head = page.locator('#gallery .steps-line');
  await expect(head).toContainText('Release 1');
  await expect(head).toContainText('1 step');
  await expect(head).toContainText('3 posts, all sent');
  await expect(head).toContainText('1B: 2 posts still to publish');
  await expect(page.locator('#gallery')).not.toContainText('Release 2');

  // A step sent only in part: the release line says how much went out.
  const { releases: rs } = (await app.api('GET', '/api/releases')).data;
  const part = rs[0].parts[0];
  await app.api('POST', '/api/releases/sent', { release: rs[0].release, part: part.part, keys: [part.items[0].key], sent: false });
  await page.reload();
  await page.locator('#tabReleases').click();
  await expect(page.locator('#gallery .steps-line')).toContainText('2 of 3 posts sent');
  if (process.env.SHOT) await page.screenshot({ path: '/tmp/rel.png' });
  await expect(page.locator('.draft-card .steps .step').nth(0)).toContainText('2 of 3 sent');
  if (process.env.SHOT) await page.locator('.draft-card').screenshot({ path: '/tmp/steps.png' });

  // The rest goes out: the release is complete, its steps stay together as 1A and 1B,
  // and the next new draft is Release 2.
  await page.locator('.draft-card button', { hasText: 'Review & publish' }).click();
  await expect(page.locator('#postsTitle')).toHaveText('Review & publish · Release 1, step B');
  await page.locator('#postsGo').click();
  await expect(page.locator('#postsPhase')).toContainText('Published', { timeout: 60_000 });
  await page.locator('#postsClose').click();
  await page.locator('#tabReleases').click();
  await expect(page.locator('#gallery .steps-line')).toContainText('2 steps');
  await expect(page.locator('#gallery')).toContainText('Release 1A');
  await expect(page.locator('#gallery')).toContainText('Release 1B');
  await page.reload();   // the steps stay together after the draft is gone
  await page.locator('#tabReleases').click();
  await expect(page.locator('#gallery .steps-line')).toContainText('Release 1');
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.getByText('Picking for Release 2')).toBeVisible();
});

test('the day choice counts split videos like the button does', async ({ page, app }) => {
  const { seek } = require('./fixtures');
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#list .tile:has-text("IMG_20260309_081200.jpg")').click();
  await page.keyboard.press('p');
  await page.locator('#list .tile:has-text("VID_20260310_152000.mp4")').click();
  await seek(page, 0.5); await page.keyboard.press('i'); await seek(page, 3.5); await page.keyboard.press('o');
  await page.locator('#tabArrange').click();
  await page.locator('#gallery .gsec-new button', { hasText: 'Review & publish' }).click();
  await expect(page.locator('#postsGo')).toBeEnabled();
  // As if the video check found the video needs 3 posts to stay sharp.
  await page.evaluate(() => {
    /* global exportList, videoPieces, pieceKey, updatePostsExportInfo -- the page's own functions */
    const v = exportList().find(e => e.type === 'video');
    videoPieces.set(pieceKey(v), 3);
    updatePostsExportInfo();
  });
  const go = await page.locator('#postsGo').textContent();
  const all = await page.locator('#postsDays option').last().textContent();
  const n = go.match(/(\d+) posts/)[1];
  expect(all).toContain(`${n} posts`);
  await expect(page.locator('#postsExportSummary')).toContainText(`${n} posts go`);
});
