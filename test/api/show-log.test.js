'use strict';
// Show the journey: how each video played is written to show-playback.log.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

test('show log: how a video played goes into show-playback.log', async t => {
  const app = await startServer();
  t.after(() => app.stop());
  const r = await app.api('POST', '/api/show-log', { file: '37_kart.mp4', events: ['playing@0.00/0.10s', 'waiting@1.20/1.30s'] });
  assert.equal(r.status, 200);
  const log = fs.readFileSync(path.join(app.home, 'show-playback.log'), 'utf8');
  assert.match(log, /37_kart\.mp4.*waiting@1\.20/);
});
