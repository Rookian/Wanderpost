'use strict';
// The releases page: what was sent, and marking a whole release by hand (with a
// confirmation, so one wrong click can't change it).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const RELEASE = '2026-03-10 release 1';
const PART = 'part 1 of 1';

/** A release with two photo posts, made through the API like the page does. */
async function makeRelease(app) {
  const part = { release: RELEASE, part: PART };
  await app.api('POST', '/api/posts/prepare', part);
  for (const [n, name] of [[1, 'IMG_20260309_081200.jpg'], [2, 'IMG_20260309_094000.jpg']]) {
    await app.api('POST', '/api/posts/copy', { ...part, file: `0${n}_${name}`, source: name });
  }
  await app.api('POST', '/api/releases/manifest', { ...part, manifest: { items: [
    { key: 'IMG_20260309_081200.jpg', n: 1, file: '01_IMG_20260309_081200.jpg', type: 'image', source: 'IMG_20260309_081200.jpg', day: '2026-03-09' },
    { key: 'IMG_20260309_094000.jpg', n: 2, file: '02_IMG_20260309_094000.jpg', type: 'image', source: 'IMG_20260309_094000.jpg', day: '2026-03-09' },
  ] } });
}
const sentCount = async app => (await app.api('GET', '/api/releases')).data.releases[0].parts[0].items.filter(i => i.sentAt).length;

test('marking a whole release as sent asks first', async ({ page, app }) => {
  await makeRelease(app);
  await page.goto(app.url);
  await expect(page.getByText('Release 1').first()).toBeVisible();
  const mark = page.getByRole('button', { name: /Mark all as sent/ });

  // cancelled: nothing changes
  page.once('dialog', d => { expect(d.message()).toContain('Mark all 2 posts'); d.dismiss(); });
  await mark.click();
  await expect(page.getByText('0 photos, 0 videos · in 1 release · 2 more not sent yet')).toBeVisible();
  expect(await sentCount(app)).toBe(0);

  // confirmed: both posts are sent, and the page says so
  page.once('dialog', d => d.accept());
  await mark.click();
  await expect.poll(() => sentCount(app)).toBe(2);
  await expect(page.getByText('2 photos, 0 videos · in 1 release')).toBeVisible();

  // and back, again with a question
  page.once('dialog', d => { expect(d.message()).toContain('Remove the "sent" ticks'); d.accept(); });
  await page.getByRole('button', { name: 'Mark all as not sent' }).click();
  await expect.poll(() => sentCount(app)).toBe(0);
});

test('the release files stay in the journey folder', async ({ page, app }) => {
  await makeRelease(app);
  const dir = path.join(app.trip, 'WhatsApp', 'Releases', RELEASE, PART);
  expect(fs.readdirSync(dir).sort()).toEqual(['01_IMG_20260309_081200.jpg', '02_IMG_20260309_094000.jpg', 'release.json']);
  await page.goto(app.url);
  await expect(page.getByText('Release 1').first()).toBeVisible();
});
