'use strict';
/* global SHOW_SECONDS, show, showAt, renderGroupHeader */
// Show the journey: every sent post full screen, one after the other, like WhatsApp Status.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const RELEASE = '2026-03-10 release 1';
const PART = 'part 1 of 1';
const FILES = ['IMG_20260309_081200.jpg', 'IMG_20260309_094000.jpg', 'IMG_20260310_120000.jpg'];

// A release of three photo posts; the first two were sent, the third not (yet).
async function makeRelease(app) {
  const part = { release: RELEASE, part: PART };
  await app.api('POST', '/api/posts/prepare', part);
  const items = [];
  for (const [k, name] of FILES.entries()) {
    const file = `0${k + 1}_${name}`;
    await app.api('POST', '/api/posts/copy', { ...part, file, source: name });
    items.push({ key: name, n: k + 1, file, type: 'image', source: name, caption: k === 0 ? 'Der erste Morgen' : '' });
  }
  await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items } });
  await app.api('POST', '/api/releases/sent', { ...part, keys: FILES.slice(0, 2), sent: true });
}

test('show the journey: the sent posts full screen, one after the other', async ({ page, app }) => {
  await makeRelease(app);
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Show the journey' }).click();
  const dlg = page.locator('#showDlg');
  await expect(dlg).toBeVisible();

  // Only the two sent posts, the first with its caption, one bar each.
  await expect(page.locator('#showCount')).toHaveText('1 / 2');
  await expect(page.locator('#showTitle')).toContainText('Release 1');
  await expect(page.locator('#showCaption')).toHaveText('Der erste Morgen');
  await expect(page.locator('#showBars span')).toHaveCount(2);
  await expect(page.locator('#showStage img')).toHaveAttribute('src', /file=01_IMG_20260309_081200\.jpg/);

  // Click right: on; click left: back; the arrow keys too.
  const box = await page.locator('#showTap').boundingBox();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  await expect(page.locator('#showCount')).toHaveText('2 / 2');
  await expect(page.locator('#showCaption')).toBeHidden();
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height / 2);
  await expect(page.locator('#showCount')).toHaveText('1 / 2');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#showCount')).toHaveText('2 / 2');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#showCount')).toHaveText('1 / 2');

  // Paused (Space), it stays; playing, the next comes by itself; after the last it ends.
  await page.evaluate(() => { SHOW_SECONDS.image = 0.6; show.elapsed = 0; });
  await page.keyboard.press(' ');
  await page.waitForTimeout(1200);
  await expect(page.locator('#showCount')).toHaveText('1 / 2');
  await page.keyboard.press(' ');
  await expect(page.locator('#showCount')).toHaveText('2 / 2', { timeout: 3000 });
  await expect(dlg).toBeHidden({ timeout: 3000 });
});

test('show from a release; Esc ends it', async ({ page, app }) => {
  await makeRelease(app);
  await page.goto(app.url);
  await page.locator('.gsec', { hasText: 'Release 1' }).getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.locator('#showCount')).toHaveText('1 / 2');
  await page.keyboard.press('Escape');
  await expect(page.locator('#showDlg')).toBeHidden();
});

// A day with every file sent is dimmed in its words only: the day headers stick on top of
// each other while scrolling, and a see-through one showed the header under it.
test('a sent day header is not see-through', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.locator('#list .group').first()).toBeVisible();
  // A day header with all its files sent, as the list draws it.
  await page.evaluate(() => document.querySelector('#list').prepend(
    renderGroupHeader('2026-03-09', { count: 3, sent: 3, picked: 0, released: 3 }, false, null)));
  const head = page.locator('#list .group.all-sent').first();
  await expect(head).toBeVisible();
  expect(await head.evaluate(e => getComputedStyle(e).opacity)).toBe('1');
  expect(await head.locator('.count').evaluate(e => getComputedStyle(e).opacity)).toBe('0.6');
});

