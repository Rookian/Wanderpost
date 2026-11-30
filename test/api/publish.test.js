'use strict';
// Publishing through the server (publish/start, status, stop) with the fake WhatsApp of
// test/helpers/fake-publisher.js: the real posting loop, the job state the page shows,
// and that nothing goes out twice.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');

const PART = { release: '2026-03-10 release 1', part: 'part 1 of 1' };
const PHOTOS = ['IMG_20260309_081200.jpg', 'IMG_20260309_094000.jpg', 'IMG_20260309_183500.jpg'];
const LONG = Array.from({ length: 3 }, (_, i) => `Absatz ${i + 1}: ` + 'Wir sind früh los. '.repeat(28)).join('\n\n');

/** A release with three photos and one long text post, made through the API. */
async function makeRelease(app) {
  await app.api('POST', '/api/posts/prepare', PART);
  const items = [];
  for (const [i, name] of PHOTOS.entries()) {
    const file = `0${i + 1}_${name}`;
    await app.api('POST', '/api/posts/copy', { ...PART, file, source: name });
    items.push({ key: `img:${name}`, n: i + 1, file, type: 'image', caption: `Foto ${i + 1}` });
  }
  await app.api('POST', '/api/posts/copy', { ...PART, file: '04_text.jpg', source: PHOTOS[0] });
  items.push({ key: 'text:1', n: 4, file: '04_text.jpg', type: 'text', text: LONG, bg: '#1f6f78' });
  await app.api('POST', '/api/releases/manifest', { ...PART, manifest: { items } });
}

