'use strict';
// A video clip rendered earlier is copied instead of rendered again only when it was made
// exactly the same way (TD-22).
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const { startServer } = require('../helpers/server');

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

async function render(app, part, file, scene, reuse = true) {
  const r = await app.api('POST', '/api/posts/video', { ...part, file, source: 'VID_20260310_152000.mp4', ...scene, reuseBase: reuse ? 'VID' : undefined });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  for (let i = 0; i < 200; i++) {
    const { data } = await app.api('GET', `/api/posts/video-job?id=${r.data.job}`);
    if (data.done) { assert.equal(data.error, null); return data; }
    await new Promise(res => setTimeout(res, 200));
  }
  throw new Error('video job did not finish');
}

test('video clips are reused only when made the same way', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const a = { release: '2026-03-10 release 1', part: 'part 1 of 1' };
  const b = { release: '2026-03-11 release 2', part: 'part 1 of 1' };
  for (const p of [a, b]) await app.api('POST', '/api/posts/prepare', p);

  assert.equal((await render(app, a, '01_VID.mp4', { start: 1, end: 4 })).reused, null, 'first time: rendered');
  assert.ok((await render(app, b, '01_VID.mp4', { start: 1, end: 4 })).reused, 'same scene: reused');
  assert.equal((await render(app, b, '02_VID.mp4', { start: 1.5, end: 4.5 })).reused, null, 'scene moved by half a second: rendered');
  assert.equal((await render(app, b, '03_VID.mp4', { start: 1, end: 4, speed: 0.5 })).reused, null, 'slower: rendered');
  await app.api('POST', '/api/rotate', { name: 'VID_20260310_152000.mp4', value: 90 });
  assert.equal((await render(app, b, '04_VID.mp4', { start: 1, end: 4 })).reused, null, 'turned since: rendered');
  assert.ok((await render(app, b, '05_VID.mp4', { start: 1, end: 4 })).reused, 'turned the same way: reused');
  await app.api('POST', '/api/crop', { name: 'VID_20260310_152000.mp4', crop: { x: 0.1, y: 0.1, w: 0.6, h: 0.6 } });
  assert.equal((await render(app, b, '06_VID.mp4', { start: 1, end: 4 })).reused, null, 'cropped since: rendered');
  await app.api('POST', '/api/grade', { name: 'VID_20260310_152000.mp4', grade: { warmth: 30 } });
  assert.equal((await render(app, b, '07_VID.mp4', { start: 1, end: 4 })).reused, null, 'colours changed: rendered');
  assert.ok((await render(app, b, '08_VID.mp4', { start: 1, end: 4 })).reused, 'same crop and colours: reused');
  const renders = JSON.parse(require('fs').readFileSync(require('path').join(app.trip, 'WhatsApp', 'Releases', '_renders.json'), 'utf8'));
  assert.ok(Object.keys(renders).every(k => !k.includes('.rendering-')), 'only finished files are listed');
});
