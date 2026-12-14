'use strict';
// One button for a day intro in front of every day of the release that has none.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const texts = trip => { try { return JSON.parse(fs.readFileSync(path.join(trip, '_posts.json'), 'utf8')).texts || []; } catch { return []; } };

test('day intros for all days, each in front of its day', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  for (let i = 0; i < 4; i++) {          // three photos of Mon 9 Mar, one of Tue 10 Mar
    await page.keyboard.press('p');
    await page.keyboard.press('ArrowDown');
  }
  await page.locator('#tabArrange').click();
  // Monday has one already: only Tuesday gets a new one.
  await page.locator('#gallery .gsec-new .gday .dayintro', { hasText: 'Day intro' }).first().click();
  const all = page.locator('#gallery .gsec-new button', { hasText: 'Day intros for all days' });
  await all.click();
  await expect(page.locator('#toast')).toContainText('1 day intro added');
  await expect.poll(() => texts(app.trip).filter(t => t.intro).map(t => t.intro.day).sort()).toEqual(['2026-03-09', '2026-03-10']);
  // Each intro is the first post of its day.
  const keys = await page.locator('#gallery .gsec-new .card[data-key]').evaluateAll(cs => cs.map(c => c.dataset.key));
  const intros = texts(app.trip).filter(t => t.intro);
  const at = day => keys.indexOf(`txt:${intros.find(t => t.intro.day === day).id}`);
  expect(at('2026-03-09')).toBe(0);
  expect(at('2026-03-10')).toBe(4);
  // A second click adds nothing.
  await all.click();
  await expect(page.locator('#toast')).toContainText('Every day has its intro already');
});
