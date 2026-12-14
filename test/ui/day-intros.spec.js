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

test('a day intro after a text post whose photo was unpicked lands in front of its day', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  for (let i = 0; i < 4; i++) {          // a, b, c of Mon 9 Mar; d of Tue 10 Mar
    await page.keyboard.press('p');
    await page.keyboard.press('ArrowDown');
  }
  await page.locator('#tabArrange').click();
  const keysNow = () => page.locator('#gallery .gsec-new .card[data-key]').evaluateAll(cs => cs.map(c => c.dataset.key));
  const [a, b, c, d] = await keysNow();
  const card = k => page.locator(`#gallery .gsec-new .card[data-key="${k}"]`);
  // Rearranged once (the order is kept from then on): b and back.
  await card(b).click();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await keysNow()).toEqual([a, b, c, d]);
  // A text post after c, then c unpicked: the text's photo is gone.
  await card(c).locator('button', { hasText: 'Text after' }).click();
  await page.locator('#pText').fill('Evening');
  await card(c).click();
  await page.keyboard.press('p');
  const withText = await keysNow();
  expect(withText).toHaveLength(4);
  const text = withText[2];
  expect(text).toMatch(/^txt:/);
  // Tuesday's intro: right in front of d, not at the start.
  await page.locator('#gallery .gsec-new .gday', { hasText: /Tue/i }).locator('button', { hasText: 'Day intro' }).click();
  const after = await keysNow();
  const intro = after.find(k => k.startsWith('txt:') && k !== text);
  expect(after.indexOf(intro)).toBe(after.indexOf(d) - 1);
  expect(after[0]).toBe(a);
});
