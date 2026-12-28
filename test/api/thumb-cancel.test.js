'use strict';
// Thumbnails the page no longer wants (it cancelled the request) are not made; one that
// somebody else still waits for is.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('../helpers/server');

const VIDEO = 'VID_20260310_152000.mp4';

test('cancelled thumbnails are not made', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const file = path.join(app.trip, VIDEO);
  const st = fs.statSync(file);
  const made = at => fs.existsSync(path.join(os.tmpdir(), 'wanderpost-previews',
    `thumb-${crypto.createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}|${at}`).digest('hex').slice(0, 16)}.jpg`));
  const get = (at, signal) => fetch(`${app.url}/thumb?name=${VIDEO}&t=${at}`, { signal });

  // Forty at once (four are made at a time), all cancelled right away; the last one is
  // asked for a second time and not cancelled.
  const times = Array.from({ length: 40 }, (_, k) => 100 + k);
  const stop = new AbortController();
  const all = times.map(at => get(at, stop.signal).catch(() => null));
  await new Promise(r => setTimeout(r, 60));
  const kept = get(139);
  await new Promise(r => setTimeout(r, 20));
  stop.abort();
  await Promise.all(all);
  assert.equal((await kept).status, 200, 'still wanted by somebody');
  assert.ok(made(139), 'its file is where this test looks');
  const n = times.filter(made).length;
  assert.ok(n < 30, `${n} of 40 made although cancelled`);
  // A cancelled one can be asked for again.
  assert.equal((await get(138)).status, 200);
});
