'use strict';
// Copying chosen favorites into a folder (dest).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { startServer } = require('../helpers/server');

test('copying favorites into a folder', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const names = ['IMG_20260309_081200.jpg', 'VID_20260310_152000.mp4'];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-favs-'));

  await t.test('copies and keeps the originals', async () => {
    const before = (await app.api('GET', '/api/items')).data.items.length;
    const r = await app.api('POST', '/api/favorites/copy', { names, dest: dir });
    assert.equal(r.status, 200);
    assert.deepEqual([r.data.copied, r.data.skipped], [2, 0]);
    for (const n of names) {
      assert.ok(fs.existsSync(path.join(app.trip, n)), 'the original stays');
      assert.equal(fs.statSync(path.join(dir, n)).size, fs.statSync(path.join(app.trip, n)).size);
    }
    assert.equal((await app.api('GET', '/api/items')).data.items.length, before);
  });

  await t.test('a second time: what is there already is skipped', async () => {
    const r = await app.api('POST', '/api/favorites/copy', { names, dest: dir });
    assert.deepEqual([r.data.copied, r.data.skipped], [0, 2]);
  });

  await t.test('only files of the journey', async () => {
    for (const bad of [['../outside.jpg'], ['nope.jpg'], []]) {
      assert.ok([400, 404].includes((await app.api('POST', '/api/favorites/copy', { names: bad, dest: dir })).status), JSON.stringify(bad));
    }
    assert.equal((await app.api('POST', '/api/favorites/copy', { names, dest: app.trip })).status, 400, 'not into the journey folder itself');
    assert.equal((await app.api('POST', '/api/favorites/copy', { names })).status, 400, 'no folder chosen');
  });
});
