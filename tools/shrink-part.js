// Renders the videos of one release part again that are over the size limit, from the
// original scene, exactly as Wanderpost renders them (speed, turn, crop, colours, 720p,
// 30 fps; see renderStatusVideo in server.js). Replaced files are backed up first.
//
// Usage: node tools/shrink-part.js "<release part folder>" "<backup folder>" [maxMB]
//   maxMB: the size limit in MB (1 MB = 1,000,000 bytes); default: the part's own limit.
//
// The originals are taken from the journey folder written in the part's release.json
// (sourceFolder). Only posts that are not sent yet are changed. Close Wanderpost first.
'use strict';
const fs = require('fs');
const path = require('path');
const { renderStatusVideo, partFileName, DEFAULT_LIMITS, MB_BYTES, tool } = require('../server.js');

async function main() {
  const [partDir, backupDir, maxMB] = process.argv.slice(2);
  if (!partDir || !backupDir) {
    console.error('Usage: node tools/shrink-part.js "<release part folder>" "<backup folder>" [maxMB]');
    process.exit(2);
  }
  if (!tool('ffmpeg')) throw new Error('ffmpeg was not found (install it with: winget install Gyan.FFmpeg)');
  const mf = path.join(partDir, 'release.json');
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  if (!m.sourceFolder || !fs.existsSync(m.sourceFolder)) throw new Error(`The journey folder of this part is not there: ${m.sourceFolder}`);
  const limits = { ...DEFAULT_LIMITS, ...(m.limits || {}), ...(maxMB ? { maxVideoMB: Number(maxMB) } : {}) };
  const limit = limits.maxVideoMB * MB_BYTES;
  fs.mkdirSync(backupDir, { recursive: true });
  let changed = 0;
  for (const it of m.items) {
    if (it.type !== 'video' || it.sentAt || !(it.size > limit)) continue;
    if (!it.source || !(it.end > it.start)) { console.log(`${it.file}: no scene in release.json, skipped`); continue; }
    const name = partFileName(it.file);
    const out = path.join(partDir, name);
    fs.copyFileSync(out, path.join(backupDir, name));
    // rendered into a temporary file and renamed over the old one when complete
    const { size, kbps } = await renderStatusVideo(path.join(m.sourceFolder, it.source), { start: it.start, end: it.end, speed: it.speed || 1 }, out, limits);
    console.log(`${name}: ${(it.size / 1e6).toFixed(1)} MB -> ${(size / 1e6).toFixed(1)} MB (${kbps} kbit/s)`);
    it.size = size;
    changed++;
  }
  if (!changed) { console.log('Nothing to do: every video not sent yet is within the limit.'); return; }
  // Run this while Wanderpost is closed: the app and this script would both write release.json.
  const tmp = `${mf}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(m, null, 2));
  fs.renameSync(tmp, mf);
  console.log(`release.json updated (${changed} video${changed === 1 ? '' : 's'}). Backups: ${backupDir}`);
}

main().catch(err => { console.error(err.message || err); process.exit(1); });
