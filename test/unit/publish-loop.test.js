'use strict';
// The posting loop of publisher.js (runPublish) with a fake WhatsApp: retries before Send,
// "uncertain" after Send, closed window, refused files, long texts in several parts, and
// failures while recording a sent post. This is what keeps posts from going out twice.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runPublish } = require('../../publisher.js');

/** A fake driver. script: label -> list of outcomes per attempt ('ok', 'before', 'after', 'refuse', 'close'). */
function fakeDriver(script = {}) {
  const sent = [], tries = {};
  let clicked = false;
  const post = async label => {
    tries[label] = (tries[label] || 0) + 1;
    const outcome = (script[label] || [])[tries[label] - 1] || 'ok';
    if (outcome === 'before') throw new Error(`failed before Send: ${label}`);
    if (outcome === 'refuse') throw new Error(`WhatsApp did not accept ${label}`);
    if (outcome === 'close') throw new Error('Target page, context or browser has been closed');
    clicked = true;
    if (outcome === 'after') throw new Error(`no confirmation for ${label}`);
    sent.push(label);
  };
  return {
    sent, tries,
    loginState: async () => 'ready',
    postOne: file => post(require('path').basename(file)),
    postTextOne: (text, bg, label) => post(label),
    discardEditor: async () => {},
    reloadWhatsApp: async () => { sent.push('(reload)'); },
    pause: async () => {},
    windowGone: err => /has been closed/.test(err.message),
    sendClicked: () => clicked,
    resetSendClicked: () => { clicked = false; },
    setNote: () => {},
  };
}

const photo = n => ({ key: `img:${n}`, file: `0${n}_p.jpg`, type: 'image', caption: '' });
const longText = (key, file) => ({ key, file, type: 'text', text: Array.from({ length: 3 }, (_, i) => `Paragraph ${i + 1} ` + 'x'.repeat(600)).join('\n\n') });

async function run(driver, items, opts = {}) {
  const posted = [], parts = [], notes = [];
  let error = null;
  const res = await runPublish(driver, items, '/dir', {
    onPosted: async item => { if (opts.failRecord) throw new Error('disk full'); posted.push(item.key); },
    onPart: async (item, n) => { if (opts.failPart) throw new Error('disk full'); parts.push([item.key, n]); },
    onNote: n => notes.push(n),
    shouldStop: opts.shouldStop || (() => false),
  }).catch(err => { error = err; return null; });
  return { res, error, posted, parts, notes };
}

test('all posts go out in order and are recorded one by one', async () => {
  const d = fakeDriver();
  const r = await run(d, [photo(1), photo(2), photo(3)]);
  assert.deepEqual(d.sent, ['01_p.jpg', '02_p.jpg', '03_p.jpg']);
  assert.deepEqual(r.posted, ['img:1', 'img:2', 'img:3']);
  assert.deepEqual(r.res, { stopped: false });
});

test('a failure before Send is tried again, the third time after a reload', async () => {
  const d = fakeDriver({ '01_p.jpg': ['before', 'before', 'ok'] });
  const r = await run(d, [photo(1)]);
  assert.equal(r.error, null);
  assert.deepEqual(d.sent, ['(reload)', '01_p.jpg']);
  assert.deepEqual(r.notes.filter(Boolean), [{ retry: 2 }, { retry: 3 }]);
  assert.deepEqual(r.posted, ['img:1']);
});

test('three failures before Send stop with a plain error', async () => {
  const d = fakeDriver({ '01_p.jpg': ['before', 'before', 'before'] });
  const r = await run(d, [photo(1), photo(2)]);
  assert.equal(d.tries['01_p.jpg'], 3);
  assert.ok(!r.error.uncertain && !r.error.closed);
  assert.equal(r.error.item.key, 'img:1');
  assert.deepEqual(d.sent.filter(s => s !== '(reload)'), []);
});

test('a failure after Send is uncertain and never repeated', async () => {
  const d = fakeDriver({ '02_p.jpg': ['after'] });
  const r = await run(d, [photo(1), photo(2), photo(3)]);
  assert.equal(r.error.uncertain, true);
  assert.equal(r.error.item.key, 'img:2');
  assert.equal(d.tries['02_p.jpg'], 1);
  assert.deepEqual(r.posted, ['img:1'], 'the uncertain post is not recorded as sent');
});

test('a closed window and a refused file stop at once', async () => {
  let r = await run(fakeDriver({ '01_p.jpg': ['close'] }), [photo(1)]);
  assert.equal(r.error.closed, true);
  const d = fakeDriver({ '01_p.jpg': ['refuse'] });
  r = await run(d, [photo(1)]);
  assert.match(r.error.message, /did not accept/);
  assert.equal(d.tries['01_p.jpg'], 1, 'a refused file is not tried again');
});

test('recording a sent post fails: uncertain, so Continue does not send it again', async () => {
  const r = await run(fakeDriver(), [photo(1), photo(2)], { failRecord: true });
  assert.equal(r.error.uncertain, true);
  assert.equal(r.error.item.key, 'img:1');
});

test('a long text: each part is recorded, a retry repeats only the failed part', async () => {
  const d = fakeDriver({ '01_t.txt (2/3)': ['before', 'ok'] });
  const r = await run(d, [longText('text:1', '01_t.txt')]);
  assert.equal(r.error, null);
  assert.deepEqual(d.sent, ['01_t.txt (1/3)', '01_t.txt (2/3)', '01_t.txt (3/3)']);
  assert.deepEqual(r.parts, [['text:1', 1], ['text:1', 2]]);
  assert.deepEqual(r.posted, ['text:1']);
});

test('a long text continues after the parts sent in an earlier run', async () => {
  const d = fakeDriver();
  const r = await run(d, [{ ...longText('text:1', '01_t.txt'), textsSent: 2 }]);
  assert.equal(r.error, null);
  assert.deepEqual(d.sent, ['01_t.txt (3/3)']);
});

test('a long text uncertain at part 2: part 1 is recorded, so it is not repeated', async () => {
  const d = fakeDriver({ '01_t.txt (2/3)': ['after'] });
  const r = await run(d, [longText('text:1', '01_t.txt')]);
  assert.equal(r.error.uncertain, true);
  assert.deepEqual(r.parts, [['text:1', 1]]);
});

test('recording a part fails: uncertain', async () => {
  const r = await run(fakeDriver(), [longText('text:1', '01_t.txt')], { failPart: true });
  assert.equal(r.error.uncertain, true);
});

test('Stop after this post', async () => {
  let n = 0;
  const d = fakeDriver();
  const r = await run(d, [photo(1), photo(2), photo(3)], { shouldStop: () => n++ >= 1 });
  assert.deepEqual(r.res, { stopped: true });
  assert.deepEqual(d.sent, ['01_p.jpg']);
});

// The server notes on disk which post is going out before it goes (onItem): a post may only
// go out once that note is written, or a crash right then would ask about the wrong post.
test('a post goes out only after the note "this one is going out" is written', async () => {
  const d = fakeDriver();
  const order = [];
  const origPost = d.postOne;
  d.postOne = async file => { order.push(`post ${require('path').basename(file)}`); return origPost(file); };
  await runPublish(d, [photo(1), photo(2)], '/tmp', {
    onPosted: async () => {},
    onItem: item => new Promise(r => setTimeout(() => { order.push(`noted ${item.key}`); r(); }, 30)),
  });
  assert.deepEqual(order, ['noted img:1', 'post 01_p.jpg', 'noted img:2', 'post 02_p.jpg']);
});
