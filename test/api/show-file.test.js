'use strict';
// Show the journey: a sent video plays from a lighter copy when the original is heavy
// (more than 30 frames per second, a shorter side over 720 px or a high bitrate); light
// videos come as they are.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer } = require('../helpers/server');

const RELEASE = '2026-03-10 release 1', PART = 'part 1 of 1';
const probe = file => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
  '-show_entries', 'stream=width,height,avg_frame_rate', '-of', 'json', file])).streams[0];

test('show file: a light copy of a heavy video', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const dir = path.join(app.trip, 'WhatsApp', 'Releases', RELEASE, PART);
  fs.mkdirSync(dir, { recursive: true });
  // Heavy: 1 s at 60 frames per second, 1080×1920 (as phones record). Light: the fixture's 640×480 at 30.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=60:duration=1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(dir, '01_heavy.mp4')]);
  fs.copyFileSync(path.join(app.trip, 'VID_20260310_152000.mp4'), path.join(dir, '02_light.mp4'));
  const get = async file => {
    const res = await fetch(`${app.url}/show-file?release=${encodeURIComponent(RELEASE)}&part=${encodeURIComponent(PART)}&file=${file}`);
    assert.equal(res.status, 200);
    const out = path.join(app.home, `got-${file}`);
    fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    return out;
  };

  const heavy = probe(await get('01_heavy.mp4'));
  assert.deepEqual([heavy.width, heavy.height, heavy.avg_frame_rate], [720, 1280, '30/1']);
  const light = await get('02_light.mp4');
  assert.equal(fs.statSync(light).size, fs.statSync(path.join(dir, '02_light.mp4')).size, 'light videos as they are');

  const bad = await fetch(`${app.url}/show-file?release=${encodeURIComponent(RELEASE)}&part=${encodeURIComponent(PART)}&file=..%2Fx.mp4`);
  assert.equal(bad.status, 400);
});

test('show log: how a video played goes into show-playback.log', async t => {
  const app = await startServer();
  t.after(() => app.stop());
  const r = await app.api('POST', '/api/show-log', { file: '37_kart.mp4', events: ['playing@0.00/0.10s', 'waiting@1.20/1.30s'] });
  assert.equal(r.status, 200);
  const log = fs.readFileSync(path.join(app.home, 'show-playback.log'), 'utf8');
  assert.match(log, /37_kart\.mp4.*waiting@1\.20/);
});
