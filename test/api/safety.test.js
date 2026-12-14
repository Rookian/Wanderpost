'use strict';
// Who may talk to the server, and what must never be lost: TD-01, TD-15, TD-16, TD-08,
// TD-17, TD-19, TD-20 in docs/TECH-DEBT.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { startServer } = require('../helpers/server');
const { pickFolderScript } = require('../../server.js');

/** A raw request, so Host, Origin and other headers can be anything. */
function raw(app, { method = 'GET', route = '/api/state', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: app.port, method, path: route, headers }, res => {
      let data = ''; res.setEncoding('utf8');
      res.on('data', c => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('only the app\'s own page may use the server', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const ok = { 'X-Wanderpost': '1' };

  await t.test('another host name (DNS rebinding) is refused, for pages and media too', async () => {
    for (const route of ['/api/state', '/', `/media?name=IMG_20260309_081200.jpg`]) {
      assert.equal((await raw(app, { route, headers: { ...ok, Host: `evil.example:${app.port}` } })).status, 403, route);
    }
    assert.equal((await raw(app, { headers: { ...ok, Host: `localhost:${app.port}` } })).status, 200);
  });

  await t.test('requests the browser marks as cross-site are refused (opening the app from a link is fine)', async () => {
    assert.equal((await raw(app, { route: '/media?name=IMG_20260309_081200.jpg', headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    const nav = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' };
    assert.equal((await raw(app, { route: '/', headers: nav })).status, 200, 'a link to the app');
    assert.equal((await raw(app, { route: '/media?name=IMG_20260309_081200.jpg', headers: nav })).status, 403);
    assert.equal((await raw(app, { headers: { ...nav, 'X-Wanderpost': '1' } })).status, 403, 'not the API');
    assert.equal((await raw(app, { headers: { ...ok, 'Sec-Fetch-Site': 'same-origin' } })).status, 200);
  });

  await t.test('a foreign Origin is refused, the own one is enough for beacons', async () => {
    const body = JSON.stringify({ folder: app.trip, collapsed: [] });
    const json = { 'Content-Type': 'application/json' };
    assert.equal((await raw(app, { method: 'POST', route: '/api/view', body, headers: { ...json, Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await raw(app, { method: 'POST', route: '/api/view', body, headers: { ...json, Origin: `http://127.0.0.1:${app.port}` } })).status, 200);
  });

  await t.test('API calls without the app header are refused (simple cross-site requests)', async () => {
    assert.equal((await raw(app)).status, 403);
    const r = await raw(app, { method: 'POST', route: '/api/posts', body: '{}', headers: { 'Content-Type': 'text/plain' } });
    assert.equal(r.status, 403);
  });

  await t.test('POST bodies must be JSON', async () => {
    const r = await raw(app, { method: 'POST', route: '/api/view', body: '{}', headers: { ...ok, 'Content-Type': 'text/plain' } });
    assert.equal(r.status, 415);
  });
});

test('the folder dialog script never contains a path (no injection through quotes)', () => {
  const script = pickFolderScript();
  assert.match(script, /\$env:WP_PICK_START/);
  assert.doesNotMatch(script, /SelectedPath = '/);
});

test('release manifests can\'t point outside their part folder', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const part = { release: '2026-03-10 release 1', part: 'part 1 of 1' };
  await app.api('POST', '/api/posts/prepare', part);
  for (const file of ['../../../../etc/passwd', '..\\..\\secret.jpg', 'C:\\Windows\\win.ini', '01_ok/../../x.jpg', 'x.jpg', '01_x.jpg.', '01_x.jpg ', '01_x\u0001.jpg', '01_x:stream.jpg']) {
    const r = await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items: [{ key: 'k', n: 1, file, type: 'image' }] } });
    assert.equal(r.status, 400, file);
  }
  await app.api('POST', '/api/posts/copy', { ...part, file: '01_IMG_20260309_081200.jpg', source: 'IMG_20260309_081200.jpg' });
  const good = await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items: [{ key: 'k', n: 1, file: '01_IMG_20260309_081200.jpg', type: 'image' }] } });
  assert.equal(good.status, 200);
  const r = await app.api('POST', '/api/releases/item', { ...part, key: 'k', item: { file: '../x.jpg' } });
  assert.equal(r.status, 400);
});

test('captions are never lost by a bad request', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const file = path.join(app.trip, '_posts.json');
  const data = { version: 2, texts: { a: { caption: 'Grüße aus Bali 🌴' } } };
  await app.api('POST', '/api/posts', { folder: app.trip, data });

  await t.test('without folder, or with data that is not an object: refused, file kept', async () => {
    assert.equal((await app.api('POST', '/api/posts', {})).status, 400);
    assert.equal((await app.api('POST', '/api/posts', { folder: app.trip, data: 'x' })).status, 400);
    assert.equal((await app.api('POST', '/api/posts', { folder: app.trip, data: [1] })).status, 400);
    assert.equal((await app.api('POST', '/api/posts', { folder: app.trip })).status, 400);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), data);
  });

  await t.test('a save for another folder is ignored', async () => {
    const r = await app.api('POST', '/api/posts', { folder: path.join(app.trip, '..'), data: { other: true } });
    assert.equal(r.data.ignored, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), data);
  });

  await t.test('long German texts and emoji arrive intact (multi-byte characters across chunks)', async () => {
    const caption = 'Grüße, Ölbäume, Straße 🐢🌴 '.repeat(20000);
    await app.api('POST', '/api/posts', { folder: app.trip, data: { texts: { a: { caption } } } });
    const back = (await app.api('GET', '/api/posts')).data.data.texts.a.caption;
    assert.equal(back.length, caption.length);
    assert.equal(back, caption);
  });

  await t.test('a backup of the previous version is kept', async () => {
    assert.ok(fs.existsSync(file + '.bak1'));
    assert.deepEqual(JSON.parse(fs.readFileSync(file + '.bak1', 'utf8')), data);
  });

  await t.test('a body that is not a JSON object is refused', async () => {
    for (const body of ['null', '[1]', '{nope']) {
      const r = await raw(app, { method: 'POST', route: '/api/view', body, headers: { 'X-Wanderpost': '1', 'Content-Type': 'application/json' } });
      assert.equal(r.status, 400, body);
    }
  });
});

