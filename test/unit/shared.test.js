'use strict';
// Code shared by the page and the server/publisher: text splitting and colour grading.
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitStatusText, STATUS_TEXT_MAX } = require('../../public/textsplit.js');
const Grade = require('../../public/grade.js');
const publisher = require('../../publisher.js');

test('a short text stays one status', () => {
  assert.deepEqual(splitStatusText('  Hello Bali  '), ['Hello Bali']);
  assert.deepEqual(splitStatusText(''), []);
});

test('a long text is split between paragraphs and numbered', () => {
  const para = 'Word '.repeat(100).trim();      // 499 characters
  const parts = splitStatusText(`${para}\n\n${para}`);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].endsWith(' (1/2)') && parts[1].endsWith(' (2/2)'));
  for (const p of parts) assert.ok(p.length <= STATUS_TEXT_MAX);
});

test('a very long sentence is split between words, a very long word is cut', () => {
  for (const text of ['abc '.repeat(500), 'x'.repeat(2000)]) {
    const parts = splitStatusText(text);
    assert.ok(parts.length > 1);
    for (const p of parts) assert.ok(p.length <= STATUS_TEXT_MAX, `${p.length} > ${STATUS_TEXT_MAX}`);
  }
});

test('nothing is lost when splitting', () => {
  const words = Array.from({ length: 400 }, (_, i) => `w${i}.`);
  const joined = splitStatusText(words.join(' ')).map(p => p.replace(/ \(\d+\/\d+\)$/, '')).join(' ');
  assert.deepEqual(joined.split(/\s+/), words);
});

test('cleanGrade clamps values and drops grades that change nothing', () => {
  assert.equal(Grade.cleanGrade({}), null);
  assert.equal(Grade.cleanGrade({ brightness: 0, uw: 50 }), null, 'white balance without measured gains');
  const g = Grade.cleanGrade({ brightness: 80, contrast: -3.4, uw: 40, gains: [1.5, 1, 0.2] });
  assert.equal(g.brightness, 50);
  assert.equal(g.contrast, -3);
  assert.deepEqual(g.gains, [1.5, 1, 0.4]);
});

test('a neutral grade is the identity matrix; gradeId is stable', () => {
  const neutral = { uw: 0, brightness: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0 };
  const { m, o } = Grade.gradeMatrix(neutral);
  const id = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  m.forEach((v, i) => assert.ok(Math.abs(v - id[i]) < 1e-9));
  assert.deepEqual(o, [0, 0, 0]);
  const g = Grade.cleanGrade({ warmth: 20 });
  assert.equal(Grade.gradeId(g), Grade.gradeId({ ...g }));
  assert.notEqual(Grade.gradeId(g), Grade.gradeId(Grade.cleanGrade({ warmth: 21 })));
});

test('gradeCube writes a complete .cube LUT', () => {
  const lines = Grade.gradeCube(Grade.cleanGrade({ saturation: 10 }), 5).trim().split('\n');
  assert.equal(lines[0], 'LUT_3D_SIZE 5');
  assert.equal(lines.length, 1 + 5 ** 3);
});

test('publisher: only plain text posts become text statuses', () => {
  assert.ok(publisher.isTextStatus({ type: 'text', text: 'Hi' }));
  assert.ok(!publisher.isTextStatus({ type: 'text', text: 'Day 1', intro: { day: '2026-03-09' } }), 'day intros are pictures');
  assert.ok(!publisher.isTextStatus({ type: 'image', text: 'x' }));
  assert.deepEqual(publisher.statusTexts({ type: 'text', text: 'Hello', caption: ' there ' }), ['Hello\n\nthere']);
});

test('grades: releases made with the older, shorter id still count as the same grade', () => {
  const g = Grade.cleanGrade({ warmth: 20, saturation: 5 });
  // the id as releases before 2026-11-29 stored it (djb2 only)
  const str = [g.uw, ...(g.gains || []), ...Grade.SLIDERS.map(k => g[k])].join(',');
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  const legacy = 'g' + h.toString(16);
  assert.ok(Grade.sameGrade(legacy, g));
  assert.ok(Grade.sameGrade(Grade.gradeId(g), g));
  assert.ok(!Grade.sameGrade(legacy, Grade.cleanGrade({ warmth: 21, saturation: 5 })));
  assert.ok(Grade.sameGrade('', null) && Grade.sameGrade(undefined, null));
});

test('show the journey: which videos get a lighter copy, and how', () => {
  const { needsShowCopy, showCopyArgs } = require('../../lib/video');
  assert.equal(needsShowCopy({ width: 1080, height: 1920, fps: 60, kbps: 15000 }), true, 'phone video, original format');
  assert.equal(needsShowCopy({ width: 1280, height: 720, fps: 30, kbps: 4000 }), false, 'already a Status video');
  assert.equal(needsShowCopy({ width: 720, height: 1280, fps: 60, kbps: 3000 }), true, '60 frames per second');
  assert.equal(needsShowCopy({ width: 720, height: 1280, fps: 29.97, kbps: 9000 }), true, 'high bitrate');
  const vf = a => a[a.indexOf('-vf') + 1];
  assert.equal(vf(showCopyArgs('a', 'b', { width: 1080, height: 1920, fps: 60 })), "scale='min(720,iw)':-2,fps=30");
  assert.equal(vf(showCopyArgs('a', 'b', { width: 1920, height: 1080, fps: 30 })), "scale=-2:'min(720,ih)'");
});
