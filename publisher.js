'use strict';
// Publishes the files of a release part to WhatsApp Status through WhatsApp Web, in a
// separate Chrome window controlled with Playwright. That window has its own profile
// (whatsapp-profile\ next to the app), so you sign in once with the QR code and stay
// signed in. Everything is found by WhatsApp Web's own button names, not by screen
// positions. Posts go out one by one, in order; each is reported as soon as WhatsApp
// has sent it, so an interrupted run can continue where it stopped.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { splitStatusText } = require('./public/textsplit.js');

const CHROME_PATHS = [
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
];

let context = null;
let page = null;

const findBrowser = () => CHROME_PATHS.find(p => p && fs.existsSync(p)) || null;

// Opens (or brings back) the WhatsApp window.
async function open(profileDir) {
  if (page && !page.isClosed()) {
    await page.bringToFront().catch(() => {});
    return;
  }
  const executablePath = findBrowser();
  if (!executablePath) throw new Error('Google Chrome (or Microsoft Edge) was not found.');
  // English, whatever the language of Windows or Chrome: the controls are found by their
  // English names ("Add status", "My status", "Sending", …).
  context = await chromium.launchPersistentContext(profileDir, {
    executablePath, headless: false, viewport: null, locale: 'en-US', args: ['--start-maximized', '--lang=en-US'],
  });
  context.on('close', () => { context = null; page = null; });
  page = context.pages()[0] || await context.newPage();
  await page.goto('https://web.whatsapp.com');
}

// "closed", "loading", "signin" (QR code shown) or "ready".
async function loginState() {
  if (!page || page.isClosed()) return 'closed';
  try {
    if (await page.getByRole('button', { name: 'Status', exact: true }).isVisible()) return 'ready';
    if (await page.locator('canvas[aria-label*="QR" i], [data-ref] canvas').first().isVisible()) return 'signin';
  } catch { /* page is navigating */ }
  return 'loading';
}

// WhatsApp shows notices over the page now and then (e.g. right after signing in:
// welcome, notifications). They block clicks, so they are closed first, but only with
// harmless buttons, or Escape. Never anything like "Log out" or "Delete".
const SAFE_DIALOG_BUTTONS = /^(ok|okay|got it|continue|not now|close|skip|dismiss|later|maybe later|no thanks|cancel)$/i;
let lastDialog = null;