// A video plays from memory (the whole file loaded first), and how it played is reported.
test('show: a video plays from memory, and how it played is reported', async ({ page, app }) => {
  const part = { release: RELEASE, part: PART };
  await app.api('POST', '/api/posts/prepare', part);
  // A sent video as the release has it (copied as it is).
  fs.copyFileSync(path.join(app.trip, 'VID_20260310_152000.mp4'), path.join(app.trip, 'WhatsApp', 'Releases', RELEASE, PART, '01_VID_20260310_152000.mp4'));
  await app.api('POST', '/api/posts/copy', { ...part, file: '02_IMG_20260309_081200.jpg', source: 'IMG_20260309_081200.jpg' });
  await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items: [
    { key: 'v', n: 1, file: '01_VID_20260310_152000.mp4', type: 'video' },
    { key: 'p', n: 2, file: '02_IMG_20260309_081200.jpg', type: 'image' }] } });
  await app.api('POST', '/api/releases/sent', { ...part, keys: ['v', 'p'], sent: true });
  const logs = [];
  page.on('request', r => { if (r.url().endsWith('/api/show-log')) logs.push(r.postDataJSON()); });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Show the journey' }).click();
  await page.evaluate(() => { show.muted = true; });
  const v = page.locator('#showStage video');
  await expect(v).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => v.evaluate(e => e.currentTime)).toBeGreaterThan(0.2);
  await expect(page.locator('#showLoading')).toBeHidden();
  // On to the photo: the video's playback is reported.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#showCount')).toHaveText('2 / 2');
  await expect.poll(() => logs.length).toBe(1);
  expect(logs[0].file).toBe('01_VID_20260310_152000.mp4');
  expect(logs[0].events.some(e => e.startsWith('playing@'))).toBe(true);
});

