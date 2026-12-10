'use strict';
// Sending files of the journey to a WhatsApp chat, with the fake WhatsApp: finding the
// chat by name, sending in batches (big videos as files), and refusing what is unsafe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('../helpers/server');
const { chatBatches } = require('../../publisher.js');

async function waitDone(app) {
  for (let i = 0; i < 200; i++) {
    const { job } = (await app.api('GET', '/api/chat/status')).data;
    if (job && !job.running) return job;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('sending did not finish');
}

test('batches: up to 30 files at once, videos over 64 MB as files', () => {
  const photo = i => ({ name: `p${i}.jpg`, type: 'image', bytes: 3e6 });
  const b = chatBatches([...Array.from({ length: 31 }, (_, i) => photo(i)), { name: 'big.mp4', type: 'video', bytes: 300e6 }, { name: 'small.mp4', type: 'video', bytes: 20e6 }]);
  assert.deepEqual(b.map(x => [x.files.length, x.asDocument]), [[30, false], [2, false], [1, true]]);
  assert.equal(b[2].files[0].name, 'big.mp4');
});

test('sending to a chat', async t => {
  const app = await startServer({ journey: true });
  t.after(() => app.stop());
  const names = ['IMG_20260309_081200.jpg', 'VID_20260310_152000.mp4'];

  await t.test('not signed in: nothing is looked up', async () => {
    assert.equal((await app.api('POST', '/api/chat/find', { name: 'mum' })).status, 409);
  });

  await t.test('finding a chat by part of its name', async () => {
    await app.api('POST', '/api/publish/open');
    const r = await app.api('POST', '/api/chat/find', { name: 'mu' });
    assert.deepEqual(r.data.chats, ['Mum']);
    assert.equal((await app.api('POST', '/api/chat/find', { name: '' })).status, 400);
  });

  await t.test('the chats of the WhatsApp list, for the dropdown', async () => {
    const r = await app.api('POST', '/api/chat/list', {});
    assert.deepEqual(r.data.chats, ['Mum', 'Travel buddies', 'Diving club']);
  });

  await t.test('the files go out to the chat, with the caption', async () => {
    const r = await app.api('POST', '/api/chat/send', { chat: 'Mum', names, caption: 'Greetings from Bali' });
    assert.equal(r.status, 200);
    const job = await waitDone(app);
    assert.equal(job.error, null);
    assert.equal(job.sentFiles, 2);
    assert.deepEqual(app.whatsapp.posted(), ['chat Mum: media IMG_20260309_081200.jpg, VID_20260310_152000.mp4 | Greetings from Bali']);
  });

  await t.test('a chat WhatsApp does not have: nothing goes out', async () => {
    await app.api('POST', '/api/chat/send', { chat: 'Nobody', names });
    const job = await waitDone(app);
    assert.match(job.error, /No chat called "Nobody"/);
    assert.equal(app.whatsapp.posted().length, 1);
  });

  await t.test('failed after Send: marked as uncertain, not sent again', async () => {
    app.whatsapp.plan({ fail: { chat: 'after' } });
    await app.api('POST', '/api/chat/send', { chat: 'Mum', names });
    const job = await waitDone(app);
    assert.equal(job.uncertain, true);
    assert.equal(app.whatsapp.posted().length, 1);
  });

  await t.test('only photos and videos of the journey', async () => {
    for (const bad of [['../outside.jpg'], ['_posts.json'], []]) {
      assert.equal((await app.api('POST', '/api/chat/send', { chat: 'Mum', names: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await app.api('POST', '/api/chat/send', { chat: '', names })).status, 400);
    assert.ok(fs.existsSync(path.join(app.trip, names[0])), 'the files stay in the folder');
  });
});