async function clearDialogs() {
  for (let i = 0; i < 4; i++) {
    const dialog = page.locator('[role="dialog"][aria-modal="true"], [role="dialog"]:has(button)').first();
    if (!(await dialog.isVisible().catch(() => false))) return;
    lastDialog = ((await dialog.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 200);
    const buttons = dialog.getByRole('button');
    let clicked = false;
    for (let b = 0; b < await buttons.count(); b++) {
      const btn = buttons.nth(b);
      const name = ((await btn.getAttribute('aria-label')) || (await btn.innerText().catch(() => '')) || '').trim();
      if (SAFE_DIALOG_BUTTONS.test(name)) { await btn.click().catch(() => {}); clicked = true; break; }
    }
    if (!clicked) await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
  }
}

const myStatusText = () => page.evaluate(() => ((document.body.innerText.match(/My status\s*\n\s*([^\n]+)/) || [])[1] || ''));

// Set right before Send is clicked. An error after that is not safe to repeat: the
// post may have gone out. Before that, nothing went out and the post can be tried again.
let sendClicked = false;
let note = () => {};   // tells the app what is going on, for the user (see publish)

// After Send: sent when "My status" no longer says "Sending…". A slow connection can
// take minutes for a video, so it waits up to 10 minutes and says so after the first.
const SENT_QUIET_MS = 60000, SENT_MAX_MS = 600000;
// Right after the click "My status" may still show the previous state (before: what it
// said before Send). So a post counts as sent when "Sending" was seen and is gone, or
// the line changed to something new without "Sending", or, if "Sending" came and went
// between two looks without a visible change, after SENT_SETTLE_MS.
const SENT_SETTLE_MS = 15000;

async function waitUntilSent(label, before = '') {
  const start = Date.now();
  let blankSince = null, told = false, sawSending = false;
  for (;;) {
    const s = await myStatusText().catch(() => '');
    if (/sending/i.test(s)) sawSending = true;
    else if (s && (sawSending || (before && s !== before) || Date.now() - start >= SENT_SETTLE_MS)) return;
    // "My status" not on screen (another view came up): open the Status tab again.
    if (!s) {
      blankSince = blankSince || Date.now();
      if (Date.now() - blankSince > 15000) {
        await clearDialogs().catch(() => {});
        await page.getByRole('button', { name: 'Status', exact: true }).click().catch(() => {});
        blankSince = Date.now();
      }
    } else {
      blankSince = null;
    }
    const waited = Date.now() - start;
    if (waited > SENT_QUIET_MS && !told) { told = true; note({ slow: true }); }
    if (waited > SENT_MAX_MS) throw new Error(`WhatsApp was still sending ${label} after ${Math.round(SENT_MAX_MS / 60000)} minutes`);
    await page.waitForTimeout(500);
  }
}

// Closes a half-done edit screen without sending (used after an error).
async function discardEditor() {
  const caption = page.getByRole('textbox', { name: 'Add a caption' });
  if (await caption.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
  }
  await closeTextEditor();
}

// ---------- text status ----------
// WhatsApp's own text status: text on a colored background, no picture. The editor has
// a text field ("Type a status") and the buttons Emoji, Font, Palette and Send.
const textBox = () => page.locator('[contenteditable="true"][aria-placeholder="Type a status"], [contenteditable="true"][data-placeholder="Type a status"]').first();
const closeTextButton = () => page.getByRole('button', { name: 'Close status posting view' });

// Closes the text status editor without sending; a question whether to discard the
// draft is answered with Discard (it is our own unsent draft).
async function closeTextEditor() {
  if (!(await closeTextButton().isVisible().catch(() => false))) return;
  await closeTextButton().click().catch(() => {});
  await page.waitForTimeout(400);
  const discard = page.getByRole('dialog').getByRole('button', { name: /^discard$/i });
  if (await discard.isVisible().catch(() => false)) await discard.click().catch(() => {});
  await page.waitForTimeout(300);
}

// The editor's background color right now: the first colored layer under the text field.
const editorColor = () => textBox().evaluate(el => {
  const r = el.getBoundingClientRect();
  for (const n of document.elementsFromPoint(r.left + 4, r.top + r.height / 2)) {
    const c = getComputedStyle(n).backgroundColor;
    if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') return c;
  }
  return null;
});

const rgbOf = c => {
  if (!c) return null;
  const hex = /^#?([0-9a-f]{6})$/i.exec(c);
  if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  return m ? [+m[1], +m[2], +m[3]] : null;
};
const colorDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// WhatsApp only has its own set of backgrounds, and Palette picks one at random each
// click. So it clicks until the background is the known color closest to the post's
// color (all colors seen in this session count), at most 40 clicks.
const knownColors = new Set();
let lastColor = null;  // for tryTextStatus
async function setTextBackground(bg) {
  const want = rgbOf(bg);
  if (!want) return;
  const dist = c => { const rgb = rgbOf(c); return rgb ? colorDistance(rgb, want) : Infinity; };
  const closest = () => [...knownColors].reduce((a, c) => (dist(c) < dist(a) ? c : a), [...knownColors][0]);
  let cur = await editorColor();
  if (cur) knownColors.add(cur);
  for (let i = 0; i < 40; i++) {
    // Done when the background is the closest known color, unless few colors are known
    // yet and it is still far off (a closer one may not have shown up yet).
    if (cur === closest() && !(knownColors.size < 8 && dist(cur) > 60)) break;
    const before = cur;
    await page.getByRole('button', { name: 'Palette', exact: true }).click();
    for (let k = 0; k < 10; k++) {
      await page.waitForTimeout(60);
      cur = await editorColor();
      if (cur !== before) break;
    }
    if (cur) knownColors.add(cur);
  }
  lastColor = cur;
}

// One text status. dryRun: everything up to Send, then the editor is closed unsent.
async function postTextOne(text, bg, label, dryRun) {
  await clearDialogs();
  await closeTextEditor();
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  await clearDialogs();
  await page.getByRole('button', { name: /^add status$/i }).click();
  await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
  const box = textBox();
  await box.waitFor({ state: 'visible', timeout: 15000 });
  await setTextBackground(bg);
  // Pasted, so line breaks stay line breaks (Enter would send).
  await box.click();
  await box.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
  await page.waitForTimeout(300);
  const norm = t => t.replace(/\s+/g, ' ').trim();
  const typed = (await box.innerText()) || '';
  if (norm(typed) !== norm(text)) {
    await closeTextEditor();
    throw new Error(`The text of ${label} could not be entered completely (${norm(typed).length} of ${norm(text).length} characters)`);
  }
  const send = page.getByRole('button', { name: 'Send', exact: true });
  if (dryRun) {
    await send.waitFor({ state: 'visible', timeout: 10000 });
    await closeTextEditor();
    await box.waitFor({ state: 'detached', timeout: 15000 });
    return;
  }
  const before = await myStatusText().catch(() => '');
  sendClicked = true;
  await send.click();
  await box.waitFor({ state: 'detached', timeout: 60000 });
  await waitUntilSent(label, before);
}

// A text-only post (not a day intro, which has a map and stays a picture) goes out as
// text status(es); its caption, if any, is added as the last paragraph.
// (Neither does a collage: it is a picture too.)
const isTextStatus = item => item.type === 'text' && !item.intro && !item.picture && typeof item.text === 'string';
const statusTexts = item => splitStatusText([item.text, item.caption].map(t => (t || '').trim()).filter(Boolean).join('\n\n'));

// One post: Status → Add Status → Photos & videos → file → caption → send → wait until sent.
// dryRun: everything up to the send button, then the edit screen is closed unsent.
async function postOne(file, caption, dryRun) {
  await clearDialogs();
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  await clearDialogs();
  // Exact name: the "My status" header row also mentions "Add status" in its name.
  await page.getByRole('button', { name: /^add status$/i }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15000 }),
    page.getByRole('menuitem', { name: 'Photos & videos' }).click(),
  ]);
  await chooser.setFiles(file);
  const box = page.getByRole('textbox', { name: 'Add a caption' });
  // WhatsApp silently refuses files it doesn't take (e.g. videos over ~10 MB): then
  // the edit screen never opens.
  await box.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {
    throw new Error(`WhatsApp did not accept ${path.basename(file)} (too big or unsupported?)`);
  });
  if (caption) {
    // WhatsApp Web's caption field takes no line breaks (Enter sends): one line.
    const text = caption.replace(/\s*\n\s*/g, ' ').trim();
    await box.click();
    await page.keyboard.insertText(text);
    const typed = (await box.innerText()).trim();
    if (typed !== text) {
      await discardEditor();
      throw new Error(`The caption of ${path.basename(file)} could not be entered correctly`);
    }
  }
  const send = page.locator('[role="button"][aria-label^="Send"]');
  if (dryRun) {
    await send.waitFor({ state: 'visible', timeout: 10000 });
    await discardEditor();
    await box.waitFor({ state: 'detached', timeout: 15000 });
    return;
  }
  const before = await myStatusText().catch(() => '');
  sendClicked = true;
  await send.click();
  await box.waitFor({ state: 'detached', timeout: 60000 });
  await waitUntilSent(path.basename(file), before);
}

