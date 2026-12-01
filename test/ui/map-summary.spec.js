'use strict';
// A map summary opens the release: it lands in front of the first post, even before
// that day's intro, and covers the whole release.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const readJson = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };

test('a map summary goes to the start of the release', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.getByText('Picking for Release 1')).toBeVisible();
  await page.keyboard.press('p');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('p');
  await expect(page.getByText(/Picking for Release 1 · 2 posts/)).toBeVisible();

  await page.locator('#tabArrange').click();
  // With the last post selected and a day intro already there, the summary still goes first.
  await page.locator('#gallery .gday .dayintro', { hasText: 'Day intro' }).first().click();
  await page.locator('#gallery .card[data-key^="img:"]').last().click();
  await page.locator('#gallery button', { hasText: 'Map summary' }).first().click();

  await expect.poll(() => {
    const texts = (readJson(app.trip, '_posts.json') || {}).texts || [];
    return texts.map(t => (t.mapsum ? `mapsum:${t.mapsum.scope}` : t.intro ? 'intro' : 'text'));
  }).toEqual(['mapsum:release', 'intro']);
  const first = page.locator('#gallery .gsec-new .card[data-key]').first();
  await expect(first).toHaveAttribute('data-key', /^txt:/);
  await first.click();
  await expect(page.locator('#mapsumInfo')).toBeVisible();
});
