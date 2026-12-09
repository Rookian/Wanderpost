'use strict';
// Deleting a file of the journey: it goes to the Recycle Bin (here a folder standing in
// for it, app.trash) with its scenes; files of a release and names outside the folder are
// refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

test('deleting files', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const names = async () => (await app.api('GET', '/api/items')).data.items.map(i => i.name);

  await t.test('a photo goes to the trash, with its marks', async () => {
    const name = 'IMG_20260309_081200.jpg';
    await app.api('POST', '/api/love', { name, value: true });
    const r = await app.api('POST', '/api/delete-file', { name });
    assert.equal(r.status, 200);
    assert.ok(!fs.existsSync(path.join(app.trip, name)));
    assert.ok(fs.readdirSync(app.trash).some(f => f.endsWith(name)), 'in the Recycle Bin, not gone for good');
    assert.ok(!(await names()).includes(name));
    assert.equal((await app.api('POST', '/api/delete-file', { name })).status, 404, 'twice: not there any more');
  });

  await t.test('a video goes with its scenes', async () => {
    const name = 'VID_20260310_152000.mp4';
    await app.api('POST', '/api/scenes', { name, scenes: [{ start: 1, end: 2 }] });
    assert.ok(fs.existsSync(path.join(app.trip, name + '.cuts.json')));
    assert.equal((await app.api('POST', '/api/delete-file', { name })).status, 200);
    assert.ok(!fs.existsSync(path.join(app.trip, name)));
    assert.ok(!fs.existsSync(path.join(app.trip, name + '.cuts.json')));
    assert.ok(fs.readdirSync(app.trash).some(f => f.endsWith(name + '.cuts.json')), 'the scenes went along');
  });

  await t.test('a file of a release stays', async () => {
    const name = 'IMG_20260309_094000.jpg';
    const part = { release: '2026-03-11 release 1', part: 'part 1 of 1' };
    assert.equal((await app.api('POST', '/api/posts/prepare', part)).status, 200);
    await app.api('POST', '/api/posts/copy', { ...part, file: `01_${name}`, source: name });
    const items = [{ key: name, n: 1, file: `01_${name}`, type: 'image', source: name }];
    assert.equal((await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items } })).status, 200);
    const r = await app.api('POST', '/api/delete-file', { name });
    assert.equal(r.status, 409);
    assert.match(r.data.error, /Release 1/);
    assert.ok(fs.existsSync(path.join(app.trip, name)));
  });

  await t.test('only files of the folder', async () => {
    for (const name of ['../outside.jpg', 'notes.txt', '', '_posts.json']) {
      assert.equal((await app.api('POST', '/api/delete-file', { name })).status, 400, name);
    }
  });
});