// WhatsApp Web loaded again from scratch, for a post that failed twice.
async function reloadWhatsApp() {
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  for (let i = 0; i < 120; i++) {
    if ((await loginState()) === 'ready') return;
    await page.waitForTimeout(500);
  }
}

const TRIES = 3;
const windowGone = err => !page || page.isClosed() || /has been closed|Target closed/i.test(err.message || '');

// What runPublish needs from WhatsApp Web. The real one drives the Chrome window; the
// tests use a fake one (test/helpers/fake-publisher.js).
const whatsAppDriver = {
  loginState,
  postOne: (file, caption, dryRun) => postOne(file, caption, dryRun),
  postTextOne: (text, bg, label, dryRun) => postTextOne(text, bg, label, dryRun),
  discardEditor: () => discardEditor(),
  reloadWhatsApp: () => reloadWhatsApp(),
  pause: ms => page.waitForTimeout(ms),
  windowGone,
  sendClicked: () => sendClicked,
  resetSendClicked: () => { sendClicked = false; },
  setNote: fn => { note = fn; },
};

// items: [{ file, caption, key, textsSent? }] in posting order. shouldStop() is checked
// between posts. dryRun: nothing is sent (for testing). onNote({ retry, slow } | null):
// something the user should know about the post that is going out (null: back to normal).
//
// A post that fails before Send was clicked is tried again by itself, up to three
// times (the third time after loading WhatsApp Web anew). After Send it is never
// repeated automatically, because it may have gone out: that error is marked
// `uncertain`, and the user decides. Every error carries its `item`.
//
// onPosted(item) is called after each post went out, onPart(item, n) after part n of a
// long text that becomes several statuses, so a later run starts after it
// (item.textsSent). If either fails, the post went out but may not be recorded: that
// counts as uncertain too, so it is not sent again without asking.
async function runPublish(driver, items, dir, { onPosted, shouldStop = () => false, dryRun = false, onNote = () => {}, onPart = async () => {}, onItem = () => {} }) {
  if ((await driver.loginState()) !== 'ready') throw new Error('WhatsApp Web is not signed in');
  driver.setNote(onNote);
  const record = async (fn, item) => {
    try { await fn(); } catch (err) { throw Object.assign(err, { item, uncertain: true }); }
  };
  for (const item of items) {
    if (shouldStop()) return { stopped: true };
    await onItem(item);   // before anything goes out: the server notes (on disk) which post is going out
    const texts = isTextStatus(item) ? statusTexts(item) : null;
    // parts of a long text that are out already, also from an earlier run (never sent twice)
    let textsDone = Math.max(0, Math.min(Number(item.textsSent) || 0, texts ? texts.length : 0));
    for (let attempt = 1; ; attempt++) {
      driver.resetSendClicked();
      try {
        if (texts) {
          for (; textsDone < texts.length; textsDone++) {
            driver.resetSendClicked();
            await driver.postTextOne(texts[textsDone], item.bg, texts.length > 1 ? `${item.file} (${textsDone + 1}/${texts.length})` : item.file, dryRun);
            if (texts.length > 1 && textsDone + 1 < texts.length && !dryRun) {
              const n = textsDone + 1;
              await record(() => onPart(item, n), item);
            }
          }
        } else {
          await driver.postOne(path.join(dir, item.file), item.caption, dryRun);
        }
        break;
      } catch (err) {
        // which part of a long text was going out (for "It is there": then that part is sent)
        if (texts && texts.length > 1 && err.part == null) Object.assign(err, { part: Math.min(textsDone + 1, texts.length), parts: texts.length });
        if (err.uncertain) throw err;   // recording a sent part failed
        err.item = item;
        if (driver.windowGone(err)) throw Object.assign(err, { closed: true });
        if (driver.sendClicked()) throw Object.assign(err, { uncertain: true });
        await driver.discardEditor().catch(() => {});
        // A file WhatsApp refuses is refused again; everything else is worth another try.
        if (attempt >= TRIES || /did not accept/i.test(err.message)) throw err;
        onNote({ retry: attempt + 1 });
        if (attempt === TRIES - 1) await driver.reloadWhatsApp();
        else await driver.pause(3000);
      }
    }
    onNote(null);
    await record(() => onPosted(item), item);
  }
  return { stopped: false };
}

