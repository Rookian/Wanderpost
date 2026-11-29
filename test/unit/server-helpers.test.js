'use strict';
// Pure helpers of server.js: dates, positions, crops, video sizing.
const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../../server.js');

test('stamp builds sortable local time strings and rejects impossible dates', () => {
  assert.equal(s.stamp(2026, 3, 9, 8, 5, 0), '2026-03-09T08:05:00');
  assert.equal(s.stamp('2026', '12', '31'), '2026-12-31T00:00:00');
  assert.equal(s.stamp(1989, 1, 1), null);
  assert.equal(s.stamp(2026, 13, 1), null);
  assert.equal(s.stamp(2026, 1, 1, 24), null);
});

test('stampFromDate uses local time and handles invalid dates', () => {
  assert.equal(s.stampFromDate(new Date(2026, 2, 9, 7, 5, 3)), '2026-03-09T07:05:03');
  assert.equal(s.stampFromDate(new Date('nope')), null);
});

test('dateFromName reads camera, phone and WhatsApp file names', () => {
  assert.equal(s.dateFromName('IMG_20260309_081200.jpg'), '2026-03-09T08:12:00');
  assert.equal(s.dateFromName('PXL_20260310-152000123.mp4'), '2026-03-10T15:20:00');
  assert.equal(s.dateFromName('Screenshot 2026-03-11 18.40.00.png'), '2026-03-11T18:40:00');
  assert.equal(s.dateFromName('IMG-20260311-WA0004.jpg'), '2026-03-11T00:00:00');
  assert.equal(s.dateFromName('GOPR0042.MP4'), null);
});

test('validGeo rounds and drops missing or impossible positions', () => {
  assert.deepEqual(s.validGeo(-8.4123456789, 116.1), { lat: -8.412346, lon: 116.1 });
  assert.equal(s.validGeo(0, 0), null, '0,0 means "no GPS fix"');
  assert.equal(s.validGeo(91, 10), null);
  assert.equal(s.validGeo(NaN, 10), null);
});

test('parseIso6709 reads the position written by phones into videos', () => {
  assert.deepEqual(s.parseIso6709('-08.4012+116.1034/'), { lat: -8.4012, lon: 116.1034 });
  assert.equal(s.parseIso6709('garbage'), null);
  assert.equal(s.parseIso6709(undefined), null);
});

