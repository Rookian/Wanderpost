'use strict';
// A day's header in Pick says how many of its files are picked and how many posts they make.
const { test, expect, seek } = require('./fixtures');

test('day header: files picked and the posts they make', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('p');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('p');
  const monday = page.locator('#list .group').first();
  await expect(monday.locator('.count')).toContainText('2 picked → 2 posts');
  // Also in full screen, on the day's bar of the strip.
  await page.keyboard.press('Enter');
  await expect(page.locator('#filmstrip .fdaybar').first()).toContainText('2 picked → 2 posts');
  await page.keyboard.press('Enter');

  // A video with two scenes: one file, two posts.
  await page.locator('#list .tile', { hasText: 'VID_' }).first().click();
  await seek(page, 0.5); await page.keyboard.press('i'); await seek(page, 1.5); await page.keyboard.press('o');
  await seek(page, 2.5); await page.keyboard.press('i'); await seek(page, 3.5); await page.keyboard.press('o');
  await expect(page.locator('#list .group').nth(1).locator('.count')).toContainText('1 picked → 2 posts');
});

test('delete a file: after the question, it is gone from the journey', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  const tiles = page.locator('#list .tile');
  const before = await tiles.count();
  let asked = '';
  page.once('dialog', d => { asked = d.message(); d.dismiss(); });
  await page.keyboard.press('Delete');
  await expect.poll(() => asked).toContain('Recycle Bin');
  await expect(tiles).toHaveCount(before, { timeout: 2000 });   // "Cancel" keeps it

  page.once('dialog', d => d.accept());
  await page.locator('#deleteBtn').click();
  await expect(tiles).toHaveCount(before - 1);
  await expect(page.locator('#toast')).toContainText('deleted');
});