// ---------- sending files to a chat (a contact or group) ----------
// Found by name with WhatsApp Web's own chat search; nothing is sent until the user has
// confirmed the exact chat name that search found.

// WhatsApp Web changes its markup now and then: the search field has been a text field
// and an editable div, the chat list a grid of rows; several ways are tried.
const searchBox = () => page.locator([
  '#side input[type="text"]', '#side [contenteditable="true"][role="textbox"]', '#side [contenteditable="true"]',
  'input[aria-label*="Search" i]', '[contenteditable="true"][aria-label*="Search" i]',
].join(', ')).first();
const chatList = () => page.locator('#pane-side, [aria-label="Chat list"], [role="grid"][aria-label*="chat" i]').first();

async function searchChats(name) {
  await clearDialogs();
  const box = searchBox();
  if (!(await box.isVisible().catch(() => false))) return false;
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.insertText(name);
  await page.waitForTimeout(1500);   // the results come as you type
  return true;
}

async function clearSearch() {
  const box = searchBox();
  if (await box.isVisible().catch(() => false)) {
    await box.click().catch(() => {});
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
  }
}

// The chat names in the list as shown now (newest first), once each.
async function chatTitles() {
  const list = chatList();
  if (!(await list.isVisible().catch(() => false))) return [];
  const titles = await list.evaluate(root => {
    const rows = [...root.querySelectorAll('[role="row"], [role="listitem"]')];
    const from = rows.length ? rows : [root];
    const out = [];
    for (const r of from) {
      // The chat's name: the first span with a title in the row (later ones are snippets).
      const t = r.querySelector('span[title]');
      if (t && t.getAttribute('title')) out.push(t.getAttribute('title'));
      if (!rows.length) out.push(...[...root.querySelectorAll('span[title]')].map(e => e.getAttribute('title')));
    }
    return out;
  });
  return [...new Set(titles.filter(Boolean).map(t => t.trim()))];
}

