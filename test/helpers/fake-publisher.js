'use strict';
// A stand-in for publisher.js in tests (WANDERPOST_FAKE_PUBLISHER): the real posting
// loop (runPublish: retries, "uncertain", recording sent posts and text parts) with a
// fake WhatsApp Web behind it. Nothing leaves the machine.
//
// What the fake does is controlled by a JSON file (WANDERPOST_FAKE_PLAN), read before
// every post, so a test can change it while publishing runs:
//   { "login": "ready",            // or "closed" / "signin"
//     "delayMs": 50,               // time per post
//     "fail": { "<label>": "before" | "after" | "refuse" | "close" },
//     "chats": ["Mum", "Travel buddies"] }   // the chats WhatsApp "finds" (send to a chat)
// <label> is the file name, or "<file> (n/m)" for part n of a long text. "before" fails
// before Send (tried again), "after" after Send (uncertain), "refuse" as a file WhatsApp
// doesn't accept, "close" as a closed window, "crash" ends the whole server process. A failure happens once, then the plan
// entry is removed. Every post that "went out" is appended to WANDERPOST_FAKE_LOG.
const fs = require('fs');
const path = require('path');
const real = require('../../publisher.js');

const planFile = process.env.WANDERPOST_FAKE_PLAN;
const logFile = process.env.WANDERPOST_FAKE_LOG;
const readPlan = () => { try { return JSON.parse(fs.readFileSync(planFile, 'utf8')); } catch { return {}; } };
const writePlan = p => fs.writeFileSync(planFile, JSON.stringify(p));
const log = line => fs.appendFileSync(logFile, line + '\n');

let opened = false;
let sendClicked = false;
let note = () => {};

async function post(label, dryRun) {
  const plan = readPlan();
  await new Promise(r => setTimeout(r, plan.delayMs ?? 50));
  const what = (plan.fail || {})[label];
  if (what) { delete plan.fail[label]; writePlan(plan); }
  if (what === 'before') throw new Error(`Fake: ${label} failed before Send`);
  if (what === 'refuse') throw new Error(`WhatsApp did not accept ${label}`);
  if (what === 'close') throw new Error('Target page, context or browser has been closed');
  if (what === 'crash') process.exit(13);   // the app dies while the post is going out
  if (dryRun) return;
  sendClicked = true;
  if (what === 'after') throw new Error(`Fake: no confirmation for ${label}`);
  log(label);
}

const driver = {
  loginState: async () => (opened ? readPlan().login || 'ready' : 'closed'),
  postOne: (file, caption, dryRun) => post(path.basename(file), dryRun),
  postTextOne: (text, bg, label, dryRun) => post(label, dryRun),
  discardEditor: async () => {},
  reloadWhatsApp: async () => {},
  pause: async () => {},
  windowGone: err => /has been closed/.test(err.message || ''),
  sendClicked: () => sendClicked,
  resetSendClicked: () => { sendClicked = false; },
  setNote: fn => { note = fn; },
};

// Sending to a chat: the chats of the plan; every batch that "went out" is logged as
// "chat <name>: media|document <file>, <file>".
let openChatTitle = null;
const chatsOf = () => readPlan().chats || ['Mum', 'Travel buddies', 'Diving club'];
const chatDriver = {
  loginState: driver.loginState,
  openChat: async title => {
    if (!chatsOf().includes(title)) throw new Error(`No chat called "${title}" was found`);
    openChatTitle = title;
  },
  sendBatch: async (files, asDocument, caption, dryRun) => {
    const label = `chat ${openChatTitle}: ${asDocument ? 'document' : 'media'} ${files.map(f => path.basename(f)).join(', ')}${caption ? ` | ${caption}` : ''}`;
    const plan = readPlan();
    await new Promise(r => setTimeout(r, plan.delayMs ?? 50));
    const what = (plan.fail || {}).chat;
    if (what) { delete plan.fail.chat; writePlan(plan); }
    if (what === 'before') throw new Error('Fake: the batch failed before Send');
    if (dryRun) return;
    sendClicked = true;
    if (what === 'after') throw new Error('Fake: no confirmation for the batch');
    log(label);
  },
  discardEditor: async () => {},
  sendClicked: () => sendClicked,
  resetSendClicked: () => { sendClicked = false; },
  done: async () => { openChatTitle = null; },
};

module.exports = {
  findChats: async name => chatsOf().filter(c => c.toLowerCase().includes(String(name).toLowerCase())),
  listChats: async () => chatsOf(),
  inspectChats: async () => ({ fake: true }),
  sendToChat: (chat, files, opts) => real.runSendToChat(chatDriver, chat, files, opts),
  chatBatches: real.chatBatches,
  open: async () => { opened = true; },
  close: async () => { opened = false; },
  loginState: () => driver.loginState(),
  findBrowser: () => 'fake-chrome',
  lastDialogText: () => null,
  inspectTextStatus: async () => ({ fake: true }),
  tryTextStatus: async () => ({ fake: true }),
  publish: (items, dir, onPosted, shouldStop, dryRun = false, onNote = () => {}, onPart = async () => {}, onItem = () => {}) =>
    real.runPublish(driver, items, dir, { onPosted, shouldStop, dryRun, onNote, onPart, onItem }),
  runPublish: real.runPublish,
  statusTexts: real.statusTexts,
  isTextStatus: real.isTextStatus,
  driver,
  note: () => note,
};
