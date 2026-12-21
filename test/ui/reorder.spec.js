'use strict';
// Reordering in Compose: a card dragged anywhere lands where the gap was, and posts
// selected with Ctrl-click move together.
const { test, expect } = require('./fixtures');

const order = page => page.locator('#gallery .gsec-new .card[data-key]').evaluateAll(cs => cs.map(c => c.dataset.key));

// The box of a card once the page has stopped laying it out (thumbnails and a late
// render can still move it right after switching tabs).
async function stableBox(loc) {
  let last = null;
  for (let i = 0; i < 40; i++) {
    const b = await loc.boundingBox();
    if (b && last && b.x === last.x && b.y === last.y && b.width === last.width) return b;
    last = b;
    await loc.page().waitForTimeout(100);
  }
  return last;
}

async function drag(page, from, to, { at = 'center' } = {}) {
  // The gallery may still be drawn again right after switching tabs (thumbnails, places):
  // the card is then a new element, so look again.
  for (let k = 0; ; k++) {
    try { await from.scrollIntoViewIfNeeded({ timeout: 2000 }); break; } catch (err) { if (k >= 4) throw err; }
  }
  const a = await stableBox(from);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 3);
  await page.mouse.down();
  await page.waitForTimeout(300);   // held a moment: the card can be dragged now
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 3 + 10, { steps: 3 });
  await expect(page.locator('#gallery.reordering')).toBeVisible();   // small cards while dragging
  // Twice: the cards make room on the way, so the target may have moved.
  for (let k = 0; k < 2; k++) {
    const b = await to.boundingBox();
    const x = at === 'left' ? b.x + 4 : at === 'right' ? b.x + b.width - 4 : b.x + b.width / 2;
    await page.mouse.move(x, b.y + b.height / 2, { steps: 8 });
    await page.waitForTimeout(250);
  }
  if (process.env.SHOT) await page.screenshot({ path: `/tmp/d-${Date.now()}.png` });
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
    await page.waitForTimeout(300);
    await page.mouse.move(box.x - 200, box.y, { steps: 5 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual([b, c, a]);
  });
});

test('posts dragged out of time order get a section without a date', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  for (let i = 0; i < 4; i++) {   // three photos of Monday, the first of Tuesday
    await page.keyboard.press('p');
    await page.keyboard.press('ArrowDown');
  }
  await expect(page.getByText(/Picking for Release 1 · 4 posts/)).toBeVisible();
  await page.locator('#tabArrange').click();
  const card = k => page.locator(`#gallery .gsec-new .card[data-key="${k}"]`);
  const heads = () => page.locator('#gallery .gsec-new .gday').evaluateAll(hs => hs.map(h => h.firstChild.textContent));
  const [a, b, c, tue] = await order(page);
  expect((await heads()).length).toBe(2);

  // Tuesday's photo right behind Monday's first: it stays exactly there, in its own
  // section "Out of time order", between two parts of Monday.
  await drag(page, card(tue), card(a), { at: 'right' });
  await expect.poll(() => order(page)).toEqual([a, tue, b, c]);
  const h = await heads();
  expect(h).toHaveLength(3);
  expect(h[1]).toBe('Out of time order');
  expect(h[0]).toBe(h[2]);
  expect(await card(a).evaluate(n => n.nextElementSibling.textContent)).toContain('Out of time order');

  // Back to its place in time: the section is gone.
  await drag(page, card(tue), card(c), { at: 'right' });
  await expect.poll(() => order(page)).toEqual([a, b, c, tue]);
  await expect.poll(heads).toHaveLength(2);
});

test('against moving by accident: a shaky click only selects, and every move can be undone', async ({ page, app }) => {
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('p');
    await page.keyboard.press('ArrowDown');
  }
  await page.locator('#tabArrange').click();
  const card = k => page.locator(`#gallery .gsec-new .card[data-key="${k}"]`);
  const start = await order(page);
  const [a, b, c] = start;

  // A quick click that slips 12 px: no drag, the post is only selected.
  // Sent in one go in the page: on a busy machine, separate mouse steps can take longer
  // than the hold time, and a held press that slips is meant to lift the card.
  await stableBox(card(c));
  await card(c).evaluate(el => {
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const o = (cx, extra = {}) => ({ bubbles: true, cancelable: true, composed: true, clientX: cx, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra });
    el.dispatchEvent(new PointerEvent('pointerdown', o(x, { buttons: 1 })));
    el.dispatchEvent(new MouseEvent('mousedown', o(x, { buttons: 1 })));
    el.dispatchEvent(new PointerEvent('pointermove', o(x - 6, { buttons: 1 })));
    el.dispatchEvent(new PointerEvent('pointermove', o(x - 12, { buttons: 1 })));
    el.dispatchEvent(new PointerEvent('pointerup', o(x - 12)));
    el.dispatchEvent(new MouseEvent('mouseup', o(x - 12)));
    el.dispatchEvent(new MouseEvent('click', o(x - 12)));
  });
  await expect(page.locator('#gallery.reordering')).toHaveCount(0);
  await expect(card(c)).toHaveClass(/\bsel\b/);
  expect(await order(page)).toEqual(start);

  // A real move: the message offers Undo.
  await drag(page, card(c), card(a), { at: 'left' });
  await expect.poll(() => order(page)).toEqual([c, a, b]);
  await expect(page.locator('#toast')).toContainText('Moved post');
  await page.locator('#toast .toast-act').click();
  await expect.poll(() => order(page)).toEqual(start);

  // Ctrl+Z, also after Shift + arrow.
  await card(a).click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => order(page)).toEqual([b, a, c]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => order(page)).toEqual(start);
});

test("the draft's heading stays on top while scrolling", async ({ page, app }) => {
  await page.setViewportSize({ width: 1400, height: 600 });
  await page.goto(app.url);
  await page.getByRole('button', { name: 'New release' }).click();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('p');
    await page.keyboard.press('ArrowDown');
  }
  await page.locator('#tabArrange').click();
  const head = page.locator('#gallery .gsec-new > .gsec-head');
  const gallery = page.locator('#gallery');
  await gallery.evaluate(g => { g.scrollTop = 250; });
  await page.waitForTimeout(200);
  expect(await gallery.evaluate(g => g.scrollTop)).toBeGreaterThan(200);
  const g = await gallery.boundingBox();
  const h = await head.boundingBox();
  expect(Math.abs(h.y - g.y)).toBeLessThan(2);
  // Its buttons are reachable there, above the posts.
  const b = await head.locator('button', { hasText: 'Review & publish' }).boundingBox();
  expect(b.y).toBeGreaterThanOrEqual(g.y);
  const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest('.gsec-head') !== null, [b.x + b.width / 2, b.y + b.height / 2]);
  expect(top).toBe(true);
});
