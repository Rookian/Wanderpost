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

  // A video with two scenes: one file, two posts.
  await page.locator('#list .tile', { hasText: 'VID_' }).first().click();
  await seek(page, 0.5); await page.keyboard.press('i'); await seek(page, 1.5); await page.keyboard.press('o');
  await seek(page, 2.5); await page.keyboard.press('i'); await seek(page, 3.5); await page.keyboard.press('o');
  await expect(page.locator('#list .group').nth(1).locator('.count')).toContainText('1 picked → 2 posts');
});
