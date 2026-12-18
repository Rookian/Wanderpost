'use strict';
/* global postView, curEntry, Rules, mapViewOf, MAP_W, MAP_H, $ */
// A journey summary: the main places of the whole journey numbered on one map, joined in
// their order, with a caption written from the route; its places are edited on the map.
const { test, expect } = require('./fixtures');

// A map picture, as Google would send it (no key in tests).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function stubMaps(page, area) {
  const maps = [];
  await page.route('**/daymap?*', route => { maps.push(route.request().url()); return route.fulfill({ body: PNG, contentType: 'image/png' }); });
  await page.route('**/api/area?*', route => {
    const lat = Number(new URL(route.request().url()).searchParams.get('lat'));
    return route.fulfill({ json: { area: area(lat) } });
  });
  return maps;
}
const SENARU = { island: '', town: 'Senaru', region: 'West Nusa Tenggara', country: 'Indonesia' };
const labels = page => page.evaluate(() => postView(curEntry()).map.map(p => p.label));

// A point of the editor's map in the page: a pin's head, or a place (lat, lon).
async function mapEditPoint(page, { label, at }) {
  return page.evaluate(([label, at]) => {
    const pins = postView(curEntry()).map;
    const view = mapViewOf(pins);
    const q = Rules.mapPoint(view, MAP_W, MAP_H, at || pins.find(p => p.label === label));
    const r = $('#mapEditCanvas').getBoundingClientRect();
    return { x: r.left + q.x * r.width / MAP_W, y: r.top + (q.y - (at ? 0 : 18)) * r.height / MAP_H };
  }, [label || null, at || null]);
}

test('journey summary: main places, names, a caption from the route', async ({ page, app }) => {
  const maps = await stubMaps(page, () => SENARU);
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('p');
  // Right in the release, in Pick: it opens Compose with the summary.
  await expect(page.locator('#gallery .gsec-new button', { hasText: 'Journey summary' })).toHaveCount(0);
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();
  await expect(page.locator('#tabArrange')).toHaveClass(/\bon\b/);

  // At the start of the release, its editor on the right, without a list of places.
  const first = page.locator('#gallery .gsec-new .card[data-key]').first();
  await expect(first).toHaveAttribute('data-key', /^txt:/);
  await expect(page.locator('#mapsumInfo')).toContainText('1 main place');
  await expect(page.locator('#spotsField')).toBeHidden();
  // All seven files are within a few km of each other: one place, named by its town.
  await expect.poll(() => labels(page)).toEqual(['Senaru']);
  // Its map is land and sea only, at the center and zoom from the page: the route and its
  // numbered pins are drawn by the page, so they follow zooming at once.
  await expect.poll(() => maps.some(u => u.includes('bare=1') && !u.includes('&p=') && /[?&]c=-?[\d.]+,-?[\d.]+&z=\d+/.test(u))).toBe(true);

  await page.locator('#mapsumInfo button', { hasText: 'Write the caption from the route' }).click();
  await expect(page.locator('#pCaption')).toHaveValue('2 Tage durch Indonesien: Senaru.');

  // Renamed right on the map: a click on the pin, a new name.
  await page.locator('#mapsumInfo button', { hasText: 'Edit the map' }).click();
  await expect(page.locator('#mapEditDlg')).toBeVisible();
  const pin = await mapEditPoint(page, { label: 'Senaru' });
  await page.mouse.click(pin.x, pin.y);
  await expect(page.locator('#mapEditPop')).toContainText('2 days');
  await page.locator('#mapEditPop input').fill('Rinjani');
  await page.locator('#mapEditPop input').press('Enter');
  await expect.poll(() => labels(page)).toEqual(['Rinjani']);
  await page.locator('#mapEditDone').click();
  await page.locator('#mapsumInfo button', { hasText: 'Write the caption from the route' }).click();
  await expect(page.locator('#pCaption')).toHaveValue('2 Tage durch Indonesien: Rinjani.');
});

test('journey summary also in a release with nothing picked yet', async ({ page, app }) => {
  await stubMaps(page, () => SENARU);
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();
  await expect(page.locator('#gallery .gsec-new .card[data-key]')).toHaveCount(1);
  await expect(page.locator('#mapsumInfo')).toContainText('1 main place');
});