// The chats in WhatsApp's list (the most recent ones), for the dropdown.
async function listChats() {
  await clearDialogs();
  await clearSearch();
  await page.waitForTimeout(300);
  return (await chatTitles()).slice(0, 80);
}

// The chats (contacts and groups) whose name matches, as WhatsApp's search lists them.
async function findChats(name) {
  const searched = await searchChats(name);
  const titles = await chatTitles();
  if (searched) await clearSearch();
  const q = name.toLowerCase();
  const hits = titles.filter(t => t.toLowerCase().includes(q));
  return (hits.length ? hits : searched ? titles : []).slice(0, 8);
}

// Development aid: what the chat list and search look like now (nothing is clicked).
async function inspectChats() {
  return page.evaluate(() => {
    const desc = e => ({ tag: e.tagName.toLowerCase(), id: e.id || null, role: e.getAttribute('role'), label: e.getAttribute('aria-label'), placeholder: e.getAttribute('placeholder') || e.getAttribute('aria-placeholder') || e.getAttribute('data-placeholder'), editable: e.getAttribute('contenteditable') });
    return {
      side: !!document.querySelector('#side'), paneSide: !!document.querySelector('#pane-side'), main: !!document.querySelector('#main'),
      inputs: [...document.querySelectorAll('input, [contenteditable="true"]')].slice(0, 12).map(desc),
      grids: [...document.querySelectorAll('[role="grid"], [role="list"], [aria-label*="list" i]')].slice(0, 8).map(e => ({ ...desc(e), rows: e.querySelectorAll('[role="row"], [role="listitem"]').length })),
      titles: [...document.querySelectorAll('span[title]')].slice(0, 15).map(e => e.getAttribute('title')),
      buttons: [...document.querySelectorAll('[role="button"][aria-label], button[aria-label]')].slice(0, 40).map(e => e.getAttribute('aria-label')),
      header: document.querySelector('#main header') ? document.querySelector('#main header').innerText.slice(0, 120) : null,
    };
  });
}

// Opens the chat with exactly this name; refuses when the open chat's header says
// anything else, so nothing goes to the wrong person.
async function openChat(title) {
  await searchChats(title);
  const row = chatList().locator(`span[title="${title.replace(/(["\\])/g, '\\$1')}"]`).first();
  await row.waitFor({ state: 'visible', timeout: 10000 }).catch(() => { throw new Error(`No chat called "${title}" was found`); });
  await row.click();
  const header = page.locator('#main header');
  await header.waitFor({ state: 'visible', timeout: 10000 });
  // The open chat's name heads it (with "online", members or "click here for info" below).
  const shown = (await header.innerText().catch(() => '')).split('\n').map(x => x.trim()).filter(Boolean);
  if (!shown.includes(title.trim())) throw new Error(`WhatsApp opened "${shown[0] || '?'}" instead of "${title}"; nothing was sent`);
}