test('a damaged file is never replaced by an almost empty one', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const posts = path.join(app.trip, '_posts.json'), favs = path.join(app.trip, '_favorites.json');
  fs.writeFileSync(posts, '{"texts": {"a": {"caption": "Gr');           // cut off
  fs.writeFileSync(favs, '{"favorites": ["IMG_20260309_081200.jpg"');   // cut off
  const read = await app.api('GET', '/api/posts');
  assert.equal(read.status, 500, 'the page is told, instead of getting "no posts"');
  assert.match(read.data.error, /damaged/);
  assert.equal((await app.api('POST', '/api/posts', { folder: app.trip, data: { texts: {} } })).status, 500);
  assert.equal(fs.readFileSync(posts, 'utf8'), '{"texts": {"a": {"caption": "Gr');
  assert.equal((await app.api('POST', '/api/favorite', { name: 'IMG_20260309_094000.jpg', value: true })).status, 500);
  assert.equal(fs.readFileSync(favs, 'utf8'), '{"favorites": ["IMG_20260309_081200.jpg"');
});

test('saving much less than before always keeps a backup first', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const file = path.join(app.trip, '_posts.json');
  const big = { texts: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`t${i}`, { caption: 'Ein langer Text '.repeat(10) }])) };
  await app.api('POST', '/api/posts', { folder: app.trip, data: big });
  await app.api('POST', '/api/posts', { folder: app.trip, data: { texts: { a: { caption: 'x' } } } });  // first backup
  await app.api('POST', '/api/posts', { folder: app.trip, data: { texts: {} } });                       // within 10 min, but shrinking
  const backups = [1, 2, 3].map(i => `${file}.bak${i}`).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8'));
  assert.ok(backups.some(b => b.includes('Ein langer Text')), 'the big version is kept');
});

test('settings.json saved with a BOM (Notepad) is read', async t => {
  const app = await startServer({ settings: '\ufeff{"mapPageUrl": "https://example.org/map/"}' });
  t.after(() => app.stop());
  const state = (await app.api('GET', '/api/state')).data;
  assert.equal(state.settingsProblem, null);
  assert.equal(state.mapPageUrl, 'https://example.org/map/');
});

test('parallel changes are all kept', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const names = fs.readdirSync(app.trip).filter(n => n.endsWith('.jpg'));
  const res = await Promise.all(names.map(name => app.api('POST', '/api/favorite', { name, value: true })));
  assert.deepEqual(res.map(r => r.status), names.map(() => 200));
  const favs = JSON.parse(fs.readFileSync(path.join(app.trip, '_favorites.json'), 'utf8')).favorites;
  assert.deepEqual(favs, [...names].sort());
  assert.deepEqual(fs.readdirSync(app.trip).filter(n => n.endsWith('.tmp')), [], 'no temporary files left');
});

test('an unreadable settings.json is kept, not replaced by an empty one', async t => {
  const broken = '{"journeys": [{"id": "abc", "name": "Bali", "folder": "/x"}], "googleKey": "k';  // cut off
  const app = await startServer({ settings: broken });
  t.after(() => app.stop());
  const state = (await app.api('GET', '/api/state')).data;
  assert.match(state.settingsProblem, /can't be read/);
  await app.api('POST', '/api/journeys/new', { name: 'New', folder: app.trip });
  assert.equal(fs.readFileSync(path.join(app.home, 'settings.json'), 'utf8'), broken, 'untouched');
  assert.ok(fs.readdirSync(app.home).some(n => n.startsWith('settings.json.unreadable-')), 'a copy is kept');
});

test('a WANDERPOST_HOME that does not exist yet is created', async t => {
  const app = await startServer({ journey: true, createHome: false });
  t.after(() => app.stop());
  assert.ok(fs.existsSync(path.join(app.home, 'settings.json')), 'the journey was saved');
});

test('a page file only read (not changed) does not reload the page', async t => {
  const app = await startServer();
  t.after(() => app.stop());
  const version = async () => (await app.api('GET', '/api/folder-version')).data.app;
  const before = await version();
  // What a virus scanner or indexer does: Windows reports the file as changed though its
  // content and time stay (here: its attributes are set to what they are).
  const file = path.join(__dirname, '..', '..', 'public', 'icons.js');
  fs.chmodSync(file, fs.statSync(file).mode);
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(await version(), before);
});
