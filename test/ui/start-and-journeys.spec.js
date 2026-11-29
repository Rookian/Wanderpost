'use strict';
// The start animation and the journeys page.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

test.describe('start animation', () => {
  test.use({ skipSplash: false });

  test('shows the name and slogan, then the journey', async ({ page, app }) => {
    await page.goto(app.url);
    await expect(page.locator('#splash')).toContainText('Wanderpost');
    await expect(page.locator('#splash')).toContainText('Share your moments from the far side of the world');
    await expect(page.locator('#splash')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('#journeyName')).toHaveText('Test Trip');
    await expect(page).toHaveTitle('Test Trip · Wanderpost');
  });

  test('plays only once per browser session', async ({ page, app }) => {
    await page.goto(app.url);
    await expect(page.locator('#splash')).toBeHidden({ timeout: 15_000 });
    await page.reload();
    await expect(page.locator('#splash')).toBeHidden({ timeout: 1_000 });
  });
});

test('journeys: create a second journey, switch, rename and remove it', async ({ page, app }) => {
  const second = path.join(path.dirname(app.trip), 'Second Trip');
  fs.mkdirSync(second);
  fs.copyFileSync(path.join(app.trip, 'IMG_20260309_081200.jpg'), path.join(second, 'IMG_20260309_081200.jpg'));

  await page.goto(app.url);
  await page.locator('#journeysBtn').click();
  await expect(page.locator('#journeyList')).toContainText('Test Trip');

  await page.locator('#newJourneyBtn').click();
  await page.locator('#journeyNameInput').fill('Lombok weekend');
  await page.locator('#journeyFolderInput').fill(second);
  await page.locator('#journeySave').click();
  await expect(page.locator('#journeyName')).toHaveText('Lombok weekend');
  await expect(page.locator('#journeyWhen')).toContainText('Mon, Mar 9 · 1 file');

  // the same folder twice is refused with a clear message
  await page.locator('#journeysBtn').click();
  await page.locator('#newJourneyBtn').click();
  await page.locator('#journeyNameInput').fill('Again');
  await page.locator('#journeyFolderInput').fill(second);
  await page.locator('#journeySave').click();
  await expect(page.locator('#journeyDlgError')).toContainText('belongs to the journey "Lombok weekend"');
  await page.locator('#journeyCancel').click();

  // back to the first journey
  await page.locator('#journeyList').getByRole('heading', { name: 'Test Trip' }).click();
  await expect(page.locator('#journeyName')).toHaveText('Test Trip');

  // rename the second one in its ⚙ dialog, then remove it from the list (its folder stays)
  await page.locator('#journeysBtn').click();
  const card = page.locator('#journeyList .jcard', { has: page.getByRole('heading', { name: 'Lombok weekend' }) });
  await card.getByTitle('Journey settings: name, folder').click();
  await page.locator('#journeyNameInput').fill('Lombok');
  await page.locator('#journeySave').click();
  await expect(page.locator('#journeyList').getByRole('heading', { name: 'Lombok', exact: true })).toBeVisible();
  await page.locator('#journeyList .jcard', { has: page.getByRole('heading', { name: 'Lombok', exact: true }) })
    .getByTitle('Journey settings: name, folder').click();
  page.once('dialog', d => { expect(d.message()).toContain('Only the entry in this list goes'); d.accept(); });
  await page.locator('#journeyRemove').click();
  await expect(page.locator('#journeyList').getByRole('heading', { name: 'Lombok', exact: true })).toHaveCount(0);
  expect((await app.api('GET', '/api/journeys')).data.journeys.map(j => j.name)).toEqual(['Test Trip']);
  expect(fs.existsSync(path.join(second, 'IMG_20260309_081200.jpg'))).toBe(true);
});
