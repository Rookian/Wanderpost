'use strict';
/* global postView, curEntry, Rules, mapViewOf, MAP_W, MAP_H, MAP_BOX, $ */
// A journey summary: the main places of the whole journey numbered on one map, joined in
// their order, with a caption written from the route.
const { test, expect } = require('./fixtures');

test('journey summary: main places, names, a caption from the route', async ({ page, app }) => {
  // The place lookup (OpenStreetMap / Google) answers with a town.
  await page.route('**/api/place?*', route => route.fulfill({ json: { place: { name: 'Senaru, West Nusa Tenggara', poi: '', country: 'Indonesia' }, provider: 'osm' } }));
  await page.route('**/api/area?*', route => route.fulfill({ json: { area: { island: '', town: 'Senaru', region: 'West Nusa Tenggara', country: 'Indonesia' } } }));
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

// A journey's map: its places named next to their pins, one added by name, one taken off
// by a click on its pin (and back with Undo).
test('journey map: labels, add a place, click a pin to take it off', async ({ page, app }) => {
  await page.route('**/api/area?*', route => {
    const lat = Number(new URL(route.request().url()).searchParams.get('lat'));
    const area = lat > -8.33
      ? { island: 'Gili Air', town: 'Gili Indah', region: 'West Nusa Tenggara', country: 'Indonesia' }
      : { island: 'Lombok', town: 'Senaru', region: 'West Nusa Tenggara', country: 'Indonesia' };
    return route.fulfill({ json: { area } });
  });
  await page.route('**/api/find-place?*', route => route.fulfill({ json: { place: { name: 'Gili Air, Indonesien', lat: -8.36, lon: 116.08 } } }));
  // A map picture, as Google would send it (no key in tests).
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const maps = [];
  await page.route('**/daymap?*', route => { maps.push(route.request().url()); return route.fulfill({ body: png, contentType: 'image/png' }); });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();

  // Named by its island; its town and region to choose from.
  await expect(page.locator('#spotsInfo .stop-name')).toHaveValue('Lombok');
  await expect(page.locator('#spotsInfo datalist option')).toHaveCount(3);
  // The map has its center and zoom from the page, so the page knows where the pins are.
  await expect.poll(() => maps.some(u => /[?&]c=-?[\d.]+,-?[\d.]+&z=\d+/.test(u))).toBe(true);
  // The name is drawn next to the pin on the post.
  await expect.poll(() => page.evaluate(() => postView(curEntry()).map.map(p => p.label))).toEqual(['Lombok']);

  // Add a place by its name: it goes on the map and into the list.
  await page.locator('#mapsumInfo .add-place input').fill('Gili Air');
  await page.locator('#mapsumInfo .add-place button').click();
  await expect(page.locator('#spotsInfo .spot')).toHaveCount(2);
  await expect(page.locator('#spotsInfo .spot', { hasText: 'added by you' }).locator('.stop-name')).toHaveValue('Gili Air');
  await expect.poll(() => page.evaluate(() => postView(curEntry()).map.map(p => p.label).sort())).toEqual(['Gili Air', 'Lombok']);

  // A click on the pin of Lombok in the preview takes it off; Undo brings it back.
  const at = await page.evaluate(() => {
    const pins = postView(curEntry()).map;
    const i = pins.findIndex(p => p.label === 'Lombok');
    const q = Rules.mapPoint(mapViewOf(pins), MAP_W, MAP_H, pins[i]);
    const r = $('#postCanvas').getBoundingClientRect();
    const px = MAP_BOX.x + q.x * MAP_BOX.w / MAP_W, py = MAP_BOX.y + (q.y - 18) * MAP_BOX.h / MAP_H;
    return { x: r.left + px * r.width / 1080, y: r.top + py * r.height / 1920 };
  });
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('#toast')).toContainText('Lombok taken off the map');
  await expect.poll(() => page.evaluate(() => postView(curEntry()).map.map(p => p.label))).toEqual(['Gili Air']);
  await page.locator('#toast .toast-act').click();
  await expect.poll(() => page.evaluate(() => postView(curEntry()).map.length)).toBe(2);
});