// One batch: the files attached together, with one caption, sent with one click.
async function sendBatch(files, asDocument, caption, dryRun) {
  await clearDialogs();
  await page.locator('#main').getByRole('button', { name: /^attach$/i }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15000 }),
    page.getByRole('menuitem', { name: asDocument ? /^document$/i : /^photos & videos$/i }).click(),
  ]);
  await chooser.setFiles(files);
  const box = page.getByRole('textbox', { name: /add a caption/i }).first();
  await box.waitFor({ state: 'visible', timeout: 60000 }).catch(() => {
    throw new Error('WhatsApp did not accept the files (too big or unsupported?)');
  });
  if (caption) {
    await box.click();
    await page.keyboard.insertText(caption.replace(/\s*\n\s*/g, ' ').trim());
  }
  const send = page.locator('[role="button"][aria-label^="Send"]').last();
  if (dryRun) {
    await send.waitFor({ state: 'visible', timeout: 10000 });
    await discardEditor();
    return;
  }
  sendClicked = true;
  await send.click();
  await box.waitFor({ state: 'detached', timeout: 120000 });
  // Uploading: the new messages show a clock until they are on WhatsApp's server.
  const start = Date.now();
  await page.waitForTimeout(1500);
  while (await page.locator('#main [data-icon="msg-time"]').count().catch(() => 0)) {
    if (Date.now() - start > SENT_MAX_MS) throw new Error(`WhatsApp was still sending after ${Math.round(SENT_MAX_MS / 60000)} minutes`);
    await page.waitForTimeout(1000);
  }
}

const chatDriver = {
  loginState,
  openChat: title => openChat(title),
  sendBatch: (files, asDocument, caption, dryRun) => sendBatch(files, asDocument, caption, dryRun),
  discardEditor: () => discardEditor(),
  sendClicked: () => sendClicked,
  resetSendClicked: () => { sendClicked = false; },
  done: () => clearSearch(),
};

// WhatsApp takes videos up to 64 MB as videos; bigger ones go as files (documents, up to
// 2 GB), so they arrive at all. Up to 30 files go out with one click.
const MEDIA_MAX_BYTES = 64 * 1024 * 1024;
const BATCH = 30;

function chatBatches(files) {
  const media = files.filter(f => !(f.type === 'video' && f.bytes > MEDIA_MAX_BYTES));
  const docs = files.filter(f => f.type === 'video' && f.bytes > MEDIA_MAX_BYTES);
  const out = [];
  for (const [list, asDocument] of [[media, false], [docs, true]]) {
    for (let i = 0; i < list.length; i += BATCH) out.push({ files: list.slice(i, i + BATCH), asDocument });
  }
  return out;
}

// files: [{ path, name, type, bytes }]. The caption goes with the first batch. A batch
// that fails before Send is not sent; after Send it is never repeated (it may be out):
// that error is `uncertain`. onBatch(n, batch) after each batch went out.
async function runSendToChat(driver, chat, files, { caption = '', dryRun = false, onBatch = () => {}, shouldStop = () => false } = {}) {
  if ((await driver.loginState()) !== 'ready') throw new Error('WhatsApp Web is not signed in');
  const batches = chatBatches(files);
  await driver.openChat(chat);
  try {
    for (let n = 0; n < batches.length; n++) {
      if (shouldStop()) return { stopped: true, sent: n };
      driver.resetSendClicked();
      try {
        await driver.sendBatch(batches[n].files.map(f => f.path), batches[n].asDocument, n === 0 ? caption : '', dryRun);
      } catch (err) {
        if (driver.sendClicked()) throw Object.assign(err, { uncertain: true, batch: n });
        await driver.discardEditor().catch(() => {});
        throw Object.assign(err, { batch: n });
      }
      await onBatch(n + 1, batches[n]);
    }
  } finally {
    await driver.done().catch(() => {});
  }
  return { stopped: false, sent: batches.length };
}

const sendToChat = (chat, files, opts) => runSendToChat(chatDriver, chat, files, opts);

