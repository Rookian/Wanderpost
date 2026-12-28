'use strict';
// Show the journey: a video without a sound track gets a silent one (Chrome keeps stopping
// it otherwise), with the very same pictures; one with sound comes as it is.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer } = require('../helpers/server');

const RELEASE = '2026-03-10 release 1', PART = 'part 1 of 1';
const streams = f => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f]).toString().trim().split(/\s+/).sort();
// A checksum over every coded picture.
const pictures = f => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', '-']).toString();

test('show: a silent track for videos without sound', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const dir = path.join(app.trip, 'WhatsApp', 'Releases', RELEASE, PART);
  fs.mkdirSync(dir, { recursive: true });
  const make = (name, sound) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=60:duration=2',
    ...(sound ? ['-f', 'lavfi', '-i', 'sine=duration=2'] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    ...(sound ? ['-c:a', 'aac'] : []), path.join(dir, name)]);
  make('01_drone.mp4', false);
  make('02_phone.mp4', true);
  const get = async (file, extra) => {
    const res = await fetch(`${app.url}/release-file?release=${encodeURIComponent(RELEASE)}&part=${encodeURIComponent(PART)}&file=${file}${extra}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    const out = path.join(app.home, `got${extra}-${file}`);
    fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    return out;
  };
  const drone = path.join(dir, '01_drone.mp4'), before = fs.readFileSync(drone);
  const got = await get('01_drone.mp4', '&sound=1');
  assert.deepEqual(streams(got), ['audio', 'video']);
  assert.equal(pictures(got), pictures(drone), 'every picture as it was');
  assert.deepEqual(fs.readFileSync(drone), before, 'the sent file is untouched');
  assert.deepEqual(streams(await get('01_drone.mp4', '')), ['video'], 'only when asked for');
  assert.deepEqual(fs.readFileSync(await get('02_phone.mp4', '&sound=1')), fs.readFileSync(path.join(dir, '02_phone.mp4')));
});
