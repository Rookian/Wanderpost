'use strict';
// The files of a journey: listing with dates and places, marks kept in the folder,
// thumbnails, and that nothing outside the folder can be read.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer } = require('../helpers/server');

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const readJson = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

test('media', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());

  await t.test('items carry type, capture time and GPS position', async () => {
    const { data } = await app.api('GET', '/api/items');
    assert.equal(data.items.length, 7);
    const byName = Object.fromEntries(data.items.map(i => [i.name, i]));
    const photo = byName['IMG_20260309_081200.jpg'];
    assert.equal(photo.type, 'image');
    assert.equal(photo.date, '2026-03-09T08:12:00');
    assert.ok(Math.abs(photo.geo.lat - -8.401) < 1e-3 && Math.abs(photo.geo.lon - 116.101) < 1e-3);
    // capture times from EXIF, not from the file name or the file date
    assert.ok(data.items.filter(i => i.type === 'image').every(i => i.dateSource === 'capture'));
    if (hasFfmpeg) {
      const video = byName['VID_20260310_152000.mp4'];
      assert.equal(video.type, 'video');
      assert.equal(video.date, '2026-03-10T15:20:00', 'UTC camera time shown as local time');
      assert.ok(Math.abs(video.duration - 6) < 0.2);
    }
  });

  await t.test('picks, hearts, turns, crops and scenes are kept in the folder', async () => {
    const name = 'IMG_20260309_094000.jpg';
    assert.equal((await app.api('POST', '/api/favorite', { name, value: true })).status, 200);
    assert.equal((await app.api('POST', '/api/love', { name, value: true })).status, 200);
    assert.equal((await app.api('POST', '/api/rotate', { name, value: 90 })).data.rotate, 90);
    assert.equal((await app.api('POST', '/api/crop', { name, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } })).status, 200);
    const scenes = [{ start: 1, end: 4, speed: 0.5 }];
    assert.equal((await app.api('POST', '/api/scenes', { name: 'VID_20260310_152000.mp4', scenes })).status, 200);

    assert.ok(JSON.stringify(readJson(app.trip, '_favorites.json')).includes(name));
    assert.equal(readJson(app.trip, '_rotations.json').rotations[name], 90);
    assert.equal(readJson(app.trip, '_crops.json').crops[name].w, 0.5);
    const saved = readJson(app.trip, 'VID_20260310_152000.mp4.cuts.json');
    assert.equal(JSON.stringify(saved).includes('"speed":0.5'), true);

    const item = (await app.api('GET', '/api/items')).data.items.find(i => i.name === name);
    assert.equal(item.favorite, true);
    assert.equal(item.rotate, 90);
    assert.equal(item.loved, true);
  });

  await t.test('videos cannot be picks; names outside the folder or of other file types are refused', async () => {
    assert.equal((await app.api('POST', '/api/favorite', { name: 'VID_20260310_152000.mp4', value: true })).status, 400);
    assert.equal((await app.api('POST', '/api/favorite', { name: '../x.jpg', value: true })).status, 400);
    assert.equal((await app.api('POST', '/api/favorite', { name: 'notes.txt', value: true })).status, 400);
    assert.equal((await app.api('POST', '/api/favorite', { name: 'gone.jpg', value: true })).status, 404, 'no marks for files that are not there');
    assert.equal((await app.api('POST', '/api/favorite', { name: 'gone.jpg', value: false })).status, 200, 'taking one away always works');
    assert.ok((await app.api('POST', '/api/scenes', { name: 'IMG_20260309_081200.jpg', scenes: [] })).status >= 400);
  });

  await t.test('files outside the journey folder and the app folder are not served', async () => {
    // media file names, so the extension check alone can't be what refuses them
    for (const route of ['/media?name=..%2F..%2Fhome%2Fsecret.jpg', '/media?name=%2Fetc%2Fsecret.jpg', '/media?name=..%5Csecret.jpg', '/thumb?name=..%2Fx.jpg']) {
      const r = await app.api('GET', route);
      assert.ok(r.status >= 400, `${route} -> ${r.status}`);
    }
    const r = await fetch(`${app.url}/..%2Fserver.js`);
    assert.equal(r.status, 404);
  });

  await t.test('media and the page are served with the right types', async () => {
    const media = await fetch(`${app.url}/media?name=IMG_20260309_081200.jpg`);
    assert.equal(media.status, 200);
    assert.equal(media.headers.get('content-type'), 'image/jpeg');
    const page = await fetch(`${app.url}/`);
    assert.match(await page.text(), /<title>Wanderpost<\/title>/);
  });

  await t.test('thumbnails of photos and videos', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
    for (const name of ['IMG_20260310_070500.jpg', 'VID_20260310_152000.mp4']) {
      const r = await fetch(`${app.url}/thumb?name=${name}`);
      assert.equal(r.status, 200, name);
      assert.equal(r.headers.get('content-type'), 'image/jpeg');
      const b = Buffer.from(await r.arrayBuffer());
      assert.equal(b.readUInt16BE(0), 0xffd8, 'a JPEG');
    }
  });

  await t.test('posts are saved in _posts.json and read back', async () => {
    const data = { texts: { 'IMG_20260309_081200.jpg': { caption: 'First morning 🌴' } } };
    assert.equal((await app.api('POST', '/api/posts', { folder: app.trip, data })).status, 200);
    const back = (await app.api('GET', '/api/posts')).data.data;
    assert.equal(back.texts['IMG_20260309_081200.jpg'].caption, 'First morning 🌴');
  });
});

test('video times follow the place, not the PC\'s time zone', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async t => {
  // The PC is still on German time; the video was filmed on Lombok (UTC+8) with GPS.
  const app = await startServer({ journey: true, tz: 'Europe/Berlin' });
  t.after(() => app.stop());
  const { data } = await app.api('GET', '/api/items');
  const video = data.items.find(i => i.name === 'VID_20260310_152000.mp4');
  assert.equal(video.date, '2026-03-10T15:20:00');
});
