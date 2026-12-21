'use strict';
// Favorites elsewhere: in the Favorites view, P chooses files; the chosen ones are copied
// into a folder (folder dialog) or sent to a WhatsApp chat (fake WhatsApp), found by name
// and confirmed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('./fixtures');

async function chooseTwoFavorites(page) {
  await page.getByRole('button', { name: 'New release' }).click();
  await page.keyboard.press('f');                // two favorites
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('f');
  await page.locator('#tabReleases').click();
  await page.locator('#tabFavorites').click();
  await expect(page.locator('#favBar')).toContainText('2 favorites · choose files with P');
  await expect(page.locator('#favBar')).not.toContainText('null');
  await expect(page.locator('#favBar button', { hasText: 'Copy to a folder' })).toBeDisabled();
  await page.locator('#list .tile').first().click();
  await page.keyboard.press('p');
  await expect(page.locator('#list .tile').first()).toHaveClass(/\bchosen\b/);
  await expect(page.locator('#pickBtn')).toHaveText('✓ Chosen');
  await page.keyboard.press('ArrowDown');
  await page.locator('#pickBtn').click();       // the button does the same
  await expect(page.locator('#favBar')).toContainText('2 chosen');
}

test('send chosen favorites to a chat', async ({ page, app }) => {
  await page.goto(app.url);
  await chooseTwoFavorites(page);
  await page.locator('#favBar button', { hasText: 'Send to a chat' }).click();

  await expect(page.locator('#chatDlg')).toBeVisible();
  await expect(page.locator('#chatCount')).toHaveText('2 of 2 chosen');
  await expect(page.locator('#chatGo')).toBeDisabled();                    // no chat yet
  // The dropdown lists the chats of WhatsApp's list.
  await expect(page.locator('#chatSelect option')).toHaveText(['Choose a chat (3 recent) …', 'Mum', 'Travel buddies', 'Diving club']);
  await page.locator('#chatSelect').selectOption('Mum');
  await expect(page.locator('#chatGo')).toHaveText('Send 2 files to Mum');
  // A chat can also be searched for; the search result is the one chosen then.
  await page.locator('#chatName').fill('travel');
  await page.locator('#chatName').press('Enter');
  await expect(page.locator('#chatMatches button')).toHaveText(['Travel buddies']);
  await expect(page.locator('#chatGo')).toHaveText('Send 2 files to Travel buddies');
  await expect(page.locator('#chatSelect')).toHaveValue('Travel buddies');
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

test('copy chosen favorites into a folder chosen in the folder dialog', async ({ page, app }) => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-copy-'));
  // The folder dialog (Windows) answers with this folder.
  await page.route('**/api/favorites/pick', route => route.fulfill({ json: { folder: dest } }));
  await page.goto(app.url);
  await chooseTwoFavorites(page);
  await page.locator('#favBar button', { hasText: 'Copy to a folder' }).click();
  await expect(page.locator('#toast')).toContainText('2 copied to');
  expect(fs.readdirSync(dest)).toHaveLength(2);
  // "clear" unchooses all.
  await page.locator('#favBar button', { hasText: 'clear' }).click();
  await expect(page.locator('#list .tile.chosen')).toHaveCount(0);
});

test('the dropdown waits until WhatsApp Web is signed in, then fills', async ({ page, app }) => {
  app.whatsapp.plan({ login: 'signin' });   // the WhatsApp window shows its QR code
  await page.goto(app.url);
  await chooseTwoFavorites(page);
  await page.locator('#favBar button', { hasText: 'Send to a chat' }).click();
  await expect(page.locator('#chatSelect option').first()).toHaveText(/scan the QR code/);
  app.whatsapp.plan({ login: 'ready' });    // signed in
  await expect(page.locator('#chatSelect option')).toHaveCount(4);
});
