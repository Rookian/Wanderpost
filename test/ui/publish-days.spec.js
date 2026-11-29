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

  // the draft still holds the second day
  await page.locator('#tabReleases').click();
  await expect(page.locator('.draft-card')).toContainText('2 posts');
});
