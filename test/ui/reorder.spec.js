'use strict';
// Reordering in Compose: a card dragged anywhere lands where the gap was, and posts
// selected with Ctrl-click move together.
const { test, expect } = require('./fixtures');

const order = page => page.locator('#gallery .gsec-new .card[data-key]').evaluateAll(cs => cs.map(c => c.dataset.key));

async function drag(page, from, to, { at = 'center' } = {}) {
  const a = await from.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 3);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 3 + 10, { steps: 3 });
  await expect(page.locator('#gallery.reordering')).toBeVisible();   // small cards while dragging
  const b = await to.boundingBox();
  const x = at === 'left' ? b.x + 4 : at === 'right' ? b.x + b.width - 4 : b.x + b.width / 2;
  await page.mouse.move(x, b.y + b.height / 2, { steps: 8 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(page.locator('#gallery.reordering')).toHaveCount(0);
}

test('drag posts to a new place, one or several at once', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('p');
    await page.keyboard.press('ArrowDown');
  }
  await expect(page.getByText(/Picking for Release 1 · 3 posts/)).toBeVisible();
  await page.locator('#tabArrange').click();
  const card = k => page.locator(`#gallery .gsec-new .card[data-key="${k}"]`);
  const start = await order(page);
  expect(start).toHaveLength(3);
  const [a, b, c] = start;

  await test.step('the last one onto the day header goes to the start of that day', async () => {
    await drag(page, card(c), page.locator('#gallery .gsec-new .gday').first());
    await expect.poll(() => order(page)).toEqual([c, a, b]);
  });

  await test.step('a click after a drag only selects', async () => {
    await card(b).click();
    await expect(card(b)).toHaveClass(/\bsel\b/);
    await expect.poll(() => order(page)).toEqual([c, a, b]);
  });

  await test.step('two selected with Ctrl-click move together, in their order', async () => {
    await card(c).click();
    await card(a).click({ modifiers: ['Control'] });
    await expect(page.locator('.multi-note')).toContainText('2 selected');
    await drag(page, card(a), card(b), { at: 'right' });
    await expect.poll(() => order(page)).toEqual([b, c, a]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.multi-note')).toHaveCount(0);
  });

  await test.step('Esc while dragging puts it back', async () => {
    const box = await card(a).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await page.mouse.down();
    await page.mouse.move(box.x - 200, box.y, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual([b, c, a]);
  });
});
