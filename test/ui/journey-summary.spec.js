'use strict';
// A journey summary: the main places of the whole journey numbered on one map, joined in
// their order, with a caption written from the route.
const { test, expect } = require('./fixtures');

test('journey summary: main places, names, a caption from the route', async ({ page, app }) => {
  // The place lookup (OpenStreetMap / Google) answers with a town.
  await page.route('**/api/place?*', route => route.fulfill({ json: { place: { name: 'Senaru, West Nusa Tenggara', poi: '', country: 'Indonesia' }, provider: 'osm' } }));
  const maps = [];
  page.on('request', r => { if (r.url().includes('/daymap')) maps.push(r.url()); });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('p');
  // Right in the release, in Pick: it opens Compose with the summary.
  await expect(page.locator('#gallery .gsec-new button', { hasText: 'Journey summary' })).toHaveCount(0);
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();
  await expect(page.locator('#tabArrange')).toHaveClass(/\bon\b/);

  // At the start of the release, its editor on the right.
  const first = page.locator('#gallery .gsec-new .card[data-key]').first();
  await expect(first).toHaveAttribute('data-key', /^txt:/);
  await expect(page.locator('#mapsumInfo')).toContainText('1 main place');
  // All seven files are within a few km of each other: one place, two days.
  await expect(page.locator('#spotsInfo .spot')).toHaveCount(1);
  await expect(page.locator('#spotsInfo .spot .when')).toContainText('2 days');
  await expect(page.locator('#spotsInfo .stop-name')).toHaveValue('Senaru');
  // Its map is the numbered route map.
  await expect.poll(() => maps.some(u => u.includes('route=1'))).toBe(true);

  await page.locator('#mapsumInfo button', { hasText: 'Write the caption from the route' }).click();
  await expect(page.locator('#pCaption')).toHaveValue('2 Tage durch Indonesien: Senaru.');

  // A name of your own counts for the caption.
  await page.locator('#spotsInfo .stop-name').fill('Rinjani');
  await page.locator('#spotsInfo .stop-name').press('Enter');
  await page.locator('#mapsumInfo button', { hasText: 'Write the caption from the route' }).click();
  await expect(page.locator('#pCaption')).toHaveValue('2 Tage durch Indonesien: Rinjani.');
});

test('journey summary also in a release with nothing picked yet', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();
  await expect(page.locator('#gallery .gsec-new .card[data-key]')).toHaveCount(1);
  await expect(page.locator('#mapsumInfo')).toContainText('1 main place');
});