// The same, in the WhatsApp window (positional arguments, as the server calls it).
function publish(items, dir, onPosted, shouldStop, dryRun = false, onNote = () => {}, onPart = async () => {}, onItem = () => {}) {
  return runPublish(whatsAppDriver, items, dir, { onPosted, shouldStop, dryRun, onNote, onPart, onItem });
}

// Development aid: opens the text status editor, reads how it is built (accessibility
// tree and the editor's HTML) and closes it again without sending anything.
async function inspectTextStatus() {
  if ((await loginState()) !== 'ready') throw new Error('WhatsApp Web is not signed in');
  const out = {};
  await clearDialogs();
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  await clearDialogs();
  await page.getByRole('button', { name: /^add status$/i }).click();
  await page.waitForTimeout(800);
  out.menu = await page.getByRole('application').or(page.locator('body')).first().ariaSnapshot().catch(e => String(e));
  out.menuItems = await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"], [role="menu"] li, [role="menu"] [role="button"]')]
    .map(n => (n.getAttribute('aria-label') || n.textContent || '').trim()).filter(Boolean));
  const textItem = page.getByRole('menuitem', { name: /^text$/i });
  if (!(await textItem.count())) { await page.keyboard.press('Escape'); out.note = 'no "Text" menu item'; return out; }
  await textItem.first().click();
  await page.waitForTimeout(1500);
  out.editor = await page.locator('body').ariaSnapshot().catch(e => String(e));
  out.html = await page.evaluate(() => {
    const ed = [...document.querySelectorAll('[contenteditable="true"]')].map(n => ({
      label: n.getAttribute('aria-label'), placeholder: n.getAttribute('aria-placeholder') || n.getAttribute('data-placeholder'),
      lexical: n.hasAttribute('data-lexical-editor'), tab: n.getAttribute('data-tab'),
    }));
    const buttons = [...document.querySelectorAll('button, [role="button"]')].filter(b => b.offsetParent).map(b => ({
      label: b.getAttribute('aria-label'), title: b.getAttribute('title'), text: (b.textContent || '').trim().slice(0, 30),
      testid: b.getAttribute('data-testid'), icon: (b.querySelector('[data-icon]') || {}).getAttribute ? b.querySelector('[data-icon]').getAttribute('data-icon') : null,
    }));
    const big = [...document.querySelectorAll('div')].filter(d => {
      const c = getComputedStyle(d).backgroundColor, r = d.getBoundingClientRect();
      return r.width > 300 && r.height > 300 && c && c !== 'rgba(0, 0, 0, 0)';
    }).map(d => ({ bg: getComputedStyle(d).backgroundColor, w: Math.round(d.getBoundingClientRect().width), h: Math.round(d.getBoundingClientRect().height), cls: d.className.slice(0, 40) })).slice(-8);
    return { editables: ed, buttons, colored: big };
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  // Escape may first ask whether to discard the draft.
  out.afterEscape = await page.locator('[role="dialog"]').first().innerText().catch(() => null);
  await clearDialogs();
  return out;
}

// Development aid: goes through a text post's statuses up to Send and closes the editor
// each time. Never sends.
async function tryTextStatus(text, bg) {
  if ((await loginState()) !== 'ready') throw new Error('WhatsApp Web is not signed in');
  const texts = statusTexts({ type: 'text', text, caption: '' });
  const out = [];
  try {
    for (let i = 0; i < texts.length; i++) {
      await postTextOne(texts[i], bg, `try ${i + 1}/${texts.length}`, true);
      out.push({ chars: texts[i].length, ok: true });
    }
  } catch (err) {
    await discardEditor();
    out.push({ error: err.message });
  }
  return { statuses: out, colors: [...knownColors], chosen: lastColor };
}

async function close() {
  if (context) await context.close().catch(() => {});
  context = null;
  page = null;
}

module.exports = { open, loginState, publish, runPublish, findChats, listChats, inspectChats, sendToChat, runSendToChat, chatBatches, close, findBrowser, inspectTextStatus, tryTextStatus, statusTexts, isTextStatus, lastDialogText: () => lastDialog };
