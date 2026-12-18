'use strict';
// The page's rules in public/rules.js: days, map pins and links, counts, cutting a release.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../../public/rules.js');

test('days: adding, ranges, weeks (also across months and years)', () => {
  assert.equal(R.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(R.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(R.addDays('2026-03-01', -1), '2026-02-28');
  assert.deepEqual(R.daysBetween('2026-11-29', '2026-12-02'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepEqual(R.daysBetween('2026-12-02', '2026-11-29'), []);
  assert.equal(R.weekStart('2026-11-29'), '2026-11-23', 'Sunday belongs to the week from Monday');
  assert.equal(R.weekStart('2026-11-23'), '2026-11-23');
});

test('German day ranges for map summaries', () => {
  assert.equal(R.dayRangeDe('2026-11-16'), '16.11.');
  assert.equal(R.dayRangeDe('2026-11-16', '2026-11-22'), '16.–22.11.');
  assert.equal(R.dayRangeDe('2026-11-30', '2026-12-06'), '30.11.–6.12.');
  assert.equal(R.dayRangeDe(''), '');
});

test('pins: thinned to at most 60, nearby spots first; the map link round-trips', () => {
  const grid = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) grid.push({ lat: -8 - i * 0.002, lon: 116 + j * 0.002 });
  const thin = R.thinPins(grid);
  assert.ok(thin.length <= R.MAX_PINS);
  assert.ok(thin.length > 10, 'spots far apart stay');
  assert.deepEqual(R.thinPins(grid.slice(0, 5)), grid.slice(0, 5), 'few pins stay as they are');

  const pins = [{ lat: -8.40123, lon: 116.10456 }, { lat: -8.35, lon: 116.2 }, { lat: 52.52, lon: 13.405 }];
  const code = R.encodePins(pins);
  assert.match(code, /^[A-Za-z0-9_-]+$/, 'URL-safe');
  assert.deepEqual(R.decodePins(code), pins);
});

test('mapSig changes when the spots change, not otherwise', () => {
  const a = [{ lat: -8.4, lon: 116.1 }, { lat: -8.3, lon: 116.2 }];
  assert.equal(R.mapSig(a), R.mapSig(a.map(p => ({ ...p }))));
  assert.notEqual(R.mapSig(a), R.mapSig([a[0]]));
  assert.notEqual(R.mapSig(a), R.mapSig([a[1], a[0]]));
  assert.equal(R.mapSig(null), '0:' + (5381).toString(36));
});

test('counts: collages count their photos, a split video counts once', () => {
  const items = [
    { type: 'image', sentAt: 'x' },
    { type: 'video', key: 'v#1', postKey: 'v', sentAt: 'x' },
    { type: 'video', key: 'v#2', postKey: 'v', sentAt: null },
    { type: 'text', collage: true, sources: ['a', 'b', 'c'], sentAt: 'x' },
    { type: 'text', sentAt: 'x' },
  ];
  assert.deepEqual(R.mediaCount(items), { photos: 4, videos: 1, texts: 1 });
  assert.deepEqual(R.mediaCount(items, true), { photos: 4, videos: 1, texts: 1 });
  assert.deepEqual(R.mediaCount(items.slice(2, 3), true), { photos: 0, videos: 0, texts: 0 }, 'an unsent piece is not counted');
  assert.equal(R.plural(1, 'photo'), '1 photo');
  assert.equal(R.plural(2, 'photo'), '2 photos');
  assert.equal(R.plural(1200, 'video'), (1200).toLocaleString() + ' videos');
});

// Items as the page has them: intros, media with a day, and text posts.
const intro = day => ({ kind: 'intro', day });
const media = day => ({ kind: 'media', day });
const text = () => ({ kind: 'text' });
const how = {
  isIntro: it => it.kind === 'intro', isMedia: it => it.kind === 'media', dayOf: it => it.day,
  autoIntro: day => ({ kind: 'intro', day, auto: true }),
};
const shape = parts => parts.map(p => p.items.map(i => (i.kind === 'intro' ? `${i.auto ? 'auto ' : ''}intro ${i.day}` : i.kind === 'media' ? `media ${i.day}` : 'text')));

test('a release that starts in the middle of a day begins with that day\'s intro again', () => {
  const parts = R.releaseParts([media('d2'), text(), intro('d3'), media('d3')], how);
  assert.deepEqual(shape(parts), [['auto intro d2', 'media d2', 'text', 'intro d3', 'media d3']]);
  assert.equal(parts[0].name, 'part 1 of 1');
});

test('a text post first does not open the release with another day\'s intro', () => {
  const parts = R.releaseParts([text(), intro('d2'), media('d2')], how);
  assert.deepEqual(shape(parts), [['text', 'intro d2', 'media d2']]);
});

test('intros with nothing after them are dropped', () => {
  const parts = R.releaseParts([intro('d1'), intro('d2'), media('d2'), intro('d3')], how);
  assert.deepEqual(shape(parts), [['intro d2', 'media d2']]);
  assert.deepEqual(R.releaseParts([], how), [{ name: 'part 1 of 1', items: [] }]);
});

test('older releases in parts: each part starts with an intro, none ends with one', () => {
  const items = [intro('d1'), media('d1'), media('d1'), intro('d2'), media('d2'), media('d2')];
  const parts = R.releaseParts(items, how, 4);
  assert.deepEqual(shape(parts), [
    ['intro d1', 'media d1', 'media d1'],
    ['intro d2', 'media d2', 'media d2'],
  ]);
  assert.deepEqual(parts.map(p => p.name), ['part 1 of 2', 'part 2 of 2']);
  const split = R.releaseParts([intro('d1'), media('d1'), media('d1'), media('d1'), media('d1')], how, 3);
  assert.deepEqual(shape(split), [['intro d1', 'media d1', 'media d1'], ['auto intro d1', 'media d1', 'media d1']]);
});

test('posts dragged out of time order: which ones, and the day they are released under', () => {
  const M = '2026-03-09', T = '2026-03-10', W = '2026-03-11';
  const o = (days, fixed) => R.timeOrder(days, fixed);
  assert.deepEqual(o([M, M, T, T]), { day: [M, M, T, T], moved: [false, false, false, false] }, 'in time order');
  assert.deepEqual(o([M, T, M, T]), { day: [M, M, M, T], moved: [false, true, false, false] }, 'a Tuesday video between Monday posts');
  assert.deepEqual(o([T, M, M, W]), { day: [M, M, M, W], moved: [true, false, false, false] }, 'at the start: the day of the first post in place');
  assert.deepEqual(o([M, '', T, '']).moved, [false, false, false, false], 'text posts are never out of order on their own');
  assert.deepEqual(o([M, T, '', M]).moved, [false, true, true, false], 'a text post after a moved post is part of that group');
  assert.deepEqual(o([M, T, T, M, M, W]), { day: [M, M, M, M, M, W], moved: [false, true, true, false, false, false] }, 'a block of hotel pictures');
  assert.deepEqual(o([T, M, T], [true, false, false]).moved, [false, false, false], 'day intros stay in place');
  assert.deepEqual(o([]), { day: [], moved: [] });
});

test('the main places of a journey, in the order they were visited', () => {
  // Spots around a place, several a day (lat, lon of the place, day, how many).
  const at = (lat, lon, day, n, hour = 9) => Array.from({ length: n }, (_, i) =>
    ({ lat: lat + (i % 3) * 0.01, lon: lon + (i % 2) * 0.01, t: `${day}T${String(hour + i % 10).padStart(2, '0')}:00:00` }));
  const BALI = [-8.65, 115.2], LOMBOK = [-8.58, 116.1], BAJO = [-8.49, 119.88], KOMODO = [-8.55, 119.49], MEDAN = [3.59, 98.67], LAWANG = [3.55, 98.12];
  const pts = [
    ...at(...BALI, '2026-10-15', 20), ...at(...BALI, '2026-10-16', 20),
    ...at(...LOMBOK, '2026-10-20', 15), ...at(...LOMBOK, '2026-10-21', 15),
    ...at(...BAJO, '2026-10-25', 10), ...at(...KOMODO, '2026-10-26', 25), ...at(...BAJO, '2026-10-27', 10),  // a boat trip
    ...at(...BALI, '2026-11-01', 12), ...at(...BALI, '2026-11-02', 12),                                     // back to Bali
    ...at(...MEDAN, '2026-11-05', 2),                                                                       // a stopover
    ...at(...LAWANG, '2026-11-06', 30), ...at(...LAWANG, '2026-11-07', 30),
  ];
  const stops = R.journeyStops(pts.reverse());   // in any order
  const near = (s, [lat, lon]) => R.kmBetween(s, { lat, lon }) < 10;
  assert.equal(stops.length, 5);
  assert.ok(near(stops[0], BALI) && near(stops[1], LOMBOK) && near(stops[2], BAJO) && near(stops[3], BALI) && near(stops[4], LAWANG));
  assert.deepEqual([stops[2].from, stops[2].to, stops[2].days], ['2026-10-25', '2026-10-27', 3], 'the Komodo trip counts to Labuan Bajo');
  assert.equal(stops[4].count, 60);
  assert.equal(R.journeyStops(pts, { max: 3 }).length, 3, 'at most max, the ones with the most days');
  assert.deepEqual(R.journeyStops([]), []);
  assert.equal(R.journeyStops(at(...MEDAN, '2026-11-05', 2)).length, 1, 'a stopover alone still counts');
});

test('the days of a journey: from the first to the last file with a location', () => {
  // Three photos at home without a location before leaving on the 18th, a screenshot after.
  const files = [
    { t: '2026-10-15T16:35' }, { t: '2026-10-16T20:25' }, { t: '2026-10-17T09:16' },
    { t: '2026-10-18T08:47', geo: { lat: -8.77, lon: 115.21 } },
    { t: '2026-10-19T11:03' },
    { t: '2026-10-20T13:31', geo: { lat: -8.7, lon: 115.2 } },
    { t: '2026-10-22T10:00' },
  ];
  assert.deepEqual(R.journeyDays(files), ['2026-10-18', '2026-10-19', '2026-10-20']);
  assert.deepEqual(R.journeyDays(files.filter(f => !f.geo)), ['2026-10-15', '2026-10-16', '2026-10-17', '2026-10-19', '2026-10-22'], 'no location at all: every day with a file');
  assert.deepEqual(R.journeyDays([]), []);
});

test('map view: all pins fit, and a click finds the pin under it', () => {
  const pins = [{ lat: -8.77, lon: 115.21 }, { lat: -8.44, lon: 116.04 }, { lat: 3.6, lon: 98.67 }, { lat: 7.6, lon: 99.04 }];
  const v = R.mapView(pins, 480, 600, { route: true });
  assert.equal(v.zoom, 5);
  for (const p of pins) {
    const q = R.mapPoint(v, 480, 600, p);
    assert.ok(q.x >= 30 && q.x <= 450 && q.y >= 50 && q.y <= 580, `inside with room for the marker: ${JSON.stringify(q)}`);
  }
  // Clicking a marker's head (it stands above its spot) finds that pin; open sea finds none.
  const q = R.mapPoint(v, 480, 600, pins[2]);
  assert.equal(R.pinAtPoint(v, 480, 600, pins, q.x, q.y - 18), 2);
  assert.equal(R.pinAtPoint(v, 480, 600, pins, 240, 300), -1);
  // The Mercator projection: the center is in the middle; one degree east is 256·2^z/360 px.
  const c = R.mapPoint(v, 480, 600, v);
  assert.ok(Math.abs(c.x - 240) < 1e-6 && Math.abs(c.y - 300) < 1e-6);
  assert.ok(Math.abs(R.mapPoint(v, 480, 600, { lat: v.lat, lon: v.lon + 1 }).x - 240 - 256 * 32 / 360) < 1e-6);
  assert.deepEqual(R.mapView([{ lat: 1, lon: 2 }], 480, 600, { route: true }), { lat: 1, lon: 2, zoom: 8 });
  assert.equal(R.mapView([], 480, 600), null);
});

test('journey places: named by island, town or region; added ones go where the detour is shortest', () => {
  assert.equal(R.areaName({ island: 'Lombok', town: 'Senaru', region: 'West Nusa Tenggara' }), 'Lombok');
  assert.equal(R.areaName({ island: '', town: 'Kuala Lumpur', region: 'Kuala Lumpur' }), 'Kuala Lumpur');
  assert.equal(R.areaName({ region: 'Bali' }), 'Bali');
  assert.equal(R.areaName(null), '');
  const bali = { lat: -8.65, lon: 115.2 }, lombok = { lat: -8.6, lon: 116.3 }, flores = { lat: -8.5, lon: 119.9 };
  const gili = { lat: -8.35, lon: 116.05 }, sumatra = { lat: 3.6, lon: 98.7 };
  assert.deepEqual(R.insertStops([bali, lombok, flores], [gili]), [bali, gili, lombok, flores]);
  assert.deepEqual(R.insertStops([bali, lombok, flores], [sumatra]), [sumatra, bali, lombok, flores]);
  assert.deepEqual(R.insertStops([], [gili]), [gili]);
});

test('map view: zooming keeps the place under the mouse, dragging moves the map with it', () => {
  const v = { lat: -8.5, lon: 116, zoom: 7 };
  const under = R.mapLatLon(v, 480, 600, 100, 150);
  const z = R.zoomAround(v, 480, 600, 100, 150, 1);
  assert.equal(z.zoom, 8);
  const q = R.mapPoint(z, 480, 600, under);
  assert.ok(Math.abs(q.x - 100) < 0.5 && Math.abs(q.y - 150) < 0.5, JSON.stringify(q));
  assert.equal(R.zoomAround({ ...v, zoom: 18 }, 480, 600, 0, 0, 1).zoom, 18, 'no further than street level');
  // Dragged 50 px right and 20 px down: what was at the center is now there.
  const p = R.panBy(v, 480, 600, 50, 20);
  const c = R.mapPoint(p, 480, 600, v);
  assert.ok(Math.abs(c.x - 290) < 0.5 && Math.abs(c.y - 320) < 0.5, JSON.stringify(c));
  assert.equal(p.zoom, 7);
});

test('map view: a point on the map and its place are the two ways round', () => {
  const v = { lat: -8.5, lon: 116, zoom: 7 };
  for (const p of [{ lat: -8.3, lon: 116.4 }, { lat: -9, lon: 115.2 }, { lat: 1.2, lon: 103.8 }]) {
    const q = R.mapPoint(v, 480, 600, p);
    const back = R.mapLatLon(v, 480, 600, q.x, q.y);
    assert.ok(Math.abs(back.lat - p.lat) < 1e-6 && Math.abs(back.lon - p.lon) < 1e-6, JSON.stringify(back));
  }
});
