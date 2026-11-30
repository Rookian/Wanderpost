'use strict';
// tools/shrink-part.js renders too large videos of a part again, from the original scene.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer, ROOT } = require('../helpers/server');

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('shrink-part renders a too large video again and backs up the old one', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const part = { release: '2026-03-10 release 1', part: 'part 1 of 1' };
  await app.api('POST', '/api/posts/prepare', part);
  const r = await app.api('POST', '/api/posts/video', { ...part, file: '01_VID.mp4', source: 'VID_20260310_152000.mp4', start: 0, end: 4 });
  for (let i = 0; i < 100; i++) { if ((await app.api('GET', `/api/posts/video-job?id=${r.data.job}`)).data.done) break; await new Promise(res => setTimeout(res, 300)); }
  await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items: [
    { key: 'VID_20260310_152000.mp4#1', n: 1, file: '01_VID.mp4', type: 'video', source: 'VID_20260310_152000.mp4', start: 0, end: 4 },
  ] } });
  const dir = path.join(app.trip, 'WhatsApp', 'Releases', part.release, part.part);
  // pretend it came out too big (as old releases with a higher limit did)
  const mfile = path.join(dir, 'release.json');
  const before = JSON.parse(fs.readFileSync(mfile, 'utf8'));
  before.items[0].size = 20e6;
  fs.writeFileSync(mfile, JSON.stringify(before));
  const backup = path.join(path.dirname(app.trip), 'backup');
  const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'shrink-part.js'), dir, backup], { encoding: 'utf8' });
  assert.match(out, /01_VID\.mp4: 20\.0 MB -> 0\.\d MB/);
  assert.ok(fs.existsSync(path.join(backup, '01_VID.mp4')));
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8'));
  assert.equal(m.items[0].size, fs.statSync(path.join(dir, '01_VID.mp4')).size);
  assert.deepEqual(fs.readdirSync(dir).filter(n => n.includes('.rendering-')), [], 'no temporary files left');
});