test('cleanCrop keeps a crop inside the picture and ignores no-op crops', () => {
  assert.deepEqual(s.cleanCrop({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 }), { x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
  assert.deepEqual(s.cleanCrop({ x: 0.8, y: 0, w: 0.5, h: 1 }), { x: 0.8, y: 0, w: 0.2, h: 1 }, 'cut at the right edge, exactly');
  assert.equal(s.cleanCrop({ x: 0, y: 0, w: 1, h: 1 }), null, 'the whole picture is no crop');
  assert.equal(s.cleanCrop({ x: 0.5, y: 0.5, w: 0.01, h: 0.3 }), null, 'too small');
  assert.equal(s.cleanCrop(null), null);
});

test('cleanSpeed only allows the offered slow-motion speeds', () => {
  assert.equal(s.cleanSpeed(0.5), 0.5);
  assert.equal(s.cleanSpeed('0.25'), 0.25);
  assert.equal(s.cleanSpeed(2), 1);
  assert.equal(s.cleanSpeed('x'), 1);
});

test('mediaType tells photos from videos by extension', () => {
  assert.equal(s.mediaType('a.JPG'), 'image');
  assert.equal(s.mediaType('b.mov'), 'video');
  assert.equal(s.mediaType('_posts.json'), null);
});

test('journeyName trims, limits and requires a name', () => {
  assert.equal(s.journeyName('  Bali 2026 '), 'Bali 2026');
  assert.equal(s.journeyName('x'.repeat(100)).length, 80);
  assert.throws(() => s.journeyName('  '), err => err.code === 400);
});

test('dataUrlBuffer accepts only data URLs of the expected type', () => {
  const buf = s.dataUrlBuffer('data:image/jpeg;base64,' + Buffer.from('hi').toString('base64'), 'image/jpeg');
  assert.equal(buf.toString(), 'hi');
  assert.throws(() => s.dataUrlBuffer('data:image/png;base64,AA==', 'image/jpeg'), err => err.code === 400);
});

test('parseAnimals reads the AI answer defensively', () => {
  const text = 'Sure! {"animals":[{"en":"Green sea turtle","scientific":"Chelonia mydas","level":"species","group":"turtle","confidence":"high"},{"en":"","scientific":""},{"en":"Odd","group":"dragon","confidence":"sure"}]}';
  const out = s.parseAnimals(text);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { en: 'Green sea turtle', de: 'Green sea turtle', scientific: 'Chelonia mydas', level: 'species', group: 'turtle', confidence: 'high' });
  assert.equal(out[1].group, 'other');
  assert.equal(out[1].confidence, 'low');
  assert.throws(() => s.parseAnimals('no json here'), /could not be read/);
});

test('distM measures distances on the globe', () => {
  const d = s.distM({ lat: 0, lon: 0 }, { lat: 0, lon: 1 });
  assert.ok(Math.abs(d - 111195) < 50, `1° of longitude at the equator, got ${d}`);
  assert.equal(s.distM({ lat: -8.4, lon: 116 }, { lat: -8.4, lon: 116 }), 0);
});

test('osmKind names the interesting OpenStreetMap places', () => {
  assert.equal(s.osmKind({ place: 'village' }), 'Village');
  assert.equal(s.osmKind({ natural: 'volcano' }), 'Volcano');
  assert.equal(s.osmKind({ waterway: 'waterfall' }), 'Waterfall');
  assert.equal(s.osmKind({ amenity: 'place_of_worship', religion: 'hindu' }), 'Temple');
  assert.equal(s.osmKind({ amenity: 'place_of_worship', religion: 'christian' }), null);
  assert.equal(s.osmKind({ shop: 'bakery' }), null);
});

test('sameFolder ignores case and trailing separators (Windows paths)', () => {
  assert.ok(s.sameFolder('/Trips/Bali', '/trips/bali/'));
  assert.ok(!s.sameFolder('/trips/bali', '/trips/lombok'));
});

test('release and part folder names', () => {
  assert.ok(s.RELEASE_RE.test('2026-11-27 release 6'));
  assert.ok(!s.RELEASE_RE.test('release 6'));
  assert.deepEqual('part 2 of 3'.match(s.PART_RE).slice(1), ['2', '3']);
});

test('videoBitrateK keeps a clip under the size limit', () => {
  const L = s.DEFAULT_LIMITS;
  for (const sec of [5, 30, 90]) {
    const k = s.videoBitrateK(sec, L);
    const mb = (k + 160) * 1000 * sec / 8 / 1e6;
    assert.ok(mb <= L.maxVideoMB, `${sec}s -> ${k} kbit/s = ${mb.toFixed(2)} MB`);
  }
  assert.equal(s.videoBitrateK(1, L), 8000, 'capped at 8 Mbit/s');
  assert.equal(s.videoBitrateK(10000, L), 500, 'never below 500 kbit/s');
});

test('videoPieces splits long or demanding scenes, but never below 5 s pieces', () => {
  const L = s.DEFAULT_LIMITS;
  assert.equal(s.videoPieces(60, null, L), 1, 'unknown need: only the 90 s limit counts');
  assert.equal(s.videoPieces(200, null, L), 3);
  assert.equal(s.videoPieces(20, 1500, L), 1, 'a calm scene fits in one post');
  const k = s.videoPieces(60, 9000, L);
  assert.ok(k > 1, 'a demanding scene gets more posts');
  assert.ok(60 / k >= s.MIN_PIECE_SECONDS);
  assert.equal(s.videoPieces(8, 9000, L), 1, 'would give pieces under 5 s');
});

test('statusVideoFilter turns, crops, slows down and scales to the limits', () => {
  const L = s.DEFAULT_LIMITS;
  const f = s.statusVideoFilter(L, 4000, 90, 0.5, { x: 0.1, y: 0, w: 0.5, h: 1 }, 60);
  assert.match(f, /^transpose=1,crop=/);
  assert.match(f, /setpts=PTS\/0\.5,/);
  assert.doesNotMatch(f, /fps=30/, '60 fps at half speed is 30 fps: nothing to drop');
  assert.match(f, /min\(iw,1920\)/);
  assert.match(f, /min\(iw,720\)/, 'short side 720 px');
  assert.match(s.statusVideoFilter(L, 4000, 0, 1, null, 60), /fps=30,/, '60 fps is reduced to 30');
  assert.match(s.statusVideoFilter(L, 900, 0, 1, null, 30), /min\(iw,480\)/, 'low bitrate: 480 px');
});

test('statusVideoArgs makes an H.264/AAC MP4 with the bitrate cap', () => {
  const args = s.statusVideoArgs('in.mp4', 2, 12, 'out.mp4', s.DEFAULT_LIMITS, 3000);
  const at = k => args[args.indexOf(k) + 1];
  assert.equal(args[args.length - 1], 'out.mp4');
  assert.ok(args.includes('libx264'));
  assert.equal(at('-ss'), '2');
  assert.ok(args.join(' ').includes('3000k'));
});

test('localStampAt shows a UTC camera time in the time zone of the place', () => {
  const utc = new Date('2026-03-10T07:20:00Z');
  assert.equal(s.localStampAt(utc, { lat: -8.37, lon: 116.22 }), '2026-03-10T15:20:00', 'Lombok, UTC+8');
  assert.equal(s.localStampAt(utc, { lat: 52.52, lon: 13.4 }), '2026-03-10T08:20:00', 'Berlin, UTC+1 in March');
  assert.equal(s.localStampAt(new Date('x'), null), null);
});