async function waitDone(app) {
  for (let i = 0; i < 200; i++) {
    const { job } = (await app.api('GET', '/api/publish/status')).data;
    if (job && !job.running) return job;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('publishing did not finish');
}
const sentKeys = async app => (await app.api('GET', '/api/releases')).data.releases[0].parts[0].items.filter(i => i.sentAt).map(i => i.key);

test('publishing a release', async t => {
  await t.test('everything goes out in order, a long text in numbered parts, all ticked', async () => {
    const app = await startServer({ journey: true });
    try {
      await makeRelease(app);
      assert.equal((await app.api('POST', '/api/publish/start', PART)).status, 409, 'not signed in yet');
      await app.api('POST', '/api/publish/open');
      const r = await app.api('POST', '/api/publish/start', PART);
      assert.equal(r.status, 200);
      assert.equal(r.data.job.total, 4);
      const job = await waitDone(app);
      assert.equal(job.error, null);
      assert.equal(job.done, 4);
      assert.deepEqual(app.whatsapp.posted(), [
        '01_IMG_20260309_081200.jpg', '02_IMG_20260309_094000.jpg', '03_IMG_20260309_183500.jpg',
        '04_text.jpg (1/3)', '04_text.jpg (2/3)', '04_text.jpg (3/3)',
      ]);
      assert.equal((await sentKeys(app)).length, 4);
      assert.equal((await app.api('POST', '/api/publish/start', PART)).status, 400, 'nothing left to send');
    } finally { await app.stop(); }
  });

  await t.test('two starts at the same moment: only one runs', async () => {
    const app = await startServer({ journey: true, whatsapp: { delayMs: 200 } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      const [a, b] = await Promise.all([app.api('POST', '/api/publish/start', PART), app.api('POST', '/api/publish/start', PART)]);
      assert.deepEqual([a.status, b.status].sort(), [200, 409]);
      await waitDone(app);
      const posted = app.whatsapp.posted();
      assert.equal(new Set(posted).size, posted.length, 'no post twice');
    } finally { await app.stop(); }
  });

  await t.test('a failure after Send stops as uncertain; Continue doesn\'t repeat it', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '02_IMG_20260309_094000.jpg': 'after' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      const job = await waitDone(app);
      assert.equal(job.why, 'uncertain');
      assert.equal(job.failedKey, 'img:IMG_20260309_094000.jpg');
      assert.deepEqual(await sentKeys(app), ['img:IMG_20260309_081200.jpg']);
      // the user looked: "It is there" (as the page sends it) -> ticked, then continue
      await app.api('POST', '/api/publish/arrived', { ...PART, key: job.failedKey });
      await app.api('POST', '/api/publish/start', PART);
      assert.equal((await waitDone(app)).error, null);
      const posted = app.whatsapp.posted();
      assert.equal(posted.filter(p => p.startsWith('01_')).length, 1);
      assert.equal(posted.filter(p => p.startsWith('02_')).length, 0, 'the uncertain post was not sent again by itself');
      assert.equal((await sentKeys(app)).length, 4);
    } finally { await app.stop(); }
  });

  await t.test('a failure before Send is tried again by itself', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '01_IMG_20260309_081200.jpg': 'before' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      assert.equal((await waitDone(app)).error, null);
      assert.equal(app.whatsapp.posted()[0], '01_IMG_20260309_081200.jpg');
    } finally { await app.stop(); }
  });

  await t.test('a long text stopped after part 1: Continue starts with part 2', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '04_text.jpg (2/3)': 'close' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      const job = await waitDone(app);
      assert.equal(job.why, 'closed');
      const m = JSON.parse(fs.readFileSync(path.join(app.trip, 'WhatsApp', 'Releases', PART.release, PART.part, 'release.json'), 'utf8'));
      assert.equal(m.items.find(i => i.key === 'text:1').textsSent, 1);
      await app.api('POST', '/api/publish/start', PART);
      assert.equal((await waitDone(app)).error, null);
      assert.deepEqual(app.whatsapp.posted().filter(p => p.startsWith('04_')), ['04_text.jpg (1/3)', '04_text.jpg (2/3)', '04_text.jpg (3/3)']);
    } finally { await app.stop(); }
  });

  await t.test('a long text uncertain at part 2, "It is there": Continue sends only part 3', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '04_text.jpg (2/3)': 'after' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      const job = await waitDone(app);
      assert.equal(job.why, 'uncertain');
      assert.deepEqual([job.failedPart, job.failedParts], [2, 3]);
      const r = await app.api('POST', '/api/publish/arrived', { ...PART, key: 'text:1' });
      assert.equal(r.data.textsSent, 2);
      assert.ok(!(await sentKeys(app)).includes('text:1'), 'not ticked: part 3 is still to go');
      await app.api('POST', '/api/publish/start', PART);
      assert.equal((await waitDone(app)).error, null);
      assert.deepEqual(app.whatsapp.posted().filter(p => p.startsWith('04_')), ['04_text.jpg (1/3)', '04_text.jpg (3/3)']);
      assert.ok((await sentKeys(app)).includes('text:1'));
    } finally { await app.stop(); }
  });

  await t.test('"It is there" for a photo ticks it', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '01_IMG_20260309_081200.jpg': 'after' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      await waitDone(app);
      await app.api('POST', '/api/publish/arrived', { ...PART, key: 'img:IMG_20260309_081200.jpg' });
      assert.deepEqual(await sentKeys(app), ['img:IMG_20260309_081200.jpg']);
    } finally { await app.stop(); }
  });

  await t.test('a text with parts out already can\'t be changed any more', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '04_text.jpg (2/3)': 'close' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      await waitDone(app);
      const r = await app.api('POST', '/api/releases/item', { ...PART, key: 'text:1', item: { file: '04_text.jpg', type: 'text', text: 'Neu' } });
      assert.equal(r.status, 409);
      assert.match(r.data.error, /The first part of this text went out already/);
    } finally { await app.stop(); }
  });

  await t.test('the app dies while a post goes out: after the restart it asks whether it arrived', async () => {
    const app = await startServer({ journey: true, whatsapp: { fail: { '02_IMG_20260309_094000.jpg': 'crash' } } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      await app.exited();
      await app.restart();
      const { job } = (await app.api('GET', '/api/publish/status')).data;
      assert.equal(job.why, 'uncertain');
      assert.equal(job.failedKey, 'img:IMG_20260309_094000.jpg');
      assert.deepEqual(await sentKeys(app), ['img:IMG_20260309_081200.jpg']);
    } finally { await app.stop(); }
  });

  await t.test('Stop after this post, and a dry run that ticks nothing', async () => {
    const app = await startServer({ journey: true, whatsapp: { delayMs: 300 } });
    try {
      await makeRelease(app);
      await app.api('POST', '/api/publish/open');
      await app.api('POST', '/api/publish/start', PART);
      await app.api('POST', '/api/publish/stop');
      const job = await waitDone(app);
      assert.equal(job.stopped, true);
      assert.equal((await sentKeys(app)).length, 1);
      const dry = await app.api('POST', '/api/publish/start', { ...PART, dryRun: true, limit: 'x' });
      assert.equal(dry.data.job.total, 3, 'a limit that is not a number is ignored');
      await waitDone(app);
      assert.equal((await sentKeys(app)).length, 1, 'a dry run ticks nothing');
    } finally { await app.stop(); }
  });
});
