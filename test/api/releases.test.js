'use strict';
// Making a release the way the page does: prepare the part folder, write photos,
// copy originals, render a video scene, write captions and release.json, then mark
// posts as sent. Video rendering needs ffmpeg.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer } = require('../helpers/server');

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const RELEASE = '2026-03-11 release 1';
const PART = 'part 1 of 1';
const tinyJpeg = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'trip', 'IMG_20260309_081200.jpg')).toString('base64');

async function waitForJob(app, id) {
  for (let i = 0; i < 120; i++) {
    const { data } = await app.api('GET', `/api/posts/video-job?id=${id}`);
    if (data.done) return data;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('video job did not finish');
}

test('releases', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const dir = path.join(app.trip, 'WhatsApp', 'Releases', RELEASE, PART);
  const part = { release: RELEASE, part: PART };

  await t.test('no releases yet; limits are the WhatsApp Web limits', async () => {
    const { data } = await app.api('GET', '/api/releases');
    assert.deepEqual(data.releases, []);
    assert.equal(data.limits.maxVideoMB, 9.9);
    assert.equal(data.limits.maxVideoSeconds, 90);
  });

  await t.test('invalid release, part and file names are refused', async () => {
    assert.equal((await app.api('POST', '/api/posts/prepare', { release: '../evil', part: PART })).status, 400);
    assert.equal((await app.api('POST', '/api/posts/prepare', { release: RELEASE, part: 'part x' })).status, 400);
    assert.equal((await app.api('POST', '/api/posts/image', { ...part, file: '../01_x.jpg', data: tinyJpeg })).status, 400);
    assert.equal((await app.api('POST', '/api/posts/image', { ...part, file: '01_x.png', data: tinyJpeg })).status, 400);
  });

  await t.test('the part folder is created', async () => {
    const r = await app.api('POST', '/api/posts/prepare', part);
    assert.equal(r.status, 200);
    assert.ok(fs.statSync(dir).isDirectory());
  });

  await t.test('photo posts: a rendered 9:16 picture and an unchanged original', async () => {
    assert.equal((await app.api('POST', '/api/posts/image', { ...part, file: '01_intro.jpg', data: tinyJpeg })).status, 200);
    assert.equal((await app.api('POST', '/api/posts/copy', { ...part, file: '02_IMG_20260309_094000.jpg', source: 'IMG_20260309_094000.jpg' })).status, 200);
    const orig = fs.readFileSync(path.join(app.trip, 'IMG_20260309_094000.jpg'));
    assert.ok(orig.equals(fs.readFileSync(path.join(dir, '02_IMG_20260309_094000.jpg'))), 'copied byte for byte');
  });

  await t.test('a video scene becomes an H.264 clip within the limits', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
    const r = await app.api('POST', '/api/posts/video', { ...part, file: '03_VID_20260310_152000.mp4', source: 'VID_20260310_152000.mp4', start: 1, end: 4 });
    assert.equal(r.status, 200);
    const job = await waitForJob(app, r.data.job);
    assert.equal(job.error, null);
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,codec_type,width,height:format=duration,size', '-of', 'json', path.join(dir, '03_VID_20260310_152000.mp4')]));
    const video = probe.streams.find(s => s.codec_type === 'video');
    assert.equal(video.codec_name, 'h264');
    assert.ok(Math.min(video.width, video.height) <= 720);
    assert.ok(Math.abs(Number(probe.format.duration) - 3) < 0.3);
    assert.ok(Number(probe.format.size) <= 9.9e6);
  });

  await t.test('pieces: a short calm scene stays one post', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
    const { data } = await app.api('POST', '/api/posts/video-pieces', { scenes: [{ id: 'a', source: 'VID_20260310_152000.mp4', start: 0, end: 6 }] });
    assert.equal(data.pieces.a, 1);
  });

  await t.test('captions.txt and release.json describe the part', async () => {
    await app.api('POST', '/api/posts/captions', { ...part, text: '02  (02_IMG_20260309_094000.jpg)\nOff to the islands\n' });
    assert.match(fs.readFileSync(path.join(dir, 'captions.txt'), 'utf8'), /Off to the islands\r\n/);
    const items = [
      { key: 'intro:2026-03-09', n: 1, file: '01_intro.jpg', type: 'image' },
      { key: 'IMG_20260309_094000.jpg', n: 2, file: '02_IMG_20260309_094000.jpg', type: 'image', caption: 'Off to the islands' },
    ];
    if (hasFfmpeg) items.push({ key: 'VID_20260310_152000.mp4#1', n: 3, file: '03_VID_20260310_152000.mp4', type: 'video' });
    const r = await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items } });
    assert.equal(r.status, 200);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8'));
    assert.equal(m.release, RELEASE);
    assert.equal(m.items.length, items.length);
    assert.equal(m.items[1].width, 640, 'measured from the file');
    if (hasFfmpeg) assert.ok(m.items[2].duration > 2.5);
    const overview = JSON.parse(fs.readFileSync(path.join(dir, '..', 'release.json'), 'utf8'));
    assert.equal(overview.partsPresent[0].posts, items.length);
  });

  await t.test('the release is listed; its files can be viewed', async () => {
    const { data } = await app.api('GET', '/api/releases');
    assert.equal(data.releases.length, 1);
    assert.equal(data.releases[0].parts[0].items.every(i => i.sentAt === null), true);
    const f = await fetch(`${app.url}/release-file?release=${encodeURIComponent(RELEASE)}&part=${encodeURIComponent(PART)}&file=01_intro.jpg`);
    assert.equal(f.status, 200);
    const bad = await fetch(`${app.url}/release-file?release=${encodeURIComponent(RELEASE)}&part=${encodeURIComponent(PART)}&file=..%2Frelease.json`);
    assert.equal(bad.status, 400);
  });

  await t.test('posts are marked as sent, and sent posts can no longer be changed', async () => {
    await app.api('POST', '/api/releases/sent', { ...part, keys: ['intro:2026-03-09'], sent: true });
    const items = (await app.api('GET', '/api/releases')).data.releases[0].parts[0].items;
    assert.match(items[0].sentAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(items[1].sentAt, null);
    const r = await app.api('POST', '/api/releases/item', { ...part, key: 'intro:2026-03-09', item: { caption: 'changed' } });
    assert.equal(r.status, 409);
    const ok = await app.api('POST', '/api/releases/item', { ...part, key: 'IMG_20260309_094000.jpg', item: { type: 'image', caption: 'To the small islands' } });
    assert.equal(ok.status, 200);
    assert.match(fs.readFileSync(path.join(dir, 'captions.txt'), 'utf8'), /To the small islands/);
    await app.api('POST', '/api/releases/sent', { ...part, keys: ['intro:2026-03-09'], sent: false });
    assert.equal((await app.api('GET', '/api/releases')).data.releases[0].parts[0].items[0].sentAt, null);
  });
});