// On the map: named by island, a place added where you click, one found by name, one taken
// off (and back), all by clicking on the map.
test('journey map: add, rename and take off places right on the map', async ({ page, app }) => {
  await stubMaps(page, lat => lat > -8.2
    ? { island: 'Gili Air', town: 'Gili Indah', region: 'West Nusa Tenggara', country: 'Indonesia' }
    : { island: 'Lombok', town: 'Senaru', region: 'West Nusa Tenggara', country: 'Indonesia' });
  await page.route('**/api/find-place?*', route => route.fulfill({ json: { place: { name: 'Kuta, Lombok', lat: -8.89, lon: 116.28 } } }));
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();
  await expect.poll(() => labels(page)).toEqual(['Lombok']);

  // A click on the preview's map opens it big.
  const box = await page.locator('#postCanvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
  await expect(page.locator('#mapEditDlg')).toBeVisible();

  // A click on an empty spot: a new place there, named by its island.
  const pins = await page.evaluate(() => postView(curEntry()).map.map(p => ({ lat: p.lat, lon: p.lon })));
  const spot = await mapEditPoint(page, { at: { lat: pins[0].lat + 0.3, lon: pins[0].lon - 0.3 } });
  await page.mouse.click(spot.x, spot.y);
  await expect(page.locator('#mapEditPop')).toContainText('A new place here');
  await expect(page.locator('#mapEditPop input')).toHaveValue('Gili Air');
  await page.locator('#mapEditPop button', { hasText: 'Add' }).click();
  await expect.poll(() => labels(page).then(l => l.sort())).toEqual(['Gili Air', 'Lombok']);
  // Right where the click was.
  const added = await page.evaluate(() => curEntry().cfg.mapsum.added[0]);
  expect(Math.abs(added.lat - (pins[0].lat + 0.3))).toBeLessThan(0.02);
  expect(Math.abs(added.lon - (pins[0].lon - 0.3))).toBeLessThan(0.02);

  // One found by its name.
  await page.locator('#mapEditFind input').fill('Kuta Lombok');
  await page.locator('#mapEditFind button').click();
  await expect.poll(() => labels(page).then(l => l.sort())).toEqual(['Gili Air', 'Kuta Lombok', 'Lombok']);

  // Taken off with a click on its pin, listed below the map, and put back from there.
  const lombok = await mapEditPoint(page, { label: 'Lombok' });
  await page.mouse.click(lombok.x, lombok.y);
  await page.locator('#mapEditPop button', { hasText: 'Take off' }).click();
  await expect.poll(() => labels(page).then(l => l.sort())).toEqual(['Gili Air', 'Kuta Lombok']);
  await expect(page.locator('#mapEditOff')).toContainText('Lombok');
  await page.locator('#mapEditOff button', { hasText: 'Lombok' }).click();
  await expect.poll(() => labels(page).then(l => l.sort())).toEqual(['Gili Air', 'Kuta Lombok', 'Lombok']);
});

// Zoomed and moved on the map: the card shows it like that, Fit all goes back.
test('journey map: zoom in and out and move the map', async ({ page, app }) => {
  const maps = await stubMaps(page, () => SENARU);
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.locator('#pickBar button', { hasText: 'Journey summary' }).click();
  await page.locator('#mapsumInfo button', { hasText: 'Edit the map' }).click();
  const view = () => page.evaluate(() => curEntry().cfg.mapsum.view || null);
  await expect(page.locator('#mapEditFit')).toBeDisabled();

  // One place: zoom 8 to start; ＋ and the wheel zoom in, − out.
  await page.locator('#mapEditIn').click();
  await expect.poll(view).toMatchObject({ zoom: 9 });
  const box = await page.locator('#mapEditCanvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -100);
  await expect.poll(view).toMatchObject({ zoom: 10 });
  await page.waitForTimeout(250);
  await page.mouse.wheel(0, 100);
  await expect.poll(view).toMatchObject({ zoom: 9 });
  await page.locator('#mapEditOut').click();
  await expect.poll(view).toMatchObject({ zoom: 8 });

  // Dragged: the map moves (east of it comes into view when dragging left), no place is added.
  const before = await view();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await view()).lon > before.lon).toBe(true);
  await expect(page.locator('#mapEditPop')).toBeHidden();
  expect(await page.evaluate(() => (curEntry().cfg.mapsum.added || []).length)).toBe(0);
  // The card's map is asked for with that view.
  const v = await view();
  await expect.poll(() => maps.some(u => u.includes(`c=${v.lat.toFixed(5)},${v.lon.toFixed(5)}&z=8`))).toBe(true);

  // The pins follow the zoom: two places close together are apart when zoomed in, and
  // each can be clicked on its own.
  await page.locator('#mapEditFit').click();
  await page.locator('#mapEditFind input').fill('Senaru Village');
  await page.route('**/api/find-place?*', route => route.fulfill({ json: { place: { name: 'Senaru', lat: -8.3, lon: 116.41 } } }));
  await page.locator('#mapEditFind button').click();
  await expect.poll(() => page.evaluate(() => postView(curEntry()).map.length)).toBe(2);
  const gap = () => page.evaluate(() => {
    const pins = postView(curEntry()).map, v = mapViewOf(pins);
    const [a, b] = pins.map(p => Rules.mapPoint(v, MAP_W, MAP_H, p));
    return Math.hypot(a.x - b.x, a.y - b.y);
  });
  // Zoomed out, they lie on each other; zoomed in, they come apart.
  for (let i = 0; i < 6; i++) await page.locator('#mapEditOut').click();
  await expect.poll(gap).toBeLessThan(10);
  for (let i = 0; i < 12 && (await gap()) < 60; i++) {
    const before = await gap();
    await page.locator('#mapEditIn').click();
    await expect.poll(gap).toBeGreaterThan(before * 1.5);
  }
  expect(await gap()).toBeGreaterThanOrEqual(60);
  for (const name of ['Senaru', 'Senaru Village']) {
    const at = await mapEditPoint(page, { label: name });
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('#mapEditPop input')).toHaveValue(name);
    await page.locator('#mapEditPop button', { hasText: 'Cancel' }).click();
  }

  // Fit all: every place again.
  await page.locator('#mapEditFit').click();
  await expect.poll(view).toBe(null);
});
