'use strict';
// Favorites to a WhatsApp chat (fake WhatsApp): choose files, find the chat by name,
// confirm, and the files go out together with the message.
const { test, expect } = require('./fixtures');

test('send favorites to a chat', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('f');                // two favorites
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('f');
  await page.locator('#tabReleases').click();
  await page.locator('#tabFavorites').click();
  await expect(page.locator('#favBar')).toContainText('2 favorites');
  await page.locator('#favBar button', { hasText: 'Send to a chat' }).click();

  const dlg = page.locator('#chatDlg');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#chatCount')).toHaveText(/1 of 2 chosen/);   // the one shown
  await page.locator('#chatAll').click();
  await expect(page.locator('#chatCount')).toHaveText('2 of 2 chosen');
  await expect(page.locator('#chatGo')).toBeDisabled();                    // no chat yet

  await page.locator('#chatName').fill('travel');
  await page.locator('#chatName').press('Enter');
  await expect(page.locator('#chatMatches button')).toHaveText(['Travel buddies']);
  await expect(page.locator('#chatGo')).toHaveText('Send 2 files to Travel buddies');
  await page.locator('#chatCaption').fill('Greetings from Bali');

  // Cancelled at the question: nothing goes out.
  page.once('dialog', d => d.dismiss());
  await page.locator('#chatGo').click();
  expect(app.whatsapp.posted()).toEqual([]);

  let asked = '';
  page.once('dialog', d => { asked = d.message(); d.accept(); });
  await page.locator('#chatGo').click();
  await expect(page.locator('#chatStatus')).toContainText('Sent 2 files to Travel buddies');
  expect(asked).toContain('"Travel buddies"');
  const posted = app.whatsapp.posted();
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatch(/^chat Travel buddies: media .+, .+ \| Greetings from Bali$/);
});

test('copy the favorites into a folder', async ({ page, app }) => {
  const fs = require('fs');
  const path = require('path');
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('f');
  await page.locator('#tabReleases').click();
  await page.locator('#tabFavorites').click();
  await page.locator('#favBar button', { hasText: 'Copy to a folder' }).click();
  await expect(page.locator('#toast')).toContainText('1 copied into the folder "Favorites"');
  expect(fs.readdirSync(path.join(app.trip, 'Favorites'))).toHaveLength(1);
});