// While the show runs, the page behind it loads nothing (the browser fetches at most six
// files at a time): pictures still on their way wait, and come back when it ends.
test('show: the page behind loads nothing while the show runs', async ({ page, app }) => {
  await makeRelease(app);
  await page.goto(app.url);
  // A picture of the page that hasn't loaded yet (its answer never comes).
  await page.route('**/never-loads.jpg', () => {});
  await page.evaluate(() => { const i = document.createElement('img'); i.id = 'slow'; i.src = '/never-loads.jpg'; document.querySelector('#postsView').append(i); });
  await page.getByRole('button', { name: 'Show the journey' }).click();
  await expect(page.locator('#showDlg')).toBeVisible();
  await expect(page.locator('#slow')).not.toHaveAttribute('src', /.+/);
  await expect(page.locator('#postsView')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#slow')).toHaveAttribute('src', '/never-loads.jpg');
  await expect(page.locator('#postsView')).toBeVisible();
});

// Skipping quickly: the downloads of the posts skipped are cancelled or never started, and
// only the post it stops at is on the stage. Its time starts when it can be seen.
test('show: skipped posts are cancelled and never come back', async ({ page, app }) => {
  await makeRelease(app);
  const asked = [], cancelled = [];
  const n = url => Number(new URL(url).searchParams.get('n'));
  const waiting = new Map();
  await page.route('**/slow-post?*', route => { asked.push(n(route.request().url())); waiting.set(n(route.request().url()), route); });
  page.on('requestfailed', r => { if (r.url().includes('/slow-post')) cancelled.push(n(r.url())); });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Show the journey' }).click();
  // Thirty posts whose answers don't come, every third a video.
  await page.evaluate(() => {
    const x = show.list[0];
    SHOW_SECONDS.image = 1;
    show.list = Array.from({ length: 30 }, (_, k) => ({ ...x, src: `/slow-post?n=${k}`, item: { ...x.item, caption: '', type: k % 3 === 2 ? 'video' : 'image' } }));
    showAt(0);
  });
  await expect.poll(() => asked.length).toBeGreaterThan(1);
  await page.evaluate(() => { for (let k = 1; k <= 24; k++) showAt(k); });
  await expect.poll(() => asked.includes(24)).toBe(true);
  // Nothing in between was asked for, and what was on its way before is cancelled.
  expect(asked.filter(k => k > 5 && k < 24)).toEqual([]);
  const before = asked.filter(k => k <= 5);
  await expect.poll(() => before.filter(k => !cancelled.includes(k))).toEqual([]);
  await expect(page.locator('#showStage > *')).toHaveCount(1);
  await expect(page.locator('#showStage img')).toHaveAttribute('src', '/slow-post?n=24');
  // Not seen yet: it stays, although its second is over.
  await page.waitForTimeout(1500);
  await expect(page.locator('#showCount')).toHaveText('25 / 30');
  await waiting.get(24).fulfill({ path: path.join(app.trip, FILES[0]) });
  await expect(page.locator('#showCount')).toHaveText('26 / 30', { timeout: 4000 });
  // The end of the show cancels the rest.
  await page.keyboard.press('Escape');
  await expect.poll(() => asked.filter(k => k !== 24 && !cancelled.includes(k))).toEqual([]);
});

// Paused, then on to another post: it plays. Paused while a video is still loading: it
// starts once playing goes on, and "Loading" doesn't stay (it used to hang there forever).
test('show: a pause never keeps later videos from playing', async ({ page, app }) => {
  await makeRelease(app);
  await page.route('**/a-video?*', async route => {
    if (route.request().url().includes('slow')) await new Promise(r => setTimeout(r, 800));
    await route.fulfill({ path: path.join(app.trip, 'VID_20260310_152000.mp4'), contentType: 'video/mp4' }).catch(() => {});
  });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Show the journey' }).click();
  await page.evaluate(() => {
    const x = show.list[0];
    show.muted = true;
    show.list = ['a', 'b', 'slow'].map(k => ({ ...x, src: `/a-video?${k}`, item: { ...x.item, caption: '', type: 'video' } }));
    showAt(0);
  });
  const at = () => page.locator('#showStage video').evaluate(v => v.currentTime);
  await expect.poll(at).toBeGreaterThan(0.1);
  await page.keyboard.press(' ');
  await expect(page.locator('#showPaused')).toBeVisible();
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#showCount')).toHaveText('2 / 3');
  await expect(page.locator('#showPaused')).toBeHidden();
  await expect.poll(at).toBeGreaterThan(0.1);
  await expect(page.locator('#showLoading')).toBeHidden();

  await page.evaluate(() => { for (const b of show.blobs.values()) b.abort.abort(); show.blobs.clear(); });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#showCount')).toHaveText('3 / 3');
  await page.keyboard.press(' ');
  await expect.poll(() => page.locator('#showStage video').evaluate(v => v.readyState)).toBeGreaterThan(1);
  await expect(page.locator('#showLoading')).toBeHidden();
  expect(await at()).toBe(0);
  await page.keyboard.press(' ');
  await expect.poll(at).toBeGreaterThan(0.1);
});

// A short wait (a picture late) doesn't make "Loading the video" flicker; a long one shows it.
test('show: "Loading the video" only for a real wait', async ({ page, app }) => {
  await makeRelease(app);
  await page.route('**/a-video?*', route => route.fulfill({ path: path.join(app.trip, 'VID_20260310_152000.mp4'), contentType: 'video/mp4' }));
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Show the journey' }).click();
  await page.evaluate(() => { const x = show.list[0]; show.muted = true; show.list = [{ ...x, src: '/a-video?a', item: { ...x.item, type: 'video' } }]; showAt(0); });
  const v = page.locator('#showStage video');
  await expect.poll(() => v.evaluate(e => e.readyState)).toBeGreaterThan(1);
  const flickers = await v.evaluate(async e => {
    let n = 0;
    const seen = new MutationObserver(() => { if (!document.querySelector('#showLoading').hidden) n++; });
    seen.observe(document.querySelector('#showLoading'), { attributes: true });
    e.pause();
    for (let k = 0; k < 5; k++) {
      e.dispatchEvent(new Event('waiting')); await new Promise(r => setTimeout(r, 100));
      e.dispatchEvent(new Event('playing')); await new Promise(r => setTimeout(r, 50));
    }
    return n;
  });
  expect(flickers).toBe(0);
  await v.evaluate(e => e.dispatchEvent(new Event('waiting')));
  await expect(page.locator('#showLoading')).toBeVisible();
});
