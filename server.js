'use strict';
// Wanderpost: a small local server for travel releases on WhatsApp Status. Each journey
// is one folder of photos and videos; in the browser you pick photos and cut video
// scenes for a release, arrange the posts, and the server makes the files (within
// WhatsApp's limits) and publishes them via WhatsApp Web (publisher.js). Uses Node's
// built-in modules, ffmpeg, and playwright-core for publishing. Building blocks live in
// lib/ (dates, files, video settings, platform, log); this file holds the state, the
// API routes and the jobs (see docs/ARCHITECTURE.md).

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { logOnce, logUnlessMissing } = require('./lib/log');
const { renameRetry, writeFileAtomic, writeJsonAtomic, withLock } = require('./lib/files');
const { stamp, stampFromDate, localStampAt, parseIso6709, validGeo, dateFromName } = require('./lib/dates');
const { needsShowCopy, showCopyArgs, MB_BYTES, DEFAULT_LIMITS, MIN_PIECE_SECONDS, TURN_FILTER, cleanSpeed, shortSideFor, videoBitrateK, videoPieces, statusVideoFilter, statusVideoArgs } = require('./lib/video');
const { IS_WINDOWS, reveal, run, tool, pickFolderScript, toTrash } = require('./lib/platform');
// Tests replace WhatsApp Web with a fake (test/helpers/fake-publisher.js) that runs the
// same posting loop; normal starts always use the real publisher.
const publisher = require(process.env.WANDERPOST_FAKE_PUBLISHER ? path.resolve(process.env.WANDERPOST_FAKE_PUBLISHER) : './publisher');

const APP_DIR = __dirname;
const PUBLIC_DIR = path.join(APP_DIR, 'public');
// Where the app keeps its own data (settings, place cache, map images): the app folder.
// Tests point WANDERPOST_HOME to a temporary folder, so they never touch real settings.
const HOME_DIR = process.env.WANDERPOST_HOME ? path.resolve(process.env.WANDERPOST_HOME) : APP_DIR;
const SETTINGS_FILE = path.join(HOME_DIR, 'settings.json');
try { fs.mkdirSync(HOME_DIR, { recursive: true }); } catch { /* reported when saving */ }
// The WhatsApp Web sign-in. Next to the settings, so an instance with its own
// WANDERPOST_HOME (development) is never signed in as the real account.
const WHATSAPP_PROFILE = path.join(HOME_DIR, 'whatsapp-profile');
// Thumbnails, playable previews and colour LUTs: a cache in the temp folder (see cleanCache).
const PREVIEW_DIR = path.join(os.tmpdir(), 'wanderpost-previews');
const EXPORT_DIR_NAME = 'WhatsApp';
const FAVORITES_FILE = '_favorites.json';
const LOVED_FILE = '_loved.json'; // ♥ favorites (photos and videos), separate from picks
const EXPORTED_FILE = '_exported.json'; // { scenes: { "file.mp4": { at, dest } } }: sent scenes already exported in original quality
const CROPS_FILE = '_crops.json'; // { crops: { "name.jpg": { x, y, w, h } } }: fractions of the picture as shown (after turning)
const GRADES_FILE = '_grades.json'; // { grades: { "name.jpg": { uw, gains, brightness, ... } } }, see public/grade.js
const THUMBS_FILE = '_thumbs.json'; // { thumbs: { "clip.mp4": 12.3 } }: the frame shown as a video's thumbnail
const ROTATIONS_FILE = '_rotations.json'; // { rotations: { "name.jpg": 90 } }, clockwise degrees
const CUTS_SUFFIX = '.cuts.json';
const POSTS_FILE = '_posts.json';
const FIRST_PORT = Number(process.env.WANDERPOST_PORT) || 4870;

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.3gp': 'video/3gpp',
};

let currentFolder = null;

// ---------- settings ----------

// settings.json is kept in memory and read again only when the file changed on disk
// (someone edited it by hand). If it can't be read, the app keeps working without
// saving, so an unreadable file is never replaced by an empty one: it stays as it is,
// with a copy next to it, and the page says so.
let settingsCache = null, settingsMtime = 0, settingsProblem = null;

function loadSettings() {
  let st = null;
  try { st = fs.statSync(SETTINGS_FILE); } catch { /* no file yet */ }
  if (!st) { settingsProblem = null; settingsCache = settingsCache && !settingsMtime ? settingsCache : {}; settingsMtime = 0; return structuredClone(settingsCache); }
  if (!settingsCache || st.mtimeMs !== settingsMtime) {
    try {
      const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8').replace(/^\ufeff/, ''));  // Notepad may add a BOM
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a JSON object');
      settingsCache = data;
      settingsProblem = null;
    } catch (err) {
      if (!settingsProblem) {
        const copy = `${SETTINGS_FILE}.unreadable-${Date.now()}`;
        try { fs.copyFileSync(SETTINGS_FILE, copy); } catch { /* the copy is a courtesy */ }
        settingsProblem = `settings.json can't be read (${err.message}). Nothing is saved until it is fixed; a copy is in ${path.basename(copy)}.`;
        console.error(`[wanderpost] ${settingsProblem}`);
      }
      settingsCache = settingsCache || {};
    }
    settingsMtime = st.mtimeMs;
  }
  return structuredClone(settingsCache);
}

function saveSettings(patch) {
  writeSettings({ ...loadSettings(), ...patch });
}

// Writes the whole settings (also for taking a key away), never over an unreadable file.
function writeSettings(next) {
  loadSettings();
  if (settingsProblem) { logOnce('settings not saved', new Error(settingsProblem)); return; }
  try {
    fs.mkdirSync(HOME_DIR, { recursive: true });
    const tmp = `${SETTINGS_FILE}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, SETTINGS_FILE); break; } catch (err) {
        if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) { try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ } throw err; }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30 * (i + 1));
      }
    }
    settingsCache = next;
    settingsMtime = fs.statSync(SETTINGS_FILE).mtimeMs;
  } catch (err) {
    logOnce('settings not saved', err);
  }
}

// Per-folder view state (collapsed days, last selected file), kept in the app's
// settings so the photo folders stay free of extra files. Windows paths ignore case.
function folderView(folder) {
  const v = (loadSettings().folders || {})[folder.toLowerCase()] || {};
  return {
    collapsed: Array.isArray(v.collapsed) ? v.collapsed.filter(k => typeof k === 'string') : [],
    lastFile: typeof v.lastFile === 'string' ? v.lastFile : null,
  };
}

function saveFolderView(folder, patch) {
  const folders = loadSettings().folders || {};
  folders[folder.toLowerCase()] = { ...folderView(folder), ...patch };
  saveSettings({ folders });
}

// ---------- ffmpeg / ffprobe ----------








// ---------- dates ----------





// Capture date and GPS position from a JPEG's EXIF: { date, geo: { lat, lon } }.
async function readExif(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(256 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return parseJpegExif(buf.subarray(0, bytesRead));
  } catch (err) {
    return {};
  } finally {
    await fh.close();
  }
}

function parseJpegExif(b) {
  if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8) return {};
  let off = 2;
  while (off + 4 <= b.length) {
    if (b[off] !== 0xFF) return {};
    const marker = b[off + 1];
    if (marker === 0xD9 || marker === 0xDA) return {};
    const len = b.readUInt16BE(off + 2);
    if (marker === 0xE1 && b.toString('latin1', off + 4, off + 10) === 'Exif\0\0') {
      return parseTiff(b.subarray(off + 10, Math.min(b.length, off + 2 + len)));
    }
    off += 2 + len;
  }
  return {};
}


function parseTiff(t) {
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = o => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = o => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const readIfd = o => {
    const tags = {};
    if (o + 2 > t.length) return tags;
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      if (e + 12 > t.length) break;
      tags[u16(e)] = { type: u16(e + 2), count: u32(e + 4), valOff: e + 8 };
    }
    return tags;
  };
  const str = tag => {
    if (!tag || tag.type !== 2) return null;
    const ptr = tag.count > 4 ? u32(tag.valOff) : tag.valOff;
    if (ptr + tag.count > t.length) return null;
    return t.toString('latin1', ptr, ptr + tag.count).replace(/\0[\s\S]*$/, '');
  };
  const ifd0 = readIfd(u32(4));
  let s = null;
  if (ifd0[0x8769]) {
    const exif = readIfd(u32(ifd0[0x8769].valOff));
    s = str(exif[0x9003]) || str(exif[0x9004]); // DateTimeOriginal, DateTimeDigitized
  }
  s = s || str(ifd0[0x0132]); // DateTime
  const m = s && /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s);
  const date = m ? stamp(...m.slice(1)) : null;

  // GPS IFD: 1/3 = N/S and E/W reference, 2/4 = degrees, minutes, seconds as rationals.
  let geo = null;
  if (ifd0[0x8825]) {
    try {
      const g = readIfd(u32(ifd0[0x8825].valOff));
      const dms = tag => {
        if (!tag || tag.type !== 5 || tag.count < 3) return NaN;
        const p = u32(tag.valOff);
        const r = k => u32(p + k * 8) / u32(p + k * 8 + 4);
        return r(0) + r(1) / 60 + r(2) / 3600;
      };
      const ref = tag => (tag ? t.toString('latin1', tag.valOff, tag.valOff + 1) : '');
      geo = validGeo((ref(g[1]) === 'S' ? -1 : 1) * dms(g[2]), (ref(g[3]) === 'W' ? -1 : 1) * dms(g[4]));
    } catch { /* broken GPS block */ }
  }
  return { date, geo };
}


async function readVideoInfo(file) {
  const ffprobe = tool('ffprobe');
  if (!ffprobe) return {};
  try {
    const out = await run(ffprobe, ['-v', 'error', '-show_entries',
      'format=duration:format_tags:stream=codec_type,codec_name', '-of', 'json', file]);
    const probe = JSON.parse(out);
    const fmt = probe.format || {};
    const streams = probe.streams || [];
    const first = type => (streams.find(s => s.codec_type === type) || {}).codec_name || null;
    const codec = first('video');
    const audioCodec = first('audio');
    const tags = {};
    for (const [k, v] of Object.entries(fmt.tags || {})) tags[k.toLowerCase()] = v;
    let date = null;
    // iPhones store the local capture time with its offset; take it as is.
    const apple = tags['com.apple.quicktime.creationdate'];
    const am = apple && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(apple);
    if (am) date = stamp(...am.slice(1));
    const geo = parseIso6709(tags.location || tags['location-eng'] || tags['com.apple.quicktime.location.iso6709']);
    // Other cameras store UTC: shown in the time zone of the place where the video was
    // taken (from its GPS), else in the PC's time zone.
    if (!date && tags.creation_time) date = localStampAt(new Date(tags.creation_time), geo);
    return { date, duration: parseFloat(fmt.duration) || null, codec, audioCodec, geo };
  } catch (err) {
    return {};
  }
}


// What was read from each file (date, place, length …), by path, size and change time.
// Kept on disk too, so a restart doesn't run ffprobe on every video again (TD-26).
const META_CACHE_FILE = path.join(PREVIEW_DIR, 'meta-cache.json');
const META_CACHE_VERSION = 2;   // 2: video times in the time zone of the place
const metaCache = new Map();
let metaSaveTimer = null;
try {
  const saved = JSON.parse(fs.readFileSync(META_CACHE_FILE, 'utf8'));
  if (saved.version === META_CACHE_VERSION) for (const [k, v] of Object.entries(saved.entries || {})) metaCache.set(k, v);
} catch (err) { logUnlessMissing('meta cache', err); }

function saveMetaCacheSoon() {
  clearTimeout(metaSaveTimer);
  metaSaveTimer = setTimeout(() => {
    const entries = Object.fromEntries([...metaCache].slice(-20000));
    fsp.mkdir(PREVIEW_DIR, { recursive: true })
      .then(() => writeJsonAtomic(META_CACHE_FILE, { version: META_CACHE_VERSION, entries }))
      .catch(err => logOnce('meta cache not saved', err));
  }, 2000);
  if (metaSaveTimer.unref) metaSaveTimer.unref();
}

// The cache in the temp folder: files not used for 30 days go, and the oldest go
// while it is bigger than 5 GB (previews of long videos are large).
async function cleanCache() {
  const MAX_AGE = 30 * 864e5, MAX_BYTES = 5e9;
  // the cache folder of the app's first name
  await fsp.rm(path.join(os.tmpdir(), 'media-picker-previews'), { recursive: true, force: true }).catch(() => {});
  const files = [];
  for (const name of await fsp.readdir(PREVIEW_DIR).catch(() => [])) {
    if (name === path.basename(META_CACHE_FILE)) continue;
    const file = path.join(PREVIEW_DIR, name);
    const st = await fsp.stat(file).catch(() => null);
    if (st && st.isFile()) files.push({ file, size: st.size, used: Math.max(st.atimeMs, st.mtimeMs) });
  }
  files.sort((a, b) => a.used - b.used);
  let total = files.reduce((t, f) => t + f.size, 0);
  for (const f of files) {
    if (Date.now() - f.used < MAX_AGE && total <= MAX_BYTES) break;
    await fsp.rm(f.file, { force: true }).catch(() => {});
    total -= f.size;
  }
}

async function getMeta(file, type, st) {
  const key = `${file}|${st.size}|${st.mtimeMs}`;
  if (metaCache.has(key)) return metaCache.get(key);
  let date = null, dateSource = null, duration = null, codec = null, audioCodec = null, geo = null;
  const ext = path.extname(file).toLowerCase();
  if (type === 'image' && (ext === '.jpg' || ext === '.jpeg')) {
    const exif = await readExif(file);
    date = exif.date || null;
    geo = exif.geo || null;
  } else if (type === 'video') {
    const info = await readVideoInfo(file);
    date = info.date || null;
    duration = info.duration || null;
    codec = info.codec || null;
    audioCodec = info.audioCodec || null;
    geo = info.geo || null;
  }
  if (date) dateSource = 'capture';
  if (!date && (date = dateFromName(path.basename(file)))) dateSource = 'name';
  if (!date && (date = stampFromDate(st.mtime))) dateSource = 'file';
  const meta = { date, dateSource, duration, codec, audioCodec, geo };
  metaCache.set(key, meta);
  if (type === 'video') saveMetaCacheSoon();
  return meta;
}

// ---------- marks (favorites and scenes) ----------





async function readFavorites(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, FAVORITES_FILE), 'utf8'));
    return new Set(Array.isArray(j.favorites) ? j.favorites : []);
  } catch (err) {
    logUnlessMissing('readFavorites', err);
    return new Set();
  }
}

async function readLoved(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, LOVED_FILE), 'utf8'));
    return new Set(Array.isArray(j.loved) ? j.loved : []);
  } catch (err) {
    logUnlessMissing('readLoved', err);
    return new Set();
  }
}

const setLoved = (...a) => withLock(path.join(a[0], LOVED_FILE), () => setLovedNow(...a));
async function setLovedNow(folder, name, value) {
  await assertReadable(path.join(folder, LOVED_FILE));
  const loved = await readLoved(folder);
  if (value) loved.add(name); else loved.delete(name);
  const file = path.join(folder, LOVED_FILE);
  if (loved.size === 0) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, { version: 1, loved: [...loved].sort() });
}

const setFavorite = (...a) => withLock(path.join(a[0], FAVORITES_FILE), () => setFavoriteNow(...a));
async function setFavoriteNow(folder, name, value) {
  await assertReadable(path.join(folder, FAVORITES_FILE));
  const favs = await readFavorites(folder);
  if (value) favs.add(name); else favs.delete(name);
  const file = path.join(folder, FAVORITES_FILE);
  if (favs.size === 0) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, { version: 1, favorites: [...favs].sort() });
}

// Turned files: 90, 180 or 270 degrees clockwise. The originals stay untouched; the
// page shows them turned and the release files (photos and video clips) are made turned.
async function readRotations(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, ROTATIONS_FILE), 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(j.rotations || {})) if ([90, 180, 270].includes(v)) out[k] = v;
    return out;
  } catch (err) {
    logUnlessMissing('readRotations', err);
    return {};
  }
}

const setRotation = (...a) => withLock(path.join(a[0], ROTATIONS_FILE), () => setRotationNow(...a));
async function setRotationNow(folder, name, deg) {
  await assertReadable(path.join(folder, ROTATIONS_FILE));
  const rot = await readRotations(folder);
  const d = ((Math.round(Number(deg) / 90) * 90) % 360 + 360) % 360;
  if (d) rot[name] = d; else delete rot[name];
  const file = path.join(folder, ROTATIONS_FILE);
  if (!Object.keys(rot).length) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, { version: 1, rotations: Object.fromEntries(Object.entries(rot).sort()) });
  return d;
}

// Crops: the part of the picture that is kept, as fractions of the picture as it is
// shown (after turning). The originals stay untouched; release files are made cropped.
function cleanCrop(c) {
  if (!c || typeof c !== 'object') return null;
  const r = v => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 10000) / 10000;
  const out = { x: r(c.x), y: r(c.y), w: r(c.w), h: r(c.h) };
  // inside the picture, rounded again (1 - 0.8 is 0.19999999999999996 in floating point)
  out.w = Math.round(Math.min(out.w, 1 - out.x) * 10000) / 10000;
  out.h = Math.round(Math.min(out.h, 1 - out.y) * 10000) / 10000;
  if (out.w < 0.02 || out.h < 0.02) return null;
  if (out.x < 0.001 && out.y < 0.001 && out.w > 0.999 && out.h > 0.999) return null; // the whole picture
  return out;
}

async function readCrops(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, CROPS_FILE), 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(j.crops || {})) { const c = cleanCrop(v); if (c) out[k] = c; }
    return out;
  } catch (err) {
    logUnlessMissing('readCrops', err);
    return {};
  }
}

const setCrop = (...a) => withLock(path.join(a[0], CROPS_FILE), () => setCropNow(...a));
async function setCropNow(folder, name, crop) {
  await assertReadable(path.join(folder, CROPS_FILE));
  const all = await readCrops(folder);
  const c = cleanCrop(crop);
  if (c) all[name] = c; else delete all[name];
  const file = path.join(folder, CROPS_FILE);
  if (!Object.keys(all).length) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, { version: 1, crops: Object.fromEntries(Object.entries(all).sort()) });
  return c;
}

// Colour grades (public/grade.js): the originals stay untouched; the page shows them
// graded and the release files (photos and video clips) are made graded.
const Grade = require('./public/grade.js');

async function readGrades(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, GRADES_FILE), 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(j.grades || {})) { const g = Grade.cleanGrade(v); if (g) out[k] = g; }
    return out;
  } catch (err) {
    logUnlessMissing('readGrades', err);
    return {};
  }
}

const setGrade = (...a) => withLock(path.join(a[0], GRADES_FILE), () => setGradeNow(...a));
async function setGradeNow(folder, name, grade) {
  await assertReadable(path.join(folder, GRADES_FILE));
  const all = await readGrades(folder);
  const g = Grade.cleanGrade(grade);
  if (g) all[name] = g; else delete all[name];
  const file = path.join(folder, GRADES_FILE);
  if (!Object.keys(all).length) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, { version: 1, grades: Object.fromEntries(Object.entries(all).sort()) });
  return g;
}

// The grade as a 3D LUT file for ffmpeg, in the preview folder. Only its bare name
// goes into the filter (ffmpeg then runs in that folder): Windows paths with their
// colons and backslashes would need escaping there.
async function gradeLutFile(grade) {
  await fsp.mkdir(PREVIEW_DIR, { recursive: true });
  const name = `grade-${Grade.gradeId(grade)}.cube`;
  const file = path.join(PREVIEW_DIR, name);
  if (!fs.existsSync(file)) await writeFileAtomic(file, Grade.gradeCube(grade));
  return name;
}

// A video's thumbnail in the gallery: the frame at this second (chosen with T), else at 1 s.
async function readThumbTimes(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, THUMBS_FILE), 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(j.thumbs || {})) if (Number.isFinite(v) && v >= 0) out[k] = v;
    return out;
  } catch (err) {
    logUnlessMissing('readThumbTimes', err);
    return {};
  }
}

const setThumbTime = (...a) => withLock(path.join(a[0], THUMBS_FILE), () => setThumbTimeNow(...a));
async function setThumbTimeNow(folder, name, t) {
  await assertReadable(path.join(folder, THUMBS_FILE));
  const all = await readThumbTimes(folder);
  const v = Number.isFinite(t) && t >= 0 ? Math.round(t * 10) / 10 : null;
  if (v == null) delete all[name]; else all[name] = v;
  const file = path.join(folder, THUMBS_FILE);
  if (!Object.keys(all).length) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, { version: 1, thumbs: Object.fromEntries(Object.entries(all).sort()) });
  return v;
}

async function readScenes(videoFile) {
  try {
    const j = JSON.parse(await fsp.readFile(videoFile + CUTS_SUFFIX, 'utf8'));
    return (Array.isArray(j.scenes) ? j.scenes : [])
      .filter(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
      .map(s => (cleanSpeed(s.speed) < 1 ? { start: s.start, end: s.end, speed: cleanSpeed(s.speed) } : { start: s.start, end: s.end }));
  } catch (err) {
    logUnlessMissing('readScenes', err);
    return [];
  }
}


const writeScenes = (videoFile, scenes) => withLock(videoFile + CUTS_SUFFIX, () => writeScenesNow(videoFile, scenes));
async function writeScenesNow(videoFile, scenes) {
  await assertReadable(videoFile + CUTS_SUFFIX);
  const clean = scenes
    .map(s => {
      const sc = { start: Math.round(+s.start * 1000) / 1000, end: Math.round(+s.end * 1000) / 1000 };
      if (cleanSpeed(s.speed) < 1) sc.speed = cleanSpeed(s.speed);
      return sc;
    })
    .filter(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  if (clean.length === 0) await fsp.rm(videoFile + CUTS_SUFFIX, { force: true });
  else await writeJsonAtomic(videoFile + CUTS_SUFFIX, { version: 1, video: path.basename(videoFile), scenes: clean });
  return clean;
}

// ---------- scanning ----------

function mediaType(name) {
  const ext = path.extname(name).toLowerCase();
  return IMAGE_EXT.has(ext) ? 'image' : VIDEO_EXT.has(ext) ? 'video' : null;
}

async function pool(tasks, limit) {
  let i = 0;
  const worker = async () => { while (i < tasks.length) await tasks[i++](); };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}

async function scanFolder(folder) {
  const entries = await fsp.readdir(folder, { withFileTypes: true });
  const favs = await readFavorites(folder);
  const rots = await readRotations(folder);
  const loved = await readLoved(folder);
  const thumbTimes = await readThumbTimes(folder);
  const grades = await readGrades(folder);
  const crops = await readCrops(folder);
  const items = [];
  const tasks = entries
    .filter(e => e.isFile() && mediaType(e.name))
    .map(e => async () => {
      const full = path.join(folder, e.name);
      const type = mediaType(e.name);
      try {
        const st = await fsp.stat(full);
        const item = { name: e.name, type, size: st.size, ...(await getMeta(full, type, st)) };
        item.rotate = rots[e.name] || 0;
        item.loved = loved.has(e.name);
        if (grades[e.name]) item.grade = grades[e.name];
        if (crops[e.name]) item.crop = crops[e.name];
        if (type === 'image') item.favorite = favs.has(e.name);
        else { item.scenes = await readScenes(full); if (thumbTimes[e.name] != null) item.thumbT = thumbTimes[e.name]; }
        items.push(item);
      } catch { /* file vanished or unreadable */ }
    });
  await pool(tasks, 6);
  return items;
}

// ---------- previews for videos the browser cannot play ----------

const previewJobs = new Map();

async function makePreview(file) {
  const st = await fsp.stat(file);
  const hash = crypto.createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
  const out = path.join(PREVIEW_DIR, hash + '.mp4');
  if (fs.existsSync(out)) return out;
  if (previewJobs.has(out)) return previewJobs.get(out);
  const ffmpeg = tool('ffmpeg');
  if (!ffmpeg) throw new Error('ffmpeg is not installed');
  const job = (async () => {
    await fsp.mkdir(PREVIEW_DIR, { recursive: true });
    const tmp = out + '.part.mp4';
    await run(ffmpeg, ['-y', '-v', 'error', '-i', file, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', "scale=-2:'min(720,ih)'", '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', tmp]);
    await fsp.rename(tmp, out);
    return out;
  })();
  previewJobs.set(out, job);
  try { return await job; } finally { previewJobs.delete(out); }
}

// ---------- Show the journey: a lighter copy of a heavy video ----------
// Made once and kept with the previews; one at a time, so the copy of the next video
// (asked for ahead) doesn't slow down the one playing. Light videos play as they are.
const showCopyJobs = new Map();
let showCopyQueue = Promise.resolve();

async function showVideo(file) {
  const st = await fsp.stat(file);
  const hash = crypto.createHash('sha1').update(`show|${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
  const out = path.join(PREVIEW_DIR, `show-${hash}.mp4`);
  const light = path.join(PREVIEW_DIR, `show-${hash}.light`);
  if (fs.existsSync(out)) return out;
  if (fs.existsSync(light)) return file;
  if (showCopyJobs.has(out)) return showCopyJobs.get(out);
  const ffmpeg = tool('ffmpeg'), ffprobe = tool('ffprobe');
  if (!ffmpeg || !ffprobe) return file;
  const job = showCopyQueue.then(async () => {
    const j = JSON.parse(await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,avg_frame_rate:stream_side_data=rotation:format=bit_rate', '-of', 'json', file]));
    const s = (j.streams || [])[0] || {};
    const rot = Math.abs(Number(((s.side_data_list || [])[0] || {}).rotation) || 0);
    const [a, b] = String(s.avg_frame_rate || '').split('/').map(Number);
    const info = {
      width: rot === 90 || rot === 270 ? s.height : s.width,
      height: rot === 90 || rot === 270 ? s.width : s.height,
      fps: a && b ? a / b : 0,
      kbps: (Number((j.format || {}).bit_rate) || 0) / 1000,
    };
    await fsp.mkdir(PREVIEW_DIR, { recursive: true });
    if (!needsShowCopy(info)) { await fsp.writeFile(light, ''); return file; }
    const tmp = out + '.part.mp4';
    await run(ffmpeg, showCopyArgs(file, tmp, info));
    await fsp.rename(tmp, out);
    return out;
  });
  showCopyQueue = job.catch(() => {});
  showCopyJobs.set(out, job);
  try { return await job; } catch (err) { logOnce('show copy not made', err); return file; } finally { showCopyJobs.delete(out); }
}

// One frame of a video as a small JPEG, for the posts gallery. Cached like previews.
const thumbJobs = new Map();

// Thumbnails are made a few at a time, so opening a big folder doesn't start
// hundreds of ffmpeg processes at once.
let thumbsRunning = 0;
const thumbQueue = [];
async function thumbSlot(fn) {
  if (thumbsRunning >= 4) await new Promise(r => thumbQueue.push(r));
  thumbsRunning++;
  try { return await fn(); } finally {
    thumbsRunning--;
    const next = thumbQueue.shift();
    if (next) next();
  }
}

// A small JPEG for the gallery: a video frame at t seconds, or a photo scaled down.
async function makeThumb(file, t) {
  const st = await fsp.stat(file);
  const at = Math.max(0, Math.round((Number(t) || 0) * 10) / 10);
  const hash = crypto.createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}|${at}`).digest('hex').slice(0, 16);
  const out = path.join(PREVIEW_DIR, `thumb-${hash}.jpg`);
  if (fs.existsSync(out)) return out;
  if (thumbJobs.has(out)) return thumbJobs.get(out);
  const ffmpeg = tool('ffmpeg');
  if (!ffmpeg) throw new Error('ffmpeg is not installed');
  const job = thumbSlot(async () => {
    await fsp.mkdir(PREVIEW_DIR, { recursive: true });
    const tmp = out + '.part.jpg';
    const frame = seek => run(ffmpeg, ['-y', '-v', 'error', ...seek, '-i', file, '-frames:v', '1',
      '-vf', "scale=-2:'min(480,ih)'", '-q:v', '4', tmp]);
    // A video shorter than the requested moment (e.g. a 0.3 s clip) gets its first frame.
    if (mediaType(file) === 'video' && at > 0) await frame(['-ss', String(at)]).catch(() => {});
    if (!fs.existsSync(tmp)) await frame([]);
    await fsp.rename(tmp, out);
    return out;
  });
  thumbJobs.set(out, job);
  try { return await job; } finally { thumbJobs.delete(out); }
}

// ---------- animal identification ----------
// "What animal is this?" for a photo or a video frame, answered by an AI vision model
// the user has a key for (Claude, Gemini or OpenAI; settings.json, entered on the page).
// Only runs when asked from the page. Sent: one scaled-down picture and, if known, the
// place name. Answers are kept in _species.json in the journey's folder, so each
// picture is asked about only once. Names come back in English and German.

const SPECIES_FILE = '_species.json';
const AI_PROVIDERS = {
  anthropic: { label: 'Claude (Anthropic)', model: 'claude-sonnet-5-5', keyRe: /^sk-ant-[A-Za-z0-9_-]{20,200}$/ },
  gemini: { label: 'Gemini (Google)', model: 'gemini-3.8-flash', keyRe: /^[A-Za-z0-9_-]{30,80}$/ },
  openai: { label: 'OpenAI', model: 'gpt-5.6-terra', keyRe: /^sk-[A-Za-z0-9_-]{20,200}$/ },
};
const ANIMAL_GROUPS = ['fish', 'shark', 'ray', 'turtle', 'mammal', 'octopus', 'crustacean', 'snail', 'jellyfish', 'coral', 'starfish', 'eel', 'bird', 'reptile', 'other'];

function aiConfig() {
  const s = loadSettings();
  const provider = AI_PROVIDERS[s.aiProvider] ? s.aiProvider : null;
  if (!provider || !s.aiKey) return null;
  return { provider, key: s.aiKey, model: s.aiModel || AI_PROVIDERS[provider].model };
}

// The picture to send: longest side at most 1568 px, turned like the file is shown.
async function analysisImage(file, t) {
  const ffmpeg = tool('ffmpeg');
  const isVideo = mediaType(file) === 'video';
  if (!ffmpeg) {
    const st = await fsp.stat(file);
    const mime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(file).toLowerCase()];
    if (isVideo || !mime || st.size > 3.5 * MB_BYTES) throw new Error('ffmpeg is needed to prepare this file for identification');
    return { mime, data: (await fsp.readFile(file)).toString('base64') };
  }
  const rotate = (await readRotations(path.dirname(file)))[path.basename(file)] || 0;
  await fsp.mkdir(PREVIEW_DIR, { recursive: true });
  const tmp = path.join(PREVIEW_DIR, `identify-${crypto.randomBytes(6).toString('hex')}.jpg`);
  const vf = `${TURN_FILTER[rotate] || ''}scale='min(1568,iw)':'min(1568,ih)':force_original_aspect_ratio=decrease`;
  const frame = seek => run(ffmpeg, ['-y', '-v', 'error', ...seek, '-i', file, '-frames:v', '1', '-vf', vf, '-q:v', '3', tmp]);
  try {
    if (isVideo && t > 0) await frame(['-ss', String(t)]).catch(() => {});
    if (!fs.existsSync(tmp)) await frame([]);
    return { mime: 'image/jpeg', data: (await fsp.readFile(tmp)).toString('base64') };
  } finally {
    fsp.rm(tmp, { force: true }).catch(() => {});
  }
}

const GRADE_PROMPT = [
  'You are a colourist for travel photos and videos (many taken under water, some by drone or on land).',
  'Look at this picture and suggest slider values that make it look natural, clear and pleasant, not overdone.',
  'The sliders, applied in this order:',
  '- "uw" (0 to 100): strength of an automatic gray-world white balance that removes a blue or green colour cast. 0 for pictures whose colours are right already (most pictures above water); typically 50 to 85 under water, less if the water should still look blue.',
  '- "warmth" (-50 to 50): positive = more orange, negative = more blue. "tint" (-50 to 50): positive = more magenta, negative = more green.',
  '- "saturation", "contrast", "brightness" (each -50 to 50, 0 = unchanged).',
  'Keep the values moderate (mostly within -20 to 20) unless the picture clearly needs more. Hazy, flat pictures need contrast; dark ones brightness.',
  'Answer with JSON only: {"uw":0,"brightness":0,"contrast":0,"saturation":0,"warmth":0,"tint":0,"note":"one short sentence on what you changed and why"}',
].join('\n');

function identifyPrompt(place) {
  return [
    'Identify the animals visible in this photo (mostly underwater: reef fish, turtles, rays, invertebrates, corals).',
    place ? `The photo was taken at or near: ${place}. Prefer species that occur there.` : '',
    'List up to 5 different animals, the most prominent first. If you cannot tell the species, give the genus or family instead of guessing a species.',
    'Answer with JSON only, no other text, in this form:',
    '{"animals":[{"en":"English common name","de":"German common name","scientific":"Scientific name","level":"species|genus|family","group":"' + ANIMAL_GROUPS.join('|') + '","confidence":"high|medium|low"}]}',
    'Use the established German common name; if there is none, repeat the English or scientific name for "de".',
    'If no animal can be made out, answer {"animals":[]}.',
  ].filter(Boolean).join('\n');
}

async function askVisionModel(cfg, img, prompt) {
  let url, headers, body, pick;
  if (cfg.provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages';
    headers = { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' };
    body = { model: cfg.model, max_tokens: 1000, messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } }, { type: 'text', text: prompt }] }] };
    pick = j => (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  } else if (cfg.provider === 'gemini') {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
    headers = { 'x-goog-api-key': cfg.key };
    body = { contents: [{ parts: [{ inline_data: { mime_type: img.mime, data: img.data } }, { text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' } };
    pick = j => ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('');
  } else {
    url = 'https://api.openai.com/v1/chat/completions';
    headers = { Authorization: `Bearer ${cfg.key}` };
    body = { model: cfg.model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: [
      { type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data}` } }] }] };
    pick = j => (((j.choices || [])[0] || {}).message || {}).content || '';
  }
  const name = AI_PROVIDERS[cfg.provider].label;
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  } catch {
    throw new Error(`Identification failed: no connection to ${name}`);
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    // The provider's own message (wrong key, unknown model, no credit). The key is never echoed.
    const msg = (j.error && (j.error.message || j.error.status)) || `HTTP ${res.status}`;
    throw new Error(`${name}: ${String(msg).replace(/\s+/g, ' ').slice(0, 240)}`);
  }
  return pick(j);
}

function parseAnimals(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  let j;
  try { j = JSON.parse(m ? m[0] : ''); } catch { throw new Error('The answer could not be read. Try again.'); }
  const str = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 80);
  return (Array.isArray(j.animals) ? j.animals : []).slice(0, 5).map(a => ({
    en: str(a.en), de: str(a.de) || str(a.en), scientific: str(a.scientific),
    level: ['species', 'genus', 'family'].includes(a.level) ? a.level : 'species',
    group: ANIMAL_GROUPS.includes(a.group) ? a.group : 'other',
    confidence: ['high', 'medium', 'low'].includes(a.confidence) ? a.confidence : 'low',
  })).filter(a => a.en || a.scientific);
}

async function readSpecies(folder) {
  try { return JSON.parse(await fsp.readFile(path.join(folder, SPECIES_FILE), 'utf8')); } catch (err) { logUnlessMissing('readSpecies', err); return {}; }
}

const speciesKey = (name, t) => (mediaType(name) === 'video' ? `${name}@${(Math.round(t * 10) / 10).toFixed(1)}` : name);
const identifyJobs = new Map();

async function identifyAnimals(name, t, place, again) {
  const file = fileInFolder(name);
  const folder = currentFolder;
  const key = speciesKey(name, t);
  if (!again) {
    const cached = (await readSpecies(folder))[key];
    if (cached) return cached;
  }
  const cfg = aiConfig();
  if (!cfg) throw Object.assign(new Error('No AI key is saved yet'), { code: 400 });
  const jobKey = `${folder}|${key}`;
  if (identifyJobs.has(jobKey)) return identifyJobs.get(jobKey);
  const job = (async () => {
    const img = await analysisImage(file, t);
    const animals = parseAnimals(await askVisionModel(cfg, img, identifyPrompt(place)));
    const result = { animals, t: mediaType(name) === 'video' ? Math.round(t * 10) / 10 : undefined,
      provider: cfg.provider, model: cfg.model, at: stampFromDate(new Date()) };
    await withLock(path.join(folder, SPECIES_FILE), async () => {
      const all = await readSpecies(folder);
      all[key] = result;
      await writeJsonAtomic(path.join(folder, SPECIES_FILE), all);
    });
    return result;
  })();
  identifyJobs.set(jobKey, job);
  try { return await job; } finally { identifyJobs.delete(jobKey); }
}

// What is already known for a file: a photo's answer, or a video's latest answer
// for a frame between from and to (the scene).
async function knownSpecies(name, from, to) {
  fileInFolder(name);
  const all = await readSpecies(currentFolder);
  if (mediaType(name) !== 'video') return all[name] || null;
  let best = null;
  for (const [k, v] of Object.entries(all)) {
    if (!k.startsWith(name + '@') || !(v.t >= from - 0.05 && v.t <= to + 0.05)) continue;
    if (!best || String(v.at) > String(best.at)) best = v;
  }
  return best;
}

// ---------- place names ----------
// Turns coordinates into a name like "Ubud, Bali". With a Google Maps API key saved
// (settings.json, entered by the user on the page) Google's Geocoding API is used,
// otherwise OpenStreetMap's Nominatim. Only runs when asked from the page, sends
// nothing but the coordinates, and keeps results in places.json next to the app so
// each spot is looked up once per provider.

const PLACES_FILE = path.join(HOME_DIR, 'places.json');
const POI_CATEGORIES = new Set(['tourism', 'natural', 'leisure', 'historic', 'amenity', 'aeroway', 'waterway']);
// Only real sights count as a place's point of interest: Google also tags bus stops,
// shops and the like as "point_of_interest", which make poor place names.
const GOOGLE_POI_TYPES = new Set(['tourist_attraction', 'natural_feature', 'park', 'place_of_worship', 'airport',
  'museum', 'zoo', 'amusement_park', 'campground', 'aquarium', 'hindu_temple', 'church', 'mosque', 'stadium']);
const GOOGLE_SKIP_TYPES = new Set(['transit_station', 'bus_station', 'train_station', 'route', 'street_address', 'plus_code']);
let placeQueue = Promise.resolve();
let lastPlaceAt = 0;

function loadPlaces() {
  try { return JSON.parse(fs.readFileSync(PLACES_FILE, 'utf8')); } catch (err) { logUnlessMissing('places cache', err); return {}; }
}

const googleKey = () => loadSettings().googleMapsKey || null;
const placeProvider = () => (googleKey() ? 'google' : 'osm');
// About 100 m; OpenStreetMap entries keep the plain key they always had.
// "g2:" = Google names with the stricter choice of sights (older "g:" entries are not reused).
const placeCacheKey = (lat, lon) => `${placeProvider() === 'google' ? 'g2:' : ''}${lat.toFixed(3)},${lon.toFixed(3)}`;

async function osmPlace(lat, lon) {
  // Nominatim's usage policy: at most one request per second, with a User-Agent.
  const wait = lastPlaceAt + 1100 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastPlaceAt = Date.now();
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${lat}&lon=${lon}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': 'Wanderpost/1.0 (personal photo tool)', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('Place lookup failed: no connection to OpenStreetMap');
  }
  if (!res.ok) throw new Error(`Place lookup failed (OpenStreetMap answered ${res.status})`);
  const j = await res.json();
  const a = j.address || {};
  const local = a.village || a.town || a.city || a.suburb || a.hamlet || a.municipality || a.city_district || a.county || '';
  const region = a.state || a.province || a.region || '';
  return {
    name: [local, region].filter(Boolean).join(', ') || j.display_name || '',
    poi: j.name && j.name !== local && POI_CATEGORIES.has(j.category) ? j.name : '',
    country: a.country || '',
  };
}

async function googlePlace(lat, lon, apiKey) {
  const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lon}&language=en&key=${encodeURIComponent(apiKey)}`;
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('Place lookup failed: no connection to Google Maps');
  }
  const j = await res.json().catch(() => ({}));
  if (j.status === 'ZERO_RESULTS') return { name: '', poi: '', country: '' };
  // e.g. REQUEST_DENIED "The provided API key is invalid." The key itself is never echoed.
  if (j.status !== 'OK') throw new Error(`Google Maps: ${j.error_message || j.status || `HTTP ${res.status}`}`);
  // The first (most precise) result that has a component of a type wins.
  const comp = {};
  for (const r of j.results) {
    for (const c of r.address_components || []) {
      for (const t of c.types) if (!comp[t]) comp[t] = c.long_name;
    }
  }
  const local = comp.locality || comp.sublocality || comp.administrative_area_level_3 || comp.administrative_area_level_2 || '';
  const region = comp.administrative_area_level_1 || '';
  const poiResult = j.results.find(r => !r.types.some(t => GOOGLE_SKIP_TYPES.has(t)) && r.types.some(t => GOOGLE_POI_TYPES.has(t)));
  const poiName = poiResult && poiResult.address_components && poiResult.address_components[0]
    ? poiResult.address_components[0].long_name : '';
  return {
    name: [local, region].filter(Boolean).join(', ') || (j.results[0] && j.results[0].formatted_address) || '',
    poi: poiName && poiName !== local && poiName !== region ? poiName : '',
    country: comp.country || '',
  };
}

// The other direction: a place name typed by the user ("Nusa Penida") -> coordinates,
// for day intros of days without any location in the files.
// A place the user types: in the same queue as the other look-ups (OpenStreetMap allows
// one request per second), and remembered for this session.
const foundPlaces = new Map();
function findPlace(q) {
  const key = String(q).trim().toLowerCase();
  if (foundPlaces.has(key)) return Promise.resolve(foundPlaces.get(key));
  const job = placeQueue.then(async () => {
    const place = await findPlaceNow(q);
    if (!googleKey()) await new Promise(res => setTimeout(res, 1100));
    foundPlaces.set(key, place);
    return place;
  });
  placeQueue = job.catch(() => {});
  return job;
}

async function findPlaceNow(q) {
  const apiKey = googleKey();
  let res;
  try {
    res = apiKey
      ? await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&language=de&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(15000) })
      : await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': 'Wanderpost/1.0 (personal photo tool)', 'Accept-Language': 'de' }, signal: AbortSignal.timeout(15000),
      });
  } catch {
    throw new Error(`No connection to ${apiKey ? 'Google Maps' : 'OpenStreetMap'}`);
  }
  const j = await res.json().catch(() => ({}));
  if (apiKey) {
    if (j.status === 'ZERO_RESULTS') return null;
    if (j.status !== 'OK') throw new Error(`Google Maps: ${j.error_message || j.status || `HTTP ${res.status}`}`);
    const r = j.results[0];
    return { name: r.formatted_address, lat: r.geometry.location.lat, lon: r.geometry.location.lng };
  }
  const r = Array.isArray(j) ? j[0] : null;
  return r ? { name: r.display_name, lat: Number(r.lat), lon: Number(r.lon) } : null;
}

function lookupPlace(lat, lon) {
  const key = placeCacheKey(lat, lon);
  const cached = loadPlaces()[key];
  if (cached) return Promise.resolve(cached);
  const job = placeQueue.then(async () => {
    const again = loadPlaces()[key];
    if (again) return again;
    const apiKey = googleKey();
    const place = { ...(apiKey ? await googlePlace(lat, lon, apiKey) : await osmPlace(lat, lon)), source: apiKey ? 'google' : 'osm' };
    const all = loadPlaces();
    all[key] = place;
    await writeJsonAtomic(PLACES_FILE, all);
    return place;
  });
  placeQueue = job.catch(() => {});
  return job;
}

// ---------- nearby places ----------
// A broader choice of names for one spot: towns and villages, beaches, viewpoints,
// waterfalls, peaks, temples and other sights around it, nearest first. Comes from
// OpenStreetMap (Overpass, no key needed) and, with a saved key, Google Places too.
// Only the coordinates are sent; results are kept in places.json ("n:" entries).

const NEARBY_POI_RADIUS = 2500;   // m, for sights
const NEARBY_TOWN_RADIUS = 12000; // m, for cities, towns, villages, islands
const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

function distM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// OSM tags -> a short kind shown next to the name. null = not interesting.
function osmKind(t) {
  const place = { city: 'City', town: 'Town', village: 'Village', island: 'Island', islet: 'Island', suburb: 'District' }[t.place];
  if (place) return place;
  const natural = { beach: 'Beach', peak: 'Peak', volcano: 'Volcano', bay: 'Bay', cape: 'Cape', cliff: 'Cliffs',
    waterfall: 'Waterfall', spring: 'Spring', reef: 'Reef', valley: 'Valley', hill: 'Hill', crater: 'Crater', lake: 'Lake' }[t.natural];
  if (natural) return natural;
  if (t.waterway === 'waterfall') return 'Waterfall';
  if (t.water === 'lake' || t.water === 'lagoon') return t.water === 'lake' ? 'Lake' : 'Lagoon';
  const tourism = { attraction: 'Attraction', viewpoint: 'Viewpoint', museum: 'Museum', theme_park: 'Theme park', zoo: 'Zoo', aquarium: 'Aquarium' }[t.tourism];
  if (tourism) return tourism;
  if (t.boundary === 'national_park' || t.leisure === 'nature_reserve') return 'Nature park';
  if (t.leisure === 'park' || t.leisure === 'garden') return 'Park';
  if (t.leisure === 'beach_resort') return 'Beach';
  if (t.amenity === 'place_of_worship') return /hindu|buddhist/.test(t.religion || '') ? 'Temple' : null;
  if (t.historic) return 'Historic site';
  if (t.landuse === 'rice_field' || t.crop === 'rice') return 'Rice terraces';
  return null;
}

async function overpassNearby(lat, lon) {
  const a = `(around:${NEARBY_POI_RADIUS},${lat},${lon})`, b = `(around:${NEARBY_TOWN_RADIUS},${lat},${lon})`;
  const q = `[out:json][timeout:25];(
    node${b}[place~"^(city|town|village|island|islet)$"][name];
    way${b}[place~"^(island|islet)$"][name];
    nwr${a}[tourism~"^(attraction|viewpoint|museum|theme_park|zoo|aquarium)$"][name];
    nwr${a}[natural~"^(beach|peak|volcano|bay|cape|cliff|waterfall|spring|reef|valley|hill|crater)$"][name];
    nwr${a}[waterway=waterfall][name];
    nwr${a}[water~"^(lake|lagoon)$"][name];
    nwr${a}[leisure~"^(park|garden|nature_reserve|beach_resort)$"][name];
    rel${a}[boundary=national_park][name];
    nwr${a}[amenity=place_of_worship][religion~"^(hindu|buddhist)$"][name];
    nwr${a}[historic~"^(monument|ruins|archaeological_site|castle|temple|memorial)$"][name];
    nwr${a}[landuse=farmland][crop=rice][name];
  );out center tags 150;`;
  let lastErr;
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'Wanderpost/1.0 (personal photo tool)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) { lastErr = new Error(`OpenStreetMap answered ${res.status}`); continue; }
      const j = await res.json();
      const out = [];
      for (const e of j.elements || []) {
        const t = e.tags || {};
        const name = t['name:en'] || t.name;
        const kind = osmKind(t);
        const p = e.center || (e.lat != null ? { lat: e.lat, lon: e.lon } : null);
        if (!name || !kind || !p) continue;
        out.push({ name, kind, lat: p.lat, lon: p.lon });
      }
      return out;
    } catch (err) { lastErr = err; }
  }
  throw new Error(`Nearby places: ${lastErr ? lastErr.message : 'no connection to OpenStreetMap'}`);
}

// Google Places API (New) "Nearby Search". Needs "Places API (New)" enabled for the key;
// if it isn't, OpenStreetMap's list is used alone.
const GOOGLE_NEARBY_TYPES = ['tourist_attraction', 'beach', 'national_park', 'park', 'hiking_area', 'hindu_temple',
  'museum', 'marina', 'observation_deck', 'zoo', 'aquarium', 'amusement_park', 'botanical_garden'];
const GOOGLE_NEARBY_SAFE = ['tourist_attraction', 'park', 'hindu_temple', 'museum', 'zoo', 'aquarium', 'amusement_park'];
const GOOGLE_KIND = { beach: 'Beach', national_park: 'Nature park', park: 'Park', hiking_area: 'Hiking area', hindu_temple: 'Temple',
  museum: 'Museum', marina: 'Harbour', observation_deck: 'Viewpoint', zoo: 'Zoo', aquarium: 'Aquarium', amusement_park: 'Theme park',
  botanical_garden: 'Garden', tourist_attraction: 'Attraction' };

async function googleNearby(lat, lon, apiKey) {
  const ask = types => fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.displayName,places.types,places.primaryType,places.location' },
    body: JSON.stringify({ includedTypes: types, maxResultCount: 20, rankPreference: 'DISTANCE', languageCode: 'en',
      locationRestriction: { circle: { center: { latitude: lat, longitude: lon }, radius: NEARBY_POI_RADIUS } } }),
    signal: AbortSignal.timeout(15000),
  });
  let res = await ask(GOOGLE_NEARBY_TYPES);
  if (res.status === 400) res = await ask(GOOGLE_NEARBY_SAFE); // a type unknown to this API version
  if (!res.ok) return null;
  const j = await res.json().catch(() => ({}));
  return (j.places || []).map(p => {
    const types = [p.primaryType, ...(p.types || [])].filter(Boolean);
    const kind = GOOGLE_KIND[types.find(t => GOOGLE_KIND[t])] || 'Attraction';
    return { name: p.displayName && p.displayName.text, kind, lat: p.location && p.location.latitude, lon: p.location && p.location.longitude };
  }).filter(p => p.name && p.lat != null);
}

const TOWN_KINDS = new Set(['City', 'Town', 'Village', 'District', 'Island']);
const nearbyCacheKey = (lat, lon) => `n:${lat.toFixed(3)},${lon.toFixed(3)}`;
let nearbyQueue = Promise.resolve();

function lookupNearby(lat, lon) {
  const key = nearbyCacheKey(lat, lon);
  const cached = loadPlaces()[key];
  if (cached) return Promise.resolve(cached);
  const job = nearbyQueue.then(async () => {
    const again = loadPlaces()[key];
    if (again) return again;
    const apiKey = googleKey();
    const [osm, google] = await Promise.all([
      overpassNearby(lat, lon).catch(err => ({ err })),
      apiKey ? googleNearby(lat, lon, apiKey).catch(() => null) : null,
    ]);
    if (osm.err && !google) throw osm.err;
    const here = { lat, lon };
    const seen = new Set();
    const list = [];
    for (const p of [...(google || []), ...(osm.err ? [] : osm)]) {
      const id = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push({ name: p.name, kind: p.kind, dist: Math.round(distM(here, p)) });
    }
    list.sort((x, y) => x.dist - y.dist);
    // Sights first (up to 20), then the towns and islands around (up to 8).
    const sights = list.filter(p => !TOWN_KINDS.has(p.kind)).slice(0, 20);
    const towns = list.filter(p => TOWN_KINDS.has(p.kind)).slice(0, 8);
    const result = { sights, towns, sources: [google && google.length ? 'google' : null, osm.err ? null : 'osm'].filter(Boolean) };
    const all = loadPlaces();
    all[key] = result;
    await writeJsonAtomic(PLACES_FILE, all);
    return result;
  });
  nearbyQueue = job.catch(() => {});
  return job;
}

// ---------- area of a place (island, town, region) ----------
// The name of a journey's main place: its island if it is on one (OpenStreetMap,
// Overpass "is_in"), else its town or region (the place lookup above). Kept in
// places.json ("a:" entries, about 1 km).
const areaCacheKey = (lat, lon) => `a:${lat.toFixed(2)},${lon.toFixed(2)}`;
let areaQueue = Promise.resolve();

async function overpassIsland(lat, lon) {
  const q = `[out:json][timeout:25];is_in(${lat},${lon})->.a;area.a[place~"^(island|islet)$"][name];out tags;`;
  let lastErr;
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'Wanderpost/1.0 (personal photo tool)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) { lastErr = new Error(`OpenStreetMap answered ${res.status}`); continue; }
      const j = await res.json();
      const els = (j.elements || []).map(e => e.tags || {});
      // An islet within an island: the smaller one names the place.
      const t = els.find(x => x.place === 'islet') || els.find(x => x.place === 'island');
      return t ? t['name:en'] || t.name : '';
    } catch (err) { lastErr = err; }
  }
  throw new Error(`Island lookup: ${lastErr ? lastErr.message : 'no connection to OpenStreetMap'}`);
}

function lookupArea(lat, lon) {
  const key = areaCacheKey(lat, lon);
  const cached = loadPlaces()[key];
  if (cached) return Promise.resolve(cached);
  const job = areaQueue.then(async () => {
    const again = loadPlaces()[key];
    if (again) return again;
    // OpenStreetMap's island lookup is often slow or busy: then the town or region names
    // the place for now, and the island is asked for again next time (not kept).
    const [island, place] = await Promise.all([overpassIsland(lat, lon).catch(() => null), lookupPlace(lat, lon)]);
    const [town = '', region = ''] = String(place.name || '').split(',').map(x => x.trim());
    const area = { island: island || '', town, region, country: place.country || '' };
    if (island === null) return area;
    const all = loadPlaces();
    all[key] = area;
    await writeJsonAtomic(PLACES_FILE, all);
    return area;
  });
  areaQueue = job.catch(() => {});
  return job;
}

// ---------- day maps ----------
// Map with pins for a day intro, from Google's Maps Static API with the saved key
// (the key never leaves the server). Each map is fetched once and kept in maps\ next
// to the app; only the pin coordinates and the map size are sent to Google.

const MAPS_DIR = path.join(HOME_DIR, 'maps');
const mapJobs = new Map();

// route: a journey's main places, numbered 1, 2, … (then A, B, …) in their order and
// joined by a line.
async function getDayMap(pins, w, h, { route = false, view = null, bare = false } = {}) {
  const apiKey = googleKey();
  if (!apiKey) throw Object.assign(new Error('Day maps need a Google Maps key: open a post\'s location → "Use Google instead…"'), { code: 400 });
  const ll = p => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
  // One pin alone would be shown at street level; zoom out to see the area.
  // The page sends the center and zoom it works out (rules.js mapView), so it knows where
  // each pin is on the picture.
  const zoom = view ? `&center=${ll(view)}&zoom=${view.zoom}` : pins.length === 1 ? (route ? '&zoom=8' : '&zoom=12') : '';
  // bare: just the land and sea; the page draws the route and its pins itself, so they
  // follow zooming and moving at once.
  const marks = bare ? '' : route
    ? pins.map((p, i) => `&markers=${encodeURIComponent(`color:0xe8812c|label:${'123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] || ''}|${ll(p)}`)}`).join('') +
      (pins.length > 1 ? `&path=${encodeURIComponent(`color:0x0c3532cc|weight:4|${pins.map(ll).join('|')}`)}` : '')
    : `&markers=${encodeURIComponent(`color:red|${pins.map(ll).join('|')}`)}`;
  const query = `size=${w}x${h}&scale=2&maptype=roadmap&language=de${zoom}${marks}`;
  const hash = crypto.createHash('sha1').update(query).digest('hex').slice(0, 20);
  const file = path.join(MAPS_DIR, `${hash}.png`);
  if (fs.existsSync(file)) return file;
  if (mapJobs.has(file)) return mapJobs.get(file);
  const job = (async () => {
    let res;
    try {
      res = await fetch(`https://maps.googleapis.com/maps/api/staticmap?${query}&key=${encodeURIComponent(apiKey)}`, {
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error('No connection to Google Maps');
    }
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.startsWith('image/')) {
      // e.g. 403 "This API project is not authorized to use this API." The key is never echoed.
      const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 200);
      const hint = /not authorized|not activated|disabled/i.test(text) ? ' Turn on "Maps Static API" for your key in the Google Cloud Console.' : '';
      throw new Error(`Google Maps (${res.status}): ${text || 'no map'}${hint}`);
    }
    await fsp.mkdir(MAPS_DIR, { recursive: true });
    await fsp.writeFile(file + '.part', Buffer.from(await res.arrayBuffer()));
    await fsp.rename(file + '.part', file);
    return file;
  })();
  mapJobs.set(file, job);
  try { return await job; } finally { mapJobs.delete(file); }
}

// ---------- Status posts ----------
// Posts are prepared in the browser. Text posts arrive as finished 1080×1920 JPEGs;
// photos are copied (or scaled down), video scenes are cut by ffmpeg.

// The browser owns the format of _posts.json (see posts.js); the server only stores it.
// null when there is no _posts.json yet. A file that is there but can't be read (busy,
// damaged) is an error: the page must not start from nothing and save that over it.
async function readPosts(folder) {
  let text;
  try { text = await fsp.readFile(path.join(folder, POSTS_FILE), 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw Object.assign(new Error(`_posts.json can't be read right now (${err.code || err.message}). Nothing is saved; try again in a moment.`), { code: 503 });
  }
  try {
    const j = JSON.parse(text.replace(/^\ufeff/, ''));
    if (j && typeof j === 'object' && !Array.isArray(j)) return j;
    throw new Error('not a JSON object');
  } catch (err) {
    throw Object.assign(new Error(`_posts.json is damaged (${err.message}). Nothing is saved; the last versions are in _posts.json.bak1 to .bak3.`), { code: 500 });
  }
}

// Before changing a file: if it is there but can't be read (busy, damaged), stop, so a
// change never replaces its content with an almost empty list.
async function assertReadable(file) {
  let text;
  try { text = await fsp.readFile(file, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return;
    throw Object.assign(new Error(`${path.basename(file)} can't be read right now (${err.code || err.message}); try again in a moment.`), { code: 503 });
  }
  try { JSON.parse(text.replace(/^\ufeff/, '')); } catch (err) {
    throw Object.assign(new Error(`${path.basename(file)} is damaged (${err.message}); nothing was changed.`), { code: 500 });
  }
}

const writePosts = (folder, data) => withLock(path.join(folder, POSTS_FILE), () => writePostsNow(folder, data));
// _posts.json holds all captions, text posts, intros and collages, so the last three
// versions are kept as _posts.json.bak1..3 (at most one new backup per 10 minutes).
const POSTS_BACKUPS = 3, POSTS_BACKUP_EVERY_MS = 10 * 60 * 1000;

async function backupPosts(file, data) {
  if (!fs.existsSync(file)) return;
  try {
    const st = await fsp.stat(file);
    // much less than before (or nothing): always keep the old version first
    const shrinking = data === null || JSON.stringify(data).length < st.size / 2;
    const newest = await fsp.stat(`${file}.bak1`).catch(() => null);
    if (!shrinking && newest && Date.now() - newest.mtimeMs < POSTS_BACKUP_EVERY_MS) return;
    for (let i = POSTS_BACKUPS - 1; i >= 1; i--) {
      if (fs.existsSync(`${file}.bak${i}`)) await renameRetry(`${file}.bak${i}`, `${file}.bak${i + 1}`);
    }
    await fsp.copyFile(file, `${file}.bak1`);
    // Windows keeps the copied file's time; the backup's own time is what counts here.
    const now = new Date();
    await fsp.utimes(`${file}.bak1`, now, now);
  } catch (err) {
    logOnce('posts backup', err);
  }
}

async function writePostsNow(folder, data) {
  const file = path.join(folder, POSTS_FILE);
  await assertReadable(file);
  await backupPosts(file, data);
  if (data === null) await fsp.rm(file, { force: true });
  else await writeJsonAtomic(file, data);
}

// Running and recently finished video post exports: id -> { out, done, error }.
const videoJobs = new Map();

// The part being published to WhatsApp (or the last one): progress for the page.
let publishJob = null;
// Sending files to a chat (see /api/chat/send): one at a time, and not while publishing,
// since both use the one WhatsApp window.
let chatJob = null;
function whatsAppFree() {
  if (publishJob && publishJob.running) throw Object.assign(new Error('A part is being published; wait until that is done'), { code: 409 });
  if (chatJob && chatJob.running) throw Object.assign(new Error('Files are being sent to a chat already'), { code: 409 });
}

// Saves from the browser carry the folder they belong to. One that arrives after
// switching to another folder is dropped instead of landing in the wrong folder.
// Saves from the page name the folder they belong to; a save without one, or for another
// folder (it arrived after switching journeys), is ignored.
const isCurrentFolder = f => !!f && !!currentFolder && path.resolve(String(f)).toLowerCase() === currentFolder.toLowerCase();

// ---------- releases ----------
// A release is one "Create release" from the Posts view, kept within WhatsApp's
// limits. If it has more posts than WhatsApp takes at once, it is split into parts:
//   WhatsApp\Releases\2026-10-26 release 1\part 1 of 3\01_….jpg … release.json captions.txt
//   WhatsApp\Releases\2026-10-26 release 1\release.json   (overview of all parts)
// Each part's release.json holds everything about it: release, part, limits, and
// per post the file, source, scene, caption, location, size and when it was sent.

const RELEASES_DIR_NAME = 'Releases';
const RELEASE_FILE = 'release.json';
const RELEASE_RE = /^\d{4}-\d{2}-\d{2} release \d{1,3}$/;
const PART_RE = /^part (\d{1,3}) of (\d{1,3})$/;
const releaseLimits = () => ({ ...DEFAULT_LIMITS, ...(loadSettings().releaseLimits || {}) });
const releasesDirOf = folder => path.join(folder, EXPORT_DIR_NAME, RELEASES_DIR_NAME);
const releasesDir = () => releasesDirOf(currentFolder);

function releaseDir(release, part) {
  if (!RELEASE_RE.test(String(release || ''))) throw Object.assign(new Error('Invalid release name'), { code: 400 });
  const dir = path.join(releasesDir(), release);
  if (part === undefined || part === null) return dir;
  if (!PART_RE.test(String(part))) throw Object.assign(new Error('Invalid part name'), { code: 400 });
  return path.join(dir, part);
}

// Where an export step writes: a part of a release.
const outDir = body => releaseDir(body.release, body.part);

// Output names come from the browser: "01_beach.mp4". Only plain names are allowed.
// The name of a file inside a release part: "NN_something.ext", nothing else. Used for
// every file name that comes from the page or from a manifest, so a manifest can never
// point outside its part folder.
function partFileName(name) {
  const n = String(name || '');
  // no control characters, nothing Windows would strip (a dot or space at the end)
  // eslint-disable-next-line no-control-regex
  if (!/^\d{2,3}_[^<>:"/\\|?*\x00-\x1f]{1,120}$/.test(n) || /[. ]$/.test(n) || n.includes('..') || n !== path.basename(n)) {
    throw Object.assign(new Error(`Invalid file name in the release: ${n.slice(0, 80)}`), { code: 400 });
  }
  return n;
}

function statusFile(body, name, ext) {
  const n = String(name || '');
  if (!/^\d{2,3}_[^<>:"/\\|?*]{1,120}$/.test(n) || path.extname(n).toLowerCase() !== ext || n.includes('..')) {
    throw Object.assign(new Error('Invalid output name'), { code: 400 });
  }
  return path.join(outDir(body), n);
}

async function hasAudio(file) {
  const ffprobe = tool('ffprobe');
  if (!ffprobe) return false;
  try {
    return (await run(ffprobe, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file])).trim() !== '';
  } catch { return false; }
}

// Frames per second of a video, or null if unknown.
async function videoFps(file) {
  const ffprobe = tool('ffprobe');
  if (!ffprobe) return null;
  try {
    const out = await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', file]);
    const [a, b] = out.trim().split(/[/,\s]/).map(Number);
    return a && b ? a / b : a || null;
  } catch (err) {
    return null;
  }
}

async function probeFile(file) {
  const ffprobe = tool('ffprobe');
  const st = await fsp.stat(file);
  const info = { size: st.size };
  if (!ffprobe) return info;
  try {
    const j = JSON.parse(await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=codec_name,width,height:stream_side_data=rotation:format=duration', '-of', 'json', file]));
    const s = (j.streams || [])[0] || {};
    const rot = Math.abs(Number(((s.side_data_list || [])[0] || {}).rotation) || 0);
    // Phone videos are often stored sideways with a rotation flag; report what is shown.
    const turned = rot === 90 || rot === 270;
    Object.assign(info, {
      codec: s.codec_name || null,
      width: turned ? s.height : s.width,
      height: turned ? s.width : s.height,
      duration: parseFloat((j.format || {}).duration) || null,
    });
  } catch { /* not a media file ffprobe understands */ }
  return info;
}

async function readRelease(release) {
  const dir = releaseDir(release);
  const parts = [];
  for (const name of await fsp.readdir(dir).catch(() => [])) {
    if (!PART_RE.test(name)) continue;
    try {
      parts.push(JSON.parse(await fsp.readFile(path.join(dir, name, RELEASE_FILE), 'utf8')));
    } catch { /* part without manifest (export interrupted) */ }
  }
  parts.sort((a, b) => a.partNo - b.partNo);
  return { release, created: parts.length ? parts[0].created : null, partsTotal: parts.length ? parts[0].parts : 0, parts };
}

async function listReleases() {
  if (!currentFolder) return [];
  const names = (await fsp.readdir(releasesDir()).catch(() => [])).filter(n => RELEASE_RE.test(n));
  const all = await Promise.all(names.map(readRelease));
  return all.filter(r => r.parts.length).sort((a, b) => (a.created || '').localeCompare(b.created || '') || a.release.localeCompare(b.release));
}

// Marks files of one part as sent (with the time) or not sent.
// How the last publishing ended (why it stopped, which post), kept on disk so the page
// can still explain it after the server was restarted.
const LAST_PUBLISH_FILE = path.join(HOME_DIR, 'last-publish.json');
// Returns when it is on disk (the loop waits for it before a post goes out).
function saveLastPublish(job) {
  if (job.dryRun) return Promise.resolve();
  return writeJsonAtomic(LAST_PUBLISH_FILE, { folder: job.folder || currentFolder, job }).catch(err => logOnce('last publish not saved', err));
}
function lastPublishOutcome() {
  try {
    let { folder, job } = JSON.parse(fs.readFileSync(LAST_PUBLISH_FILE, 'utf8'));
    if (!job || !currentFolder || !sameFolder(folder, currentFolder)) return null;
    // Still "running" on disk: the app stopped while posting. Whether that post went out is
    // unknown, so the page asks.
    if (job.running) {
      job = { ...job, running: false, why: 'uncertain', failedKey: job.currentKey,
        error: 'Wanderpost stopped while this post was going out.', current: null, note: null };
    }
    // only an interrupted run is worth explaining; a finished one is visible in the release
    return job.error || job.stopped ? job : null;
  } catch (err) {
    logUnlessMissing('lastPublishOutcome', err);
    return null;
  }
}

// Changes the manifest of one part under its lock, then the release's overview.
async function updateManifest(release, part, change) {
  const file = path.join(releaseDir(release, part), RELEASE_FILE);
  const out = await withLock(file, async () => {
    const m = JSON.parse(await fsp.readFile(file, 'utf8'));
    const res = await change(m);
    await writeJsonAtomic(file, m);
    return res;
  });
  // The overview is a summary for people; the manifest above is what counts.
  await writeReleaseOverview(release).catch(err => logOnce('release overview', err));
  return out;
}

async function markSent(release, part, keys, sent) {
  const wanted = new Set(keys);
  const when = stampFromDate(new Date());
  await updateManifest(release, part, m => {
    for (const it of m.items) {
      if (!wanted.has(it.key)) continue;
      it.sentAt = sent ? it.sentAt || when : null;
      if (!sent) delete it.textsSent;
    }
  });
}

// The overview in the release folder: which parts belong to it and what's in them.
const writeReleaseOverview = release => withLock(path.join(releaseDir(release), RELEASE_FILE), () => writeReleaseOverviewNow(release));
async function writeReleaseOverviewNow(release) {
  const r = await readRelease(release);
  const overview = {
    // "media-picker-…": the format's id from the app's first name; kept, so older releases stay readable.
    kind: 'media-picker-release-overview', version: 1, release, created: r.created, parts: r.partsTotal,
    partsPresent: r.parts.map(p => ({
      part: p.part, posts: p.items.length,
      numbers: p.items.length ? `${p.items[0].file.split('_')[0]}–${p.items[p.items.length - 1].file.split('_')[0]}` : '',
      sent: p.items.filter(i => i.sentAt).length,
    })),
  };
  await writeJsonAtomic(path.join(releaseDir(release), RELEASE_FILE), overview);
}

// Already rendered video from an earlier release with the same name (e.g. the scene
// was released before), usable as is if it fits the limits and has the right length.
// How a scene of a video looks in its status clip: the turn, crop and colours come from
// the folder's own lists (next to the video), not from the page.
async function videoLook(src, { start, end, speed = 1 }, limits) {
  const folder = path.dirname(src), name = path.basename(src);
  const rotate = (await readRotations(folder))[name] || 0;
  const grade = (await readGrades(folder))[name] || null;
  const crop = (await readCrops(folder))[name] || null;
  speed = cleanSpeed(speed);
  return { rotate, grade, crop, speed, recipe: renderRecipe({ source: name, start, end, speed, rotate, crop, grade, limits }) };
}

// Makes the status clip of one scene: encodes, checks the size, and tries again with a
// lower bitrate if it is still too big. Used by the server and by tools/shrink-part.js.
async function renderStatusVideo(src, scene, out, limits) {
  const ffmpeg = tool('ffmpeg');
  if (!ffmpeg) throw new Error('ffmpeg is not installed');
  const { start, end } = scene;
  const { rotate, grade, crop, speed, recipe } = await videoLook(src, scene, limits);
  const seconds = (end - start) / speed; // length of the finished clip
  const audio = speed < 1 ? await hasAudio(src) : true;
  const lut = grade ? await gradeLutFile(grade) : null;
  const fps = await videoFps(src);
  // Rendered into a temporary file and renamed when it is complete, so a failed or stopped
  // render never leaves a half file under the real name; the list of renders is updated
  // for the finished file only.
  const root = releasesDirOf(path.dirname(src));
  const listed = path.resolve(out).startsWith(path.resolve(root) + path.sep);
  if (listed) await forgetRender(out, root);
  const tmp = out.replace(/\.mp4$/i, '') + `.rendering-${crypto.randomBytes(3).toString('hex')}.mp4`;
  let kbps = videoBitrateK(seconds, limits), size;
  try {
    for (let attempt = 1; ; attempt++) {
      await run(ffmpeg, statusVideoArgs(src, start, end, tmp, limits, kbps, rotate, speed, audio, lut, crop, fps), lut ? { cwd: PREVIEW_DIR } : {});
      size = (await fsp.stat(tmp)).size;
      if (size <= limits.maxVideoMB * MB_BYTES) break;
      if (attempt >= 3) throw new Error(`still ${(size / MB_BYTES).toFixed(1)} MB after 3 tries (limit ${limits.maxVideoMB} MB)`);
      kbps = Math.floor(kbps * 0.7);
    }
    await renameRetry(tmp, out);
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => {});
  }
  if (listed) await recordRender(out, recipe, root);
  return { size, kbps };
}

// Every rendered video clip is listed in WhatsApp/Releases/_renders.json with exactly how
// it was made. A clip is copied instead of rendered again only when all of that matches
// (same video, scene, speed, turn, crop, colours and limits) and it still fits the size
// limit. Clips from before this list are never reused.
const RENDERS_FILE = '_renders.json';
const renderRecipe = r => JSON.stringify({
  source: r.source, start: Math.round(r.start * 100) / 100, end: Math.round(r.end * 100) / 100, speed: r.speed,
  rotate: r.rotate || 0, crop: r.crop || null, grade: r.grade ? Grade.gradeId(r.grade) : null,
  limits: r.limits,
});

async function readRenders(root = releasesDir()) {
  try { return JSON.parse(await fsp.readFile(path.join(root, RENDERS_FILE), 'utf8')); } catch (err) { logUnlessMissing('render list', err); return {}; }
}

async function recordRender(out, recipe, root = releasesDir()) {
  const file = path.join(root, RENDERS_FILE);
  await withLock(file, async () => {
    const all = await readRenders(root);
    all[path.relative(root, out).split(path.sep).join('/')] = recipe;
    await writeJsonAtomic(file, all);
  }).catch(err => logOnce('render list not saved', err));
}

async function forgetRender(out, root = releasesDir()) {
  const file = path.join(root, RENDERS_FILE);
  await withLock(file, async () => {
    const all = await readRenders(root);
    const key = path.relative(root, out).split(path.sep).join('/');
    if (!(key in all)) return;
    delete all[key];
    await writeJsonAtomic(file, all);
  }).catch(err => logOnce('render list not saved', err));
}

async function findReusableVideo(recipe, limits) {
  const all = await readRenders();
  for (const [rel, made] of Object.entries(all)) {
    if (made !== recipe) continue;
    const file = path.join(releasesDir(), ...rel.split('/'));
    const st = await fsp.stat(file).catch(() => null);
    if (st && st.size <= limits.maxVideoMB * MB_BYTES) return file;
  }
  return null;
}

function dataUrlBuffer(dataUrl, mime) {
  const prefix = `data:${mime};base64,`;
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
    throw Object.assign(new Error('Invalid image data'), { code: 400 });
  }
  return Buffer.from(dataUrl.slice(prefix.length), 'base64');
}






// How many kbit/s a scene needs to look good: two short samples are encoded at
// constant quality, without a size limit, and measured. Calm pictures need little,
// water and reef a lot.
const videoNeeds = new Map();
async function videoNeedK(src, start, end, limits, rotate, speed, crop, fps) {
  const ffmpeg = tool('ffmpeg');
  if (!ffmpeg) return null;
  const key = JSON.stringify([src, start, end, rotate, speed, crop]);
  if (videoNeeds.has(key)) return videoNeeds.get(key);
  const len = end - start, sample = Math.min(2 * speed, len);
  const vf = `${statusVideoFilter(limits, 7000, rotate, speed, crop, fps)},format=yuv420p`;
  await fsp.mkdir(PREVIEW_DIR, { recursive: true });
  let need = 0;
  for (const at of len > sample * 2.5 ? [0.25, 0.65] : [0]) {
    const tmp = path.join(PREVIEW_DIR, `need-${crypto.randomBytes(6).toString('hex')}.mp4`);
    try {
      await run(ffmpeg, ['-y', '-v', 'error', '-ss', String(start + (len - sample) * at), '-t', String(sample), '-i', src,
        '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', tmp]);
      need = Math.max(need, Math.round((await fsp.stat(tmp)).size * 8 / 1000 / (sample / speed)));
    } finally {
      await fsp.unlink(tmp).catch(() => {});
    }
  }
  videoNeeds.set(key, need);
  return need;
}



// ---------- sent scenes in original quality ----------

// Every video scene that went out, as one cut per post: from the first to the last
// second that was sent (a post split into pieces is one scene again).
// [{ source, start, end, file }], oldest release first.
async function sentScenes() {
  const byPost = new Map();
  for (const r of await listReleases()) {
    for (const p of r.parts) {
      for (const it of p.items) {
        if (it.type !== 'video' || !it.sentAt || !it.source || !(it.end > it.start)) continue;
        const key = it.postKey || it.key;
        const s = byPost.get(key) || { source: it.source, start: it.start, end: it.end };
        s.start = Math.min(s.start, it.start);
        s.end = Math.max(s.end, it.end);
        byPost.set(key, s);
      }
    }
  }
  const byFile = new Map();
  for (const s of byPost.values()) {
    const ext = path.extname(s.source).toLowerCase() === '.mov' ? '.mov' : '.mp4';
    const file = `${path.parse(s.source).name}_${s.start.toFixed(1)}-${s.end.toFixed(1)}s${ext}`;
    byFile.set(file, { ...s, file });
  }
  return [...byFile.values()];
}

// Where the sent scenes of a journey folder were exported last (app settings).
const exportDest = folder => (loadSettings().exportDest || {})[String(folder).toLowerCase()] || null;

// Which sent scenes were exported already (kept in the journey folder), so a scene
// is exported once, even if its file was moved away or another folder is chosen.
async function readExported(folder) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(folder, EXPORTED_FILE), 'utf8'));
    return j.scenes && typeof j.scenes === 'object' ? j.scenes : {};
  } catch (err) {
    logUnlessMissing('readExported', err);
    return {};
  }
}

// The folder for the sent scenes, checked before anything is cut: a real folder on
// this PC that exists (or can be made) and can be written to. Answers the cleaned-up
// path; throws with a message that says what to do.
async function checkExportDest(input) {
  const bad = msg => Object.assign(new Error(msg), { code: 400 });
  // A path copied in Explorer comes in quotes.
  const raw = String(input || '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!raw) throw bad('Choose the folder for the scenes first.');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    throw bad('That is a web address. Wanderpost writes to a folder on this PC: for Google Drive, choose your Drive folder here (it needs Google Drive for desktop), for example G:\\My Drive\\Bali.');
  }
  if (!path.isAbsolute(raw)) throw bad('Give the whole path of the folder, starting with its drive, for example D:\\Sent scenes. "Browse …" fills it in for you.');
  const dest = path.resolve(raw);
  // A drive that doesn't answer (network or cloud drive that is offline) must not hang the app.
  const slow = new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), 8000));
  try {
    await Promise.race([fsp.mkdir(dest, { recursive: true }), slow]);
  } catch (err) {
    if (err.code === 'ETIMEDOUT') throw bad('That folder doesn\'t answer. Is it on a network or cloud drive that is offline right now?');
    const root = path.parse(dest).root;
    if (err.code === 'ENOENT') throw bad(`This folder can't be made: ${fs.existsSync(root) ? 'its path doesn\'t exist' : `the drive ${root} doesn't exist on this PC`}.`);
    if (err.code === 'EEXIST' || err.code === 'ENOTDIR') throw bad('That is a file, not a folder.');
    if (err.code === 'EACCES' || err.code === 'EPERM') throw bad('Windows doesn\'t allow making a folder there. Choose another place.');
    throw bad(`This folder can't be used: ${err.message}`);
  }
  const probe = path.join(dest, `.wanderpost-${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    await fsp.writeFile(probe, '');
    await fsp.unlink(probe);
  } catch (err) {
    await fsp.unlink(probe).catch(() => {});
    throw bad(`Nothing can be written into this folder (${err.code || err.message}). Choose another one.`);
  }
  return dest;
}

// Free space on the drive of a folder, or null if it can't be told.
async function freeBytes(dir) {
  try {
    const s = await fsp.statfs(dir);
    return s.bavail * s.bsize;
  } catch (err) {
    return null;
  }
}

// Roughly how many bytes the scenes take when cut out of their originals.
async function scenesBytes(scenes) {
  let total = 0;
  const durations = new Map();
  for (const s of scenes) {
    const src = path.join(currentFolder, path.basename(s.source));
    try {
      if (!durations.has(src)) durations.set(src, { size: (await fsp.stat(src)).size, duration: (await probeFile(src)).duration || 0 });
      const d = durations.get(src);
      total += d.duration ? d.size * Math.min(1, (s.end - s.start + 1) / d.duration) : d.size;
    } catch { /* a missing original is reported when it is cut */ }
  }
  return total;
}

let originalsJob = null;

// Cuts every sent scene from its original into dest, without re-encoding (stream
// copy): picture and sound stay exactly as recorded. Such a cut can only begin on a
// key frame, so a file may start a moment before its scene. Files that are already
// there are skipped, so a later run only adds what was sent since.
// again: also scenes that were exported before.
function startOriginalsExport(dest, scenes, again = false) {
  const ffmpeg = tool('ffmpeg');
  const folder = currentFolder;
  const job = originalsJob = {
    running: true, dest, total: scenes.length, done: 0, made: 0, skipped: 0, bytes: 0,
    current: null, errors: [], stopRequested: false, stopped: false,
  };
  (async () => {
    try {
      await fsp.mkdir(dest, { recursive: true });
      const exported = await readExported(folder);
      const remember = async file => {
        exported[file] = { at: stampFromDate(new Date()), dest };
        await writeJsonAtomic(path.join(folder, EXPORTED_FILE), { scenes: exported });
      };
      for (const s of scenes) {
        if (job.stopRequested) { job.stopped = true; break; }
        job.current = s.file;
        const out = path.join(dest, s.file), tmp = out + '.part';
        try {
          const have = await fsp.stat(out).catch(() => null);
          if (exported[s.file] && !again) {
            job.skipped++;
          } else if (have && have.size > 0) {
            // In the folder already (e.g. from before exports were recorded).
            job.skipped++;
            if (!exported[s.file]) await remember(s.file);
          } else {
            const src = path.join(folder, path.basename(s.source));
            if (!fs.existsSync(src)) throw new Error(`its original ${path.basename(src)} is no longer in the journey folder`);
            await run(ffmpeg, ['-y', '-v', 'error', '-ss', String(s.start), '-t', String(s.end - s.start), '-i', src,
              '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-map_metadata', '0',
              '-avoid_negative_ts', 'make_zero', '-movflags', '+faststart', '-f', path.extname(out) === '.mov' ? 'mov' : 'mp4', tmp]);
            const st = await fsp.stat(src);
            await fsp.utimes(tmp, st.atime, st.mtime);
            await fsp.rename(tmp, out);
            await remember(s.file);
            job.made++;
            job.bytes += (await fsp.stat(out)).size;
          }
        } catch (err) {
          await fsp.unlink(tmp).catch(() => {});
          const why = (err.stderr || err.message || '').trim().split('\n').pop() || 'could not be cut';
          // A full drive or a folder that went away fails for every scene: stop there.
          if (/no space left|ENOSPC|disk full/i.test(why + (err.code || ''))) {
            job.errors.push(`The drive of ${dest} is full. Stopped at ${s.file}; make room and export again, it continues where it stopped.`);
            job.stopped = true;
            break;
          }
          if (!fs.existsSync(dest)) {
            job.errors.push(`The folder ${dest} is no longer there (drive unplugged or Google Drive not running?). Stopped at ${s.file}.`);
            job.stopped = true;
            break;
          }
          job.errors.push(`${s.file}: ${why}`);
        }
        job.done++;
      }
    } catch (err) {
      job.errors.push(err.message || String(err));
    } finally {
      job.running = false;
      job.current = null;
    }
  })();
  return job;
}

// ---------- folder dialog ----------

let pickJob = null;


function pickFolder(start, description = 'Choose a folder with photos and videos', newFolder = false) {
  if (!IS_WINDOWS) return Promise.reject(Object.assign(new Error('The folder dialog needs Windows; paste the folder path instead.'), { code: 400 }));
  if (pickJob) return pickJob;
  const from = start || currentFolder;
  const env = { ...process.env, WP_PICK_DESCRIPTION: String(description), WP_PICK_NEW: newFolder ? '1' : '0', WP_PICK_START: from ? String(from) : '' };
  pickJob = run('powershell.exe', ['-NoProfile', '-STA', '-Command', pickFolderScript()], { env })
    .then(out => out.trim() || null)
    .finally(() => { pickJob = null; });
  return pickJob;
}

// ---------- HTTP ----------

function sendJson(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

// The body as one JSON object. The chunks are joined as bytes and decoded once: decoding
// chunk by chunk breaks umlauts and emoji that fall on a chunk border.
const MAX_BODY = 60e6;   // large enough for a finished 1080×1920 post image as base64
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, failed = false;
    const fail = err => { if (!failed) { failed = true; reject(err); } };
    req.on('data', c => {
      if (failed) return;
      size += c.length;
      if (size > MAX_BODY) { fail(Object.assign(new Error('The request is too large'), { code: 413 })); req.resume(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (failed) return;
      const text = Buffer.concat(chunks).toString('utf8');
      let data;
      try { data = text ? JSON.parse(text) : {}; } catch { return fail(Object.assign(new Error('The request is not valid JSON'), { code: 400 })); }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(Object.assign(new Error('The request must be a JSON object'), { code: 400 }));
      resolve(data);
    });
    req.on('error', fail);
  });
}

// Only plain file names inside the open folder are served or changed. A mark (pick,
// turn, crop …) is only set for a file that is there; taking one away works for a file
// that is gone too, so stray entries can be cleaned up.
function fileInFolder(name, { mustExist = false } = {}) {
  if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
  if (!name || name !== path.basename(name) || !mediaType(name)) throw Object.assign(new Error('Invalid file name'), { code: 400 });
  const file = path.join(currentFolder, name);
  if (mustExist && !fs.existsSync(file)) throw Object.assign(new Error(`${name} is not in the folder (any more)`), { code: 404 });
  return file;
}

async function serveFile(req, res, file, type) {
  const st = await fsp.stat(file);
  const headers = { 'Content-Type': type || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  let start = 0, end = st.size - 1, code = 200;
  if (m) {
    if (m[1]) { start = parseInt(m[1], 10); if (m[2]) end = Math.min(parseInt(m[2], 10), end); }
    else if (m[2]) start = Math.max(0, st.size - parseInt(m[2], 10));
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      return res.end();
    }
    code = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(code, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function openFolder(folder) {
  const st = await fsp.stat(folder).catch(() => null);
  if (!st || !st.isDirectory()) throw Object.assign(new Error(`Folder not found: ${folder}`), { code: 404 });
  currentFolder = path.resolve(folder);
  saveSettings({ lastFolder: currentFolder });
  watchFolder(currentFolder);
}

// The open folder is watched: when photos or videos are added, changed or deleted,
// the version goes up and the page (asking every few seconds) reads the folder again.
// Only media files count, not the tool's own .json files. While files are being
// copied, changes come in quick succession; they count once, after a quiet moment.
let folderWatcher = null, folderVersion = 0, watchTimer = null;

function watchFolder(folder) {
  if (folderWatcher) folderWatcher.close();
  folderWatcher = null;
  clearTimeout(watchTimer);
  try {
    folderWatcher = fs.watch(folder, (event, name) => {
      if (!name || !mediaType(String(name))) return;
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => { folderVersion++; }, 1500);
    });
    folderWatcher.on('error', () => { /* folder gone (drive removed): nothing more to watch */ });
  } catch { /* not watchable: the page still reads the folder when it opens */ }
}

// ---------- journeys ----------
// A journey is one trip: a name and the one folder that holds its photos and videos,
// stars, scenes, posts and releases. The list lives in settings.json:
//   journeys: [{ id, name, folder, created, opened, summary }], lastJourney: id
// summary is what the page last saw (days, posts, releases), for the journeys list.

let currentJourney = null;

const sameFolder = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function loadJourneys() {
  const s = loadSettings();
  if (Array.isArray(s.journeys)) return s.journeys;
  if (settingsProblem) return [];   // never "migrate" over a file that couldn't be read
  // Before journeys: the last opened folder becomes the first journey, named after it.
  const list = [];
  if (s.lastFolder) {
    list.push({ id: crypto.randomBytes(6).toString('hex'), name: path.basename(s.lastFolder), folder: s.lastFolder, created: stampFromDate(new Date()) });
  }
  saveSettings({ journeys: list, lastJourney: list.length ? list[0].id : null });
  return list;
}

const saveJourneys = list => saveSettings({ journeys: list });

function findJourney(id) {
  const j = loadJourneys().find(x => x.id === id);
  if (!j) throw Object.assign(new Error('Unknown journey'), { code: 404 });
  return j;
}

async function checkJourneyFolder(folder, exceptId) {
  const f = String(folder || '').trim().replace(/^"(.*)"$/, '$1');
  if (!f) throw Object.assign(new Error('Choose a folder for the journey'), { code: 400 });
  const st = await fsp.stat(f).catch(() => null);
  if (!st || !st.isDirectory()) throw Object.assign(new Error(`Folder not found: ${f}`), { code: 400 });
  const other = loadJourneys().find(j => j.id !== exceptId && sameFolder(j.folder, f));
  // Two journeys on one folder would share stars, posts and releases.
  if (other) throw Object.assign(new Error(`This folder belongs to the journey "${other.name}" already`), { code: 409 });
  return path.resolve(f);
}

async function openJourney(id) {
  const list = loadJourneys();
  const j = list.find(x => x.id === id);
  if (!j) throw Object.assign(new Error('Unknown journey'), { code: 404 });
  await openFolder(j.folder);
  currentJourney = j.id;
  j.opened = stampFromDate(new Date());
  saveSettings({ journeys: list, lastJourney: j.id });
  return j;
}

const journeyName = n => {
  const name = String(n || '').trim().slice(0, 80);
  if (!name) throw Object.assign(new Error('Give the journey a name'), { code: 400 });
  return name;
};

// ---------- spelling ----------
// LanguageTool's free public API checks German spelling, grammar and capitalization.
// Only captions and the text of text posts are sent, which go to WhatsApp anyway.
// Typography (quotes, "..." instead of "…", spaces) is left out: that's style, not a mistake.
const SPELL_URL = 'https://api.languagetool.org/v2/check';
const SPELL_SEP = '\n\n\n';

// texts: strings; answers one list of { offset, length, message, replacements } per text.
async function checkSpelling(texts) {
  const joined = texts.join(SPELL_SEP);
  if (joined.length > 20000) throw Object.assign(new Error('Too much text to check at once'), { code: 400 });
  const out = texts.map(() => []);
  if (!joined.trim()) return out;
  let res;
  try {
    res = await fetch(SPELL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Wanderpost/1.0 (personal photo tool)' },
      body: new URLSearchParams({ text: joined, language: 'de-DE', disabledCategories: 'TYPOGRAPHY', disabledRules: 'WHITESPACE_RULE' }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error('No connection to LanguageTool');
  }
  if (res.status === 429) throw new Error('LanguageTool is busy (too many checks in a row); try again in a minute');
  if (!res.ok) throw new Error(`LanguageTool answered ${res.status}`);
  const data = await res.json();
  // Map each match back to its text.
  const starts = [];
  let at = 0;
  for (const t of texts) { starts.push(at); at += t.length + SPELL_SEP.length; }
  for (const m of data.matches || []) {
    let i = starts.length - 1;
    while (i > 0 && starts[i] > m.offset) i--;
    const offset = m.offset - starts[i];
    if (offset < 0 || offset + m.length > texts[i].length) continue;
    out[i].push({
      offset, length: m.length, message: m.message || m.shortMessage || '',
      replacements: (m.replacements || []).slice(0, 4).map(r => r.value),
      rule: m.rule ? m.rule.id : '',
    });
  }
  return out;
}

const routes = {
  'GET /api/state': async () => ({
    folder: currentFolder,
    journey: currentJourney ? loadJourneys().find(j => j.id === currentJourney) || null : null,
    ffmpeg: !!tool('ffmpeg'),
    exportDirName: EXPORT_DIR_NAME,
    // The own map page for day intro links with several pins (see docs/map/README.md).
    mapPageUrl: loadSettings().mapPageUrl || null,
    settingsProblem,
  }),
  // Asked every few seconds by the page: goes up when files in the folder change.
  // app: the page's own files changed (the page reloads); boot: the server was restarted.
  'GET /api/folder-version': async () => ({ folder: currentFolder, version: folderVersion, app: pageVersion, boot: BOOT_ID }),
  'GET /api/items': async () => {
    if (!currentFolder) return { folder: null, items: [], view: { collapsed: [], lastFile: null } };
    return { folder: currentFolder, items: await scanFolder(currentFolder), view: folderView(currentFolder) };
  },
  // How a video of "Show the journey" played (show.js), one line per video, so stalls on
  // the user's computer can be looked into. Kept small (the older half goes past 300 KB).
  'POST /api/show-log': async body => {
    const file = path.join(HOME_DIR, 'show-playback.log');
    const line = `${new Date().toISOString()} ${JSON.stringify(body).slice(0, 4000)}\n`;
    const st = await fsp.stat(file).catch(() => null);
    if (st && st.size > 300 * 1024) {
      const old = await fsp.readFile(file, 'utf8');
      await fsp.writeFile(file, old.slice(old.length / 2));
    }
    await fsp.appendFile(file, line);
    return { ok: true };
  },
  'POST /api/view': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    if (!isCurrentFolder(body.folder)) return { ok: false, ignored: true };
    const patch = {};
    if (Array.isArray(body.collapsed)) patch.collapsed = body.collapsed.filter(k => typeof k === 'string').slice(0, 5000);
    if (typeof body.lastFile === 'string' || body.lastFile === null) patch.lastFile = body.lastFile;
    saveFolderView(currentFolder, patch);
    return { ok: true };
  },
  // ----- journeys -----
  'GET /api/journeys': async () => ({
    current: currentJourney,
    journeys: loadJourneys().map(j => ({ ...j, missing: !fs.existsSync(j.folder) })),
  }),
  // The folder window, for the journey dialog; the folder is only checked, not opened.
  'POST /api/journeys/pick': async body => ({ folder: await pickFolder(body.start || null) }),
  'POST /api/journeys/new': async body => {
    const name = journeyName(body.name);
    const folder = await checkJourneyFolder(body.folder);
    const j = { id: crypto.randomBytes(6).toString('hex'), name, folder, created: stampFromDate(new Date()) };
    saveJourneys([...loadJourneys(), j]);
    return { journey: await openJourney(j.id) };
  },
  'POST /api/journeys/open': async body => ({ journey: await openJourney(String(body.id || '')) }),
  // Rename, or choose the folder again (moved, or another drive letter).
  'POST /api/journeys/update': async body => {
    const list = loadJourneys();
    const j = list.find(x => x.id === body.id);
    if (!j) throw Object.assign(new Error('Unknown journey'), { code: 404 });
    if (body.name !== undefined) j.name = journeyName(body.name);
    if (body.folder !== undefined && !(fs.existsSync(j.folder) && sameFolder(j.folder, String(body.folder).trim().replace(/^"(.*)"$/, '$1')))) {
      j.folder = await checkJourneyFolder(body.folder, j.id);
      delete j.summary;
    }
    saveJourneys(list);
    if (currentJourney === j.id) await openFolder(j.folder);
    return { journey: j };
  },
  // Off the list only: the folder and everything in it stay as they are.
  'POST /api/journeys/remove': async body => {
    findJourney(body.id);
    saveJourneys(loadJourneys().filter(j => j.id !== body.id));
    if (currentJourney === body.id) {
      currentJourney = null;
      currentFolder = null;
      saveSettings({ lastJourney: null });
    }
    return { ok: true };
  },
  'POST /api/journeys/summary': async body => {
    if (!currentJourney || !isCurrentFolder(body.folder)) return { ok: false };
    const list = loadJourneys();
    const j = list.find(x => x.id === currentJourney);
    if (j && body.summary && typeof body.summary === 'object') {
      const s = body.summary;
      j.summary = { from: s.from || null, to: s.to || null, posts: Number(s.posts) || 0, releases: Number(s.releases) || 0,
        files: Number(s.files) || 0, sent: Number(s.sent) || 0 };
      saveJourneys(list);
    }
    return { ok: true };
  },
  'POST /api/favorite': async body => {
    const file = fileInFolder(body.name, { mustExist: !!body.value });
    if (mediaType(body.name) !== 'image') throw Object.assign(new Error('Only images can be favorites'), { code: 400 });
    await setFavorite(currentFolder, path.basename(file), !!body.value);
    return { ok: true };
  },
  // Deletes a photo or video from the journey folder: into the Recycle Bin, with its
  // scenes file. Not a file of a release: those stay, so the releases stay complete.
  'POST /api/delete-file': async body => {
    const file = fileInFolder(body.name, { mustExist: true });
    const name = path.basename(file);
    for (const [i, r] of (await listReleases()).entries()) {
      for (const p of r.parts) {
        if (p.items.some(it => it.source === name || (it.sources || []).includes(name))) {
          throw Object.assign(new Error(`${name} is in Release ${i + 1}; files of a release can't be deleted`), { code: 409 });
        }
      }
    }
    // Windows can't move a file that is still open (a video just played, a thumbnail
    // being made): a few tries.
    for (let i = 0; ; i++) {
      try { await toTrash(file); break; } catch (err) {
        if (i >= 3) throw Object.assign(new Error(`${name} could not be deleted (is it open in another program?)`), { code: 409 });
        await new Promise(r => setTimeout(r, 500 * (i + 1)));
      }
    }
    if (fs.existsSync(file + CUTS_SUFFIX)) await toTrash(file + CUTS_SUFFIX).catch(err => logOnce('scenes file not deleted', err));
    // What the folder's lists still say about it.
    const tidy = [() => setFavorite(currentFolder, name, false), () => setLoved(currentFolder, name, false)];
    for (const t of tidy) await Promise.resolve().then(t).catch(err => logOnce('delete-file tidy', err));
    console.log(`Deleted ${name} (Recycle Bin)`);
    return { ok: true };
  },
  'POST /api/love': async body => {
    const file = fileInFolder(body.name, { mustExist: !!body.value });
    await setLoved(currentFolder, path.basename(file), !!body.value);
    return { ok: true };
  },
  // The folder dialog for copying favorites (Windows).
  'POST /api/favorites/pick': async body => ({
    folder: await pickFolder(body.start || null, 'Choose the folder to copy the files into', true),
  }),
  // Copies chosen favorites into a folder (dest, chosen in the folder dialog), e.g. to send
  // them elsewhere. Files there already (same name and size) are skipped; the originals
  // stay where they are. open: shows the folder in Explorer afterwards.
  'POST /api/favorites/copy': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    if (!Array.isArray(body.names) || !body.names.length) throw Object.assign(new Error('No files to copy'), { code: 400 });
    const files = body.names.map(n => fileInFolder(n, { mustExist: true }));
    const dir = await checkExportDest(body.dest);
    if (sameFolder(dir, currentFolder)) throw Object.assign(new Error('That is the journey folder itself; choose another folder.'), { code: 400 });
    let copied = 0, skipped = 0;
    for (const f of files) {
      const to = path.join(dir, path.basename(f));
      const [a, b] = await Promise.all([fsp.stat(f), fsp.stat(to).catch(() => null)]);
      if (b && b.size === a.size) { skipped++; continue; }
      await fsp.copyFile(f, to + '.part');
      await renameRetry(to + '.part', to);
      copied++;
    }
    if (body.open) reveal(dir);
    return { folder: dir, copied, skipped };
  },
  'POST /api/crop': async body => {
    const file = fileInFolder(body.name, { mustExist: !!body.crop });
    return { crop: await setCrop(currentFolder, path.basename(file), body.crop) };
  },
  'POST /api/grade': async body => {
    const file = fileInFolder(body.name, { mustExist: !!body.grade });
    return { grade: await setGrade(currentFolder, path.basename(file), body.grade) };
  },
  // "Auto": the AI model looks at the picture and proposes slider values.
  'POST /api/grade-suggest': async body => {
    const file = fileInFolder(String(body.name || ''));
    const cfg = aiConfig();
    if (!cfg) throw Object.assign(new Error('No AI key is saved yet'), { code: 400 });
    const img = await analysisImage(file, Math.max(0, Number(body.t) || 0));
    const text = await askVisionModel(cfg, img, GRADE_PROMPT);
    const m = String(text || '').match(/\{[\s\S]*\}/);
    let j;
    try { j = JSON.parse(m ? m[0] : ''); } catch { throw new Error('The answer could not be read. Try again.'); }
    const num = (v, a, b) => Math.max(a, Math.min(b, Math.round(Number(v) || 0)));
    return { suggestion: { uw: num(j.uw, 0, 100), brightness: num(j.brightness, -50, 50), contrast: num(j.contrast, -50, 50),
      saturation: num(j.saturation, -50, 50), warmth: num(j.warmth, -50, 50), tint: num(j.tint, -50, 50),
      note: String(j.note || '').replace(/\s+/g, ' ').trim().slice(0, 160) } };
  },
  'POST /api/thumb-time': async body => {
    const file = fileInFolder(body.name, { mustExist: body.t != null });
    if (mediaType(body.name) !== 'video') throw Object.assign(new Error('Only videos have a thumbnail frame'), { code: 400 });
    return { t: await setThumbTime(currentFolder, path.basename(file), body.t == null ? NaN : Number(body.t)) };
  },
  'POST /api/rotate': async body => {
    const file = fileInFolder(body.name, { mustExist: !!Number(body.value) });
    return { rotate: await setRotation(currentFolder, path.basename(file), body.value) };
  },
  'POST /api/scenes': async body => {
    const file = fileInFolder(body.name, { mustExist: Array.isArray(body.scenes) && body.scenes.length > 0 });
    if (mediaType(body.name) !== 'video') throw Object.assign(new Error('Scenes need a video'), { code: 400 });
    return { scenes: await writeScenes(file, Array.isArray(body.scenes) ? body.scenes : []) };
  },
  // Sent scenes in original quality, exported to a folder of the user's choice.
  'GET /api/originals': async () => ({
    dest: currentFolder ? exportDest(currentFolder) : null,
    ...(currentFolder ? await (async () => {
      const scenes = await sentScenes(), exported = await readExported(currentFolder);
      return { scenes: scenes.length, exported: scenes.filter(s => exported[s.file]).length };
    })() : { scenes: 0, exported: 0 }),
    job: originalsJob,
  }),
  'POST /api/originals/pick': async body => ({
    folder: await pickFolder(body.start || null, 'Choose the folder for the sent scenes in original quality', true),
  }),
  // Checks the folder before the export: { dest, need, free } (bytes; null if unknown).
  'POST /api/originals/check': async body => {
    if (!currentFolder) throw Object.assign(new Error('No journey is open'), { code: 400 });
    const dest = await checkExportDest(body.dest);
    const exported = body.again ? {} : await readExported(currentFolder);
    const todo = (await sentScenes()).filter(s => !exported[s.file] && !fs.existsSync(path.join(dest, s.file)));
    return { dest, scenes: todo.length, need: await scenesBytes(todo), free: await freeBytes(dest) };
  },
  'POST /api/originals/export': async body => {
    if (!currentFolder) throw Object.assign(new Error('No journey is open'), { code: 400 });
    if (!tool('ffmpeg')) throw Object.assign(new Error('ffmpeg is not installed on this PC, so the scenes can\'t be cut.'), { code: 400 });
    if (originalsJob && originalsJob.running) throw Object.assign(new Error('An export is running already.'), { code: 409 });
    const dest = await checkExportDest(body.dest);
    saveSettings({ exportDest: { ...(loadSettings().exportDest || {}), [currentFolder.toLowerCase()]: dest } });
    return { job: startOriginalsExport(dest, await sentScenes(), !!body.again) };
  },
  'POST /api/originals/stop': async () => {
    if (originalsJob && originalsJob.running) originalsJob.stopRequested = true;
    return { job: originalsJob };
  },
  'POST /api/originals/reveal': async () => {
    const dir = originalsJob ? originalsJob.dest : currentFolder && exportDest(currentFolder);
    if (dir) reveal(dir);
    return { ok: true };
  },
  'POST /api/reveal': async body => {
    const dir = body.release && currentFolder ? releaseDir(body.release, body.part || null)
      : body.releases && currentFolder ? releasesDir()
        : currentFolder;
    if (dir) reveal(dir);
    return { ok: true };
  },
  'GET /api/posts': async () => ({ data: currentFolder ? await readPosts(currentFolder) : null }),
  'POST /api/posts': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    if (!body.folder) throw Object.assign(new Error('Which folder? (folder is missing)'), { code: 400 });
    if (!isCurrentFolder(body.folder)) return { ok: false, ignored: true };
    // An object is saved; null (the page has no posts any more) removes the file;
    // anything else is a mistake and changes nothing.
    const data = body.data;
    if (data !== null && !(data && typeof data === 'object' && !Array.isArray(data))) {
      throw Object.assign(new Error('Posts must be an object'), { code: 400 });
    }
    await writePosts(currentFolder, data);
    return { ok: true };
  },
  'GET /api/place': async (body, url) => {
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!validGeo(lat, lon)) throw Object.assign(new Error('Invalid coordinates'), { code: 400 });
    // cached=1: answer only from places.json, never go online.
    if (url.searchParams.get('cached')) return { place: loadPlaces()[placeCacheKey(lat, lon)] || null, provider: placeProvider() };
    return { place: await lookupPlace(lat, lon), provider: placeProvider() };
  },
  'GET /api/area': async (body, url) => {
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!validGeo(lat, lon)) throw Object.assign(new Error('Invalid coordinates'), { code: 400 });
    if (url.searchParams.get('cached')) return { area: loadPlaces()[areaCacheKey(lat, lon)] || null };
    return { area: await lookupArea(lat, lon) };
  },
  'GET /api/nearby': async (body, url) => {
    const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
    if (!validGeo(lat, lon)) throw Object.assign(new Error('Invalid coordinates'), { code: 400 });
    if (url.searchParams.get('cached')) return { nearby: loadPlaces()[nearbyCacheKey(lat, lon)] || null };
    return { nearby: await lookupNearby(lat, lon) };
  },
  'GET /api/find-place': async (body, url) => {
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 200);
    if (!q) throw Object.assign(new Error('Type a place name'), { code: 400 });
    const place = await findPlace(q);
    if (!place || !validGeo(place.lat, place.lon)) throw Object.assign(new Error(`"${q}" was not found`), { code: 404 });
    return { place: { ...place, ...validGeo(place.lat, place.lon) } };
  },
  // The page only learns whether a key is saved, never the key itself.
  'GET /api/google-key': async () => ({ saved: !!googleKey() }),
  'POST /api/google-key': async body => {
    const key = String(body.key || '').trim();
    if (!key) {
      const s = loadSettings();
      delete s.googleMapsKey;
      writeSettings(s);
      return { saved: false };
    }
    if (!/^[A-Za-z0-9_-]{30,60}$/.test(key)) throw Object.assign(new Error('That does not look like a Google API key (it usually starts with "AIza" and has 39 characters).'), { code: 400 });
    saveSettings({ googleMapsKey: key });
    return { saved: true };
  },
  // The page learns which provider and model are set, never the key itself.
  'GET /api/ai-key': async () => {
    const s = loadSettings(), cfg = aiConfig();
    return { saved: !!cfg, provider: cfg ? cfg.provider : (AI_PROVIDERS[s.aiProvider] ? s.aiProvider : 'anthropic'),
      model: s.aiModel || '', providers: Object.fromEntries(Object.entries(AI_PROVIDERS).map(([k, v]) => [k, { label: v.label, model: v.model }])) };
  },
  'POST /api/ai-key': async body => {
    const key = String(body.key || '').trim();
    const s = loadSettings();
    if (body.remove) {
      delete s.aiKey; delete s.aiProvider; delete s.aiModel;
      writeSettings(s);
      return { saved: false };
    }
    const provider = String(body.provider || '');
    const p = AI_PROVIDERS[provider];
    if (!p) throw Object.assign(new Error('Choose a provider'), { code: 400 });
    const model = String(body.model || '').trim();
    if (model && !/^[A-Za-z0-9._:-]{2,80}$/.test(model)) throw Object.assign(new Error('That does not look like a model name'), { code: 400 });
    // Without a new key: keep the saved one if only the model changes for the same provider.
    if (!key && !(s.aiKey && s.aiProvider === provider)) throw Object.assign(new Error('Paste your API key first'), { code: 400 });
    if (key && !p.keyRe.test(key)) throw Object.assign(new Error(`That does not look like a key for ${p.label}.`), { code: 400 });
    saveSettings({ aiProvider: provider, aiModel: model || undefined, ...(key ? { aiKey: key } : {}) });
    return { saved: true, provider, model };
  },
  'GET /api/identify': async (body, url) => {
    const name = String(url.searchParams.get('name') || '');
    return { result: await knownSpecies(name, Number(url.searchParams.get('from')) || 0, Number(url.searchParams.get('to')) || 0) };
  },
  'POST /api/identify': async body => {
    const t = Math.max(0, Number(body.t) || 0);
    const place = String(body.place || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    return { result: await identifyAnimals(String(body.name || ''), t, place, !!body.again) };
  },
  // ----- releases -----
  'POST /api/spellcheck': async body => {
    const texts = Array.isArray(body.texts) ? body.texts.map(t => String(t || '')) : [];
    return { results: await checkSpelling(texts) };
  },
  'GET /api/releases': async () => ({ limits: releaseLimits(), releases: await listReleases() }),
  // Creates the folder of one part of a new release. An existing folder (a repeated
  // run of the same part) is reused; other releases are never touched.
  'POST /api/posts/prepare': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const dir = outDir(body);
    await fsp.mkdir(dir, { recursive: true });
    return { dir };
  },
  // Writes a part's release.json. Sizes, resolutions and lengths are measured from
  // the files themselves, so the manifest describes exactly what is in the folder.
  'POST /api/releases/manifest': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const dir = releaseDir(body.release, body.part);
    const m = body.manifest || {};
    const items = [];
    for (const it of Array.isArray(m.items) ? m.items : []) {
      const name = partFileName(it.file);
      const file = path.join(dir, name);
      const info = fs.existsSync(file) ? await probeFile(file) : {};
      items.push({ ...it, file: name, size: info.size || null, width: info.width || null, height: info.height || null,
        duration: it.type === 'video' ? info.duration || null : undefined, sentAt: it.sentAt || null });
    }
    const [, partNo, parts] = PART_RE.exec(body.part);
    const manifest = {
      kind: 'media-picker-release', version: 1, release: body.release, part: body.part,
      partNo: Number(partNo), parts: Number(parts), created: m.created || stampFromDate(new Date()),
      sourceFolder: currentFolder, limits: releaseLimits(), items,
    };
    const mfile = path.join(dir, RELEASE_FILE);
    await withLock(mfile, () => writeJsonAtomic(mfile, manifest));
    await writeReleaseOverview(body.release);
    return { manifest };
  },
  // Replaces one file of a part that is not sent yet (a post edited after the release
  // was made): new caption and/or new file. A replaced file with another name is
  // deleted; captions.txt is written again from the manifest.
  'POST /api/releases/item': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const dir = releaseDir(body.release, body.part);
    const mfile = path.join(dir, RELEASE_FILE);
    const it = await withLock(mfile, async () => {
      const m = JSON.parse(await fsp.readFile(mfile, 'utf8'));
      const i = m.items.findIndex(x => x.key === body.key);
      if (i < 0) throw Object.assign(new Error('Not in this part'), { code: 404 });
      const old = m.items[i];
      if (old.sentAt) throw Object.assign(new Error('Already sent; it can\'t be changed any more'), { code: 409 });
      if (Number(old.textsSent) > 0) {
        const out = Number(old.textsSent) === 1 ? 'The first part' : `The first ${old.textsSent} parts`;
        throw Object.assign(new Error(`${out} of this text went out already; it can't be changed any more`), { code: 409 });
      }
      const it = { ...(body.item || {}), key: old.key, n: old.n, sentAt: null };
      it.file = partFileName(it.file || old.file);
      const file = path.join(dir, it.file);
      if (!fs.existsSync(file)) throw Object.assign(new Error(`${it.file} is missing`), { code: 400 });
      const info = await probeFile(file);
      Object.assign(it, { size: info.size || null, width: info.width || null, height: info.height || null,
        duration: it.type === 'video' ? info.duration || null : undefined });
      m.items[i] = it;
      await writeJsonAtomic(mfile, m);
      if (it.file !== old.file) await fsp.rm(path.join(dir, path.basename(old.file)), { force: true });
      const lines = m.items.filter(x => x.caption).map(x => `${x.file.split('_')[0]}  (${x.file})\n${x.caption}\n`);
      const ctext = lines.join('\n');
      const cfile = path.join(dir, 'captions.txt');
      if (ctext.trim()) await writeFileAtomic(cfile, '\ufeff' + ctext.replace(/\r?\n/g, '\r\n'), 'utf8');
      else await fsp.rm(cfile, { force: true });
      return it;
    });
    await writeReleaseOverview(body.release);
    return { item: it };
  },
  // Marks posts of one part as sent (or not), with the time.
  // "It is there": the post that stopped publishing as uncertain did arrive. For a long
  // text in several statuses that is the part that was going out, not the whole post:
  // the next run continues with the part after it.
  'POST /api/publish/arrived': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const job = publishJob || lastPublishOutcome();
    const partOfText = job && !job.running && job.why === 'uncertain' && job.release === body.release && job.part === body.part &&
      job.failedKey === body.key && job.failedParts > 1 && job.failedPart < job.failedParts;
    if (partOfText) {
      await updateManifest(body.release, body.part, m => {
        const it = m.items.find(x => x.key === body.key);
        if (it) it.textsSent = Math.max(Number(it.textsSent) || 0, job.failedPart);
      });
      return { ok: true, textsSent: job.failedPart };
    }
    await markSent(body.release, body.part, [body.key], true);
    return { ok: true };
  },
  'POST /api/releases/sent': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    await markSent(body.release, body.part, Array.isArray(body.keys) ? body.keys : [], !!body.sent);
    return { ok: true };
  },
  // ----- publishing to WhatsApp Status (see publisher.js) -----
  'GET /api/publish/status': async () => ({
    browser: publisher.findBrowser() ? 'found' : 'missing',
    login: await publisher.loginState(),
    lastDialog: publisher.lastDialogText(),
    job: publishJob || lastPublishOutcome(),
  }),
  // Opens (or brings to the front) the WhatsApp Web window.
  'POST /api/publish/open': async () => {
    await publisher.open(WHATSAPP_PROFILE);
    return { login: await publisher.loginState() };
  },
  // Development aid: reads WhatsApp Web's text status editor without sending.
  'POST /api/publish/inspect-text': async () => {
    if (publishJob && publishJob.running) throw Object.assign(new Error('A part is being published'), { code: 409 });
    return publisher.inspectTextStatus();
  },
  // Development aid: a text post up to Send, never sent.
  'POST /api/publish/try-text': async body => {
    if (publishJob && publishJob.running) throw Object.assign(new Error('A part is being published'), { code: 409 });
    return publisher.tryTextStatus(String(body.text || ''), body.bg || null);
  },
  // Posts the not-yet-sent files of one part, in order, ticking each as sent.
  'POST /api/publish/start': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    if (publishJob && publishJob.running) throw Object.assign(new Error('A part is being published already'), { code: 409 });
    if (chatJob && chatJob.running) throw Object.assign(new Error('Files are being sent to a chat; wait until that is done'), { code: 409 });
    // Claimed before the first await, so two quick starts can't both run.
    const job = publishJob = {
      running: true, release: body.release, part: body.part, folder: currentFolder, total: 0, done: 0, dryRun: !!body.dryRun,
      current: null, currentKey: null, error: null, stopRequested: false, started: stampFromDate(new Date()),
      // For the user: note = { retry: n } (trying a post again) or { slow: true } (still
      // sending); after it stopped: failedKey, and why = 'uncertain' (Send was clicked,
      // unknown whether the post went out or whether it was recorded), 'closed' (the
      // WhatsApp window is gone), 'refused' (WhatsApp doesn't take the file) or 'error'.
      note: null, failedKey: null, why: null,
    };
    let items, dir;
    try {
      dir = releaseDir(body.release, body.part);
      const m = JSON.parse(await fsp.readFile(path.join(dir, RELEASE_FILE), 'utf8'));
      items = m.items.filter(i => !i.sentAt).map(i => ({
        file: partFileName(i.file), caption: i.caption || '', key: i.key, n: i.n, textsSent: i.textsSent || 0,
        // Text posts go out as WhatsApp text status (publisher.js), not as their picture.
        type: i.type, intro: !!i.intro, picture: !!(i.collage || i.mapsum), text: i.text, bg: i.bg,
      }));
      if (!items.length) throw Object.assign(new Error('Everything in this part is sent already'), { code: 400 });
      if ((await publisher.loginState()) !== 'ready') throw Object.assign(new Error('Sign in to WhatsApp Web first'), { code: 409 });
      // dryRun (testing): every step except Send, nothing is ticked; optional limit of posts.
      const limit = Number(body.limit);
      if (job.dryRun && Number.isInteger(limit) && limit > 0) items.splice(limit);
    } catch (err) {
      publishJob = null;
      throw err;
    }
    Object.assign(job, { total: items.length, current: items[0].file, currentKey: items[0].key });
    const dryRun = job.dryRun;
    // Recording a post must go to the journey it was published from.
    const sameJourney = () => {
      if (!currentFolder || !sameFolder(job.folder, currentFolder)) throw new Error('Another journey was opened while publishing');
    };
    (async () => {
      try {
        const res = await publisher.publish(items, dir, async item => {
          sameJourney();
          if (!dryRun) await markSent(job.release, job.part, [item.key], true);
          job.done++;
          job.current = items[job.done] ? items[job.done].file : null;
          job.currentKey = items[job.done] ? items[job.done].key : null;
        }, () => job.stopRequested, dryRun, n => { job.note = n; },
        (item, n) => { sameJourney(); return updateManifest(job.release, job.part, m => {
          const it = m.items.find(x => x.key === item.key);
          if (it) it.textsSent = n;
        }); },
        // before each post: noted on disk, so a crash in the middle still asks "Did it arrive?"
        item => { job.currentKey = item.key; return dryRun ? null : saveLastPublish(job); });
        job.stopped = res.stopped;
      } catch (err) {
        job.error = err.message || String(err);
        job.failedKey = err.item ? err.item.key : job.currentKey;
        if (err.parts > 1) Object.assign(job, { failedPart: err.part, failedParts: err.parts });
        job.why = err.closed ? 'closed' : err.uncertain ? 'uncertain' : /did not accept/i.test(job.error) ? 'refused' : 'error';
      } finally {
        job.running = false;
        job.current = null;
        job.note = null;
        job.finished = stampFromDate(new Date());
        saveLastPublish(job);
      }
    })();
    return { job };
  },
  // ----- sending files to a WhatsApp chat (a contact or group) -----
  // The chats whose name matches, as WhatsApp's search finds them; nothing is sent.
  'POST /api/chat/find': async body => {
    const name = String(body.name || '').trim();
    if (!name) throw Object.assign(new Error('Which contact or group?'), { code: 400 });
    whatsAppFree();
    if ((await publisher.loginState()) !== 'ready') throw Object.assign(new Error('Sign in to WhatsApp Web first'), { code: 409 });
    return { chats: await publisher.findChats(name) };
  },
  // The chats in WhatsApp's list (most recent first), for choosing one from a list.
  'POST /api/chat/list': async () => {
    whatsAppFree();
    if ((await publisher.loginState()) !== 'ready') throw Object.assign(new Error('Sign in to WhatsApp Web first'), { code: 409 });
    return { chats: await publisher.listChats() };
  },
  // Development aid: how WhatsApp Web's chat list and search look (nothing is clicked).
  'POST /api/chat/inspect': async () => {
    whatsAppFree();
    return publisher.inspectChats();
  },
  // Sends files of the journey to the chat with exactly this name (found with
  // /api/chat/find and confirmed by the user). Runs as a job; see /api/chat/status.
  'POST /api/chat/send': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const chat = String(body.chat || '').trim();
    if (!chat) throw Object.assign(new Error('Which chat? (chat is missing)'), { code: 400 });
    if (!Array.isArray(body.names) || !body.names.length) throw Object.assign(new Error('No files to send'), { code: 400 });
    whatsAppFree();
    const job = chatJob = { running: true, chat, total: body.names.length, sentFiles: 0, batches: 0, batchesDone: 0, error: null, uncertain: false, started: stampFromDate(new Date()) };
    let files;
    try {
      files = [];
      for (const n of body.names) {
        const full = fileInFolder(n, { mustExist: true });
        const kind = mediaType(full);
        if (!kind) throw Object.assign(new Error(`${n} is not a photo or video`), { code: 400 });
        files.push({ path: full, name: path.basename(full), type: kind, bytes: (await fsp.stat(full)).size });
      }
      if ((await publisher.loginState()) !== 'ready') throw Object.assign(new Error('Sign in to WhatsApp Web first'), { code: 409 });
    } catch (err) {
      chatJob = null;
      throw err;
    }
    job.batches = publisher.chatBatches(files).length;
    job.asFiles = files.filter(f => f.type === 'video' && f.bytes > 64 * 1024 * 1024).length;
    (async () => {
      try {
        await publisher.sendToChat(chat, files, {
          caption: String(body.caption || ''), dryRun: !!body.dryRun,
          onBatch: (n, batch) => { job.batchesDone = n; job.sentFiles += batch.files.length; },
        });
      } catch (err) {
        job.error = err.message || String(err);
        job.uncertain = !!err.uncertain;
      } finally {
        job.running = false;
        job.finished = stampFromDate(new Date());
        console.log(job.error ? `Sending to ${chat} stopped: ${job.error}` : `Sent ${job.sentFiles} files to ${chat}`);
      }
    })();
    return { job };
  },
  'GET /api/chat/status': async () => ({ job: chatJob }),
  // Stops after the post that is being sent right now.
  'POST /api/publish/stop': async () => {
    if (publishJob && publishJob.running) publishJob.stopRequested = true;
    return { job: publishJob };
  },
  'POST /api/posts/image': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    await writeFileAtomic(statusFile(body, body.file, '.jpg'), dataUrlBuffer(body.data, 'image/jpeg'));
    return { ok: true };
  },
  // Video posts can take minutes (4K drone footage). The request only starts a job
  // and answers at once; the page then asks /api/posts/video-job until it's done,
  // so a dropped connection can't lose a finished video.
  'POST /api/posts/video': async body => {
    const src = fileInFolder(body.source);
    if (mediaType(body.source) !== 'video') throw Object.assign(new Error('Not a video'), { code: 400 });
    const start = Number(body.start), end = Number(body.end);
    if (!(Number.isFinite(start) && Number.isFinite(end) && end > start)) throw Object.assign(new Error('Invalid scene'), { code: 400 });
    const ffmpeg = tool('ffmpeg');
    if (!ffmpeg) throw new Error('ffmpeg is not installed');
    const out = statusFile(body, body.file, '.mp4');
    // The same output already being made (a repeated start after a dropped
    // connection) is not started twice.
    for (const [id, j] of videoJobs) if (j.out === out && !j.done) return { job: id };
    const id = crypto.randomBytes(8).toString('hex');
    const job = { out, done: false, error: null, reused: null, started: Date.now() };
    videoJobs.set(id, job);
    const limits = releaseLimits();
    const speed = cleanSpeed(body.speed);
    (async () => {
      try {
        // Rendered earlier in exactly the same way: copy instead of rendering again.
        const { recipe } = await videoLook(src, { start, end, speed }, limits);
        const reuse = body.reuseBase ? await findReusableVideo(recipe, limits) : null;
        if (reuse && path.resolve(reuse) !== path.resolve(out)) {
          await fsp.copyFile(reuse, out);
          await recordRender(out, recipe);
          job.reused = path.relative(currentFolder, reuse);
          return;
        }
        await renderStatusVideo(src, { start, end, speed }, out, limits);
      } catch (err) {
        job.error = (err.stderr || err.message || '').trim().split('\n').pop() || 'ffmpeg failed';
      } finally {
        job.done = true;
        job.finished = Date.now();
      }
    })();
    return { job: id };
  },
  // Into how many posts each scene should go so it looks good within the size limit.
  // scenes: [{ id, source, start, end, speed }] -> { pieces: { id: n } }
  'POST /api/posts/video-pieces': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const limits = releaseLimits();
    const rotations = await readRotations(currentFolder), crops = await readCrops(currentFolder);
    const pieces = {};
    for (const sc of Array.isArray(body.scenes) ? body.scenes.slice(0, 200) : []) {
      const start = Number(sc.start), end = Number(sc.end), speed = cleanSpeed(sc.speed);
      if (!(Number.isFinite(start) && Number.isFinite(end) && end > start) || mediaType(sc.source) !== 'video') continue;
      const seconds = (end - start) / speed;
      let need = null;
      // Only worth measuring when a split is possible at all.
      if (seconds >= MIN_PIECE_SECONDS * 2) {
        try {
          const src = fileInFolder(sc.source), name = path.basename(src);
          need = await videoNeedK(src, start, end, limits, rotations[name] || 0, speed, crops[name] || null, await videoFps(src));
        } catch { /* not measurable: split by length only */ }
      }
      pieces[String(sc.id)] = videoPieces(seconds, need, limits);
    }
    return { pieces };
  },
  'GET /api/posts/video-job': async (body, url) => {
    const job = videoJobs.get(url.searchParams.get('id') || '');
    if (!job) throw Object.assign(new Error('Unknown video job'), { code: 404 });
    // Finished jobs are kept for a while, so a repeated question still gets the answer.
    for (const [id, j] of videoJobs) if (j.done && Date.now() - j.finished > 30 * 60000) videoJobs.delete(id);
    return { done: job.done, error: job.error, reused: job.reused };
  },
  // Original photo, unchanged (same file type), for posts without a 9:16 frame.
  'POST /api/posts/copy': async body => {
    const src = fileInFolder(body.source);
    if (mediaType(body.source) !== 'image') throw Object.assign(new Error('Not a photo'), { code: 400 });
    const out = statusFile(body, body.file, path.extname(src).toLowerCase());
    await fsp.copyFile(src, out);
    const st = await fsp.stat(src);
    await fsp.utimes(out, st.atime, st.mtime);
    return { ok: true };
  },
  'POST /api/posts/captions': async body => {
    if (!currentFolder) throw Object.assign(new Error('No folder is open'), { code: 400 });
    const file = path.join(outDir(body), 'captions.txt');
    const text = String(body.text || '');
    if (text.trim()) await writeFileAtomic(file, '﻿' + text.replace(/\r?\n/g, '\r\n'), 'utf8');
    else await fsp.rm(file, { force: true });
    return { ok: true };
  },
};

// ---------- who may talk to this server ----------
// The server listens on 127.0.0.1, but any web page open in the same browser could send
// it requests (cross-site requests, or DNS rebinding with another host name). So:
// - the Host header must be this server (stops DNS rebinding);
// - requests that the browser marks as coming from another site are refused;
// - API calls must come from the app's own page: they carry the header X-Wanderpost
//   (a page from another site can't set it without a CORS preflight, which this server
//   never allows), or, for navigator.sendBeacon, an Origin header of the app itself;
// - POST bodies must be JSON (Content-Type application/json).
function ownOrigins() {
  const port = server.address() && server.address().port;
  return new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
}

function guard(req, url) {
  const own = ownOrigins();
  const refuse = (msg, code = 403) => { throw Object.assign(new Error(msg), { code }); };
  if (!own.has(String(req.headers.host || '').toLowerCase())) refuse('Unknown host');
  const site = req.headers['sec-fetch-site'];
  // Opening the app from a link on another site is fine (a top-level page load of the page
  // itself); everything else from other sites is not.
  const pageLoad = req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && url.pathname === '/';
  if ((site === 'cross-site' || site === 'same-site') && !pageLoad) refuse('Requests from other sites are not allowed');
  const origin = req.headers.origin;
  let ownOrigin = false;
  if (origin) {
    try { ownOrigin = own.has(new URL(origin).host.toLowerCase()); } catch { /* "null" and the like */ }
    if (!ownOrigin) refuse('Requests from other sites are not allowed');
  }
  if (url.pathname.startsWith('/api/')) {
    if (req.headers['x-wanderpost'] !== '1' && !ownOrigin) refuse('Only the Wanderpost page may use the API');
    if (req.method === 'POST' && !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
      refuse('Requests must be JSON', 415);
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    guard(req, url);
    const handler = routes[`${req.method} ${url.pathname}`];
    if (handler) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      return sendJson(res, 200, await handler(body, url));
    }
    // A file of a release part, for the viewer (double-click a card in a release).
    if (url.pathname === '/release-file' && (req.method === 'GET' || req.method === 'HEAD')) {
      const q = url.searchParams;
      const name = path.basename(String(q.get('file') || ''));
      if (!name || name !== q.get('file')) throw Object.assign(new Error('Invalid file name'), { code: 400 });
      const dir = releaseDir(q.get('release'), q.get('part'));
      const file = path.join(dir, name);
      if (!fs.existsSync(file)) throw Object.assign(new Error('File not found'), { code: 404 });
      return await serveFile(req, res, file, MIME[path.extname(file).toLowerCase()]);
    }
    // A sent video for the show: a lighter copy if the original is heavy (see showVideo).
    if (url.pathname === '/show-file' && (req.method === 'GET' || req.method === 'HEAD')) {
      const q = url.searchParams;
      const name = path.basename(String(q.get('file') || ''));
      if (!name || name !== q.get('file')) throw Object.assign(new Error('Invalid file name'), { code: 400 });
      const file = path.join(releaseDir(q.get('release'), q.get('part')), name);
      if (!fs.existsSync(file)) throw Object.assign(new Error('File not found'), { code: 404 });
      return await serveFile(req, res, await showVideo(file), 'video/mp4');
    }
    // /daymap?w=480&h=600&p=lat,lon|lat,lon|… -> PNG (scale 2, so 960×1200 pixels)
    if (url.pathname === '/daymap' && req.method === 'GET') {
      const w = Number(url.searchParams.get('w')), h = Number(url.searchParams.get('h'));
      const pins = String(url.searchParams.get('p') || '').split('|').filter(Boolean).slice(0, 80)
        .map(s => s.split(',').map(Number)).map(([lat, lon]) => validGeo(lat, lon)).filter(Boolean);
      const [clat, clon] = String(url.searchParams.get('c') || '').split(',').map(Number);
      const z = Number(url.searchParams.get('z'));
      const c = url.searchParams.has('c') ? validGeo(clat, clon) : null;
      const view = c && Number.isInteger(z) && z >= 0 && z <= 21 ? { ...c, zoom: z } : null;
      const bare = url.searchParams.get('bare') === '1';
      if ((bare ? !view : !pins.length) || !(w >= 100 && w <= 640 && h >= 100 && h <= 640)) throw Object.assign(new Error('Invalid map request'), { code: 400 });
      return await serveFile(req, res, await getDayMap(pins, w, h, { route: url.searchParams.get('route') === '1', view, bare }), 'image/png');
    }
    if (url.pathname === '/thumb' && (req.method === 'GET' || req.method === 'HEAD')) {
      const file = fileInFolder(url.searchParams.get('name'));
      return await serveFile(req, res, await makeThumb(file, url.searchParams.get('t')), 'image/jpeg');
    }
    if (url.pathname === '/media' && (req.method === 'GET' || req.method === 'HEAD')) {
      const file = fileInFolder(url.searchParams.get('name'));
      return await serveFile(req, res, file, MIME[path.extname(file).toLowerCase()]);
    }
    if (url.pathname === '/preview' && (req.method === 'GET' || req.method === 'HEAD')) {
      const file = fileInFolder(url.searchParams.get('name'));
      return await serveFile(req, res, await makePreview(file), 'video/mp4');
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.join(PUBLIC_DIR, rel);
      if (file.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return await serveFile(req, res, file, MIME[path.extname(file).toLowerCase()]);
      }
    }
    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (res.headersSent) return res.destroy();
    // Our own errors carry an HTTP status as code; others (e.g. a failed ffmpeg run,
    // whose code is its exit code) are a plain 500.
    const status = Number.isInteger(err.code) && err.code >= 400 && err.code <= 599 ? err.code : 500;
    sendJson(res, status, { error: err.message || String(err) });
  }
});

// ---------- updating itself ----------
// The app follows changes to its own files, like Node's watch mode (node --watch), but
// it waits for a quiet moment:
// - files of the page (public\) changed: the open page notices (see /api/folder-version)
//   and reloads itself;
// - server.js, publisher.js or public\grade.js changed: this server stops with exit
//   code 75 and is started again by the small supervisor below. Not while a release is
//   being made or published, and not if the changed file has a syntax error.
const RESTART_CODE = 75;
const BOOT_ID = crypto.randomBytes(4).toString('hex');
let pageVersion = 0;
let restartWanted = false, restarting = false;

// The page's files with their size and time of change.
function publicSignature() {
  try {
    return fs.readdirSync(PUBLIC_DIR).sort().map(n => {
      const st = fs.statSync(path.join(PUBLIC_DIR, n));
      return `${n}:${st.size}:${st.mtimeMs}`;
    }).join('|');
  } catch {
    return '';
  }
}

function watchApp() {
  let pageTimer, serverTimer;
  const wantRestart = () => { clearTimeout(serverTimer); serverTimer = setTimeout(() => { restartWanted = true; }, 800); };
  try {
    // Windows also reports a file as changed when it was only read or scanned (virus
    // scanner, indexer): the page reloads only when a file's size or time really changed.
    let pageSig = publicSignature();
    fs.watch(PUBLIC_DIR, (event, name) => {
      if (['grade.js', 'textsplit.js'].includes(String(name || ''))) wantRestart(); // the server and publisher use them too
      clearTimeout(pageTimer);
      pageTimer = setTimeout(() => {
        const sig = publicSignature();
        if (sig !== pageSig) { pageSig = sig; pageVersion++; }
      }, 500);
    });
    fs.watch(APP_DIR, (event, name) => { if (['server.js', 'publisher.js'].includes(String(name || ''))) wantRestart(); });
    fs.watch(path.join(APP_DIR, 'lib'), (event, name) => { if (String(name || '').endsWith('.js')) wantRestart(); });
  } catch { /* not watchable: restart by hand as before */ }
  if (process.argv.includes('--child')) setInterval(tryRestart, 2000);
}

async function depsReady() {
  const check = () => run(process.execPath, [path.join(APP_DIR, 'tools', 'check-deps.js')], { cwd: APP_DIR }).then(() => true, () => false);
  if (await check()) return true;
  // npm comes with Node.js; its script sits next to node.exe (Windows) or in lib/ (Linux).
  const npmCli = [path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find(f => fs.existsSync(f));
  if (!npmCli) return false;
  console.log('Installing what the new version needs …');
  try { await run(process.execPath, [npmCli, 'install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: APP_DIR }); } catch (err) { logOnce('npm install', err); }
  return check();
}

async function tryRestart() {
  if (!restartWanted || restarting) return;
  if (publishJob && publishJob.running) return;
  for (const j of videoJobs.values()) if (!j.done) return;
  if (identifyJobs.size || previewJobs.size || thumbJobs.size) return;
  if (originalsJob && originalsJob.running) return;
  restarting = true;
  try {
    const files = ['server.js', 'publisher.js', path.join('public', 'grade.js'), path.join('public', 'textsplit.js'),
      ...fs.readdirSync(path.join(APP_DIR, 'lib')).filter(f => f.endsWith('.js')).map(f => path.join('lib', f))];
    for (const f of files) await run(process.execPath, ['--check', path.join(APP_DIR, f)]);
  } catch {
    console.log('A changed file has an error: staying on the running version until it changes again.');
    restartWanted = false;
    restarting = false;
    return;
  }
  // The new version may need a package that isn't installed yet (node --check doesn't
  // load modules): install it first, or stay on the running version.
  if (!(await depsReady())) {
    console.log('The new version needs packages that could not be installed: staying on the running version. Run "npm install" in the app folder.');
    restartWanted = false;
    restarting = false;
    return;
  }
  console.log('New version: restarting …');
  await publisher.close().catch(() => {});
  process.exit(RESTART_CODE);
}

// Started normally, this process only looks after the real server (a copy of itself
// with --child): when that one stops with RESTART_CODE it is started again.
// A crash is restarted too, after a pause that grows (1, 2, 4 … 60 s), unless it keeps
// crashing right after the start: then the supervisor gives up and says so.
function supervise() {
  const args = process.argv.slice(2);
  let crashes = 0;
  const start = again => {
    const began = Date.now();
    const child = spawn(process.execPath, [__filename, '--child', ...(again ? ['--no-browser'] : []), ...args], { stdio: 'inherit' });
    child.on('exit', (code, signal) => {
      if (code === RESTART_CODE) { crashes = 0; start(true); return; }
      if (code === 0 || signal === 'SIGINT' || signal === 'SIGTERM') process.exit(code || 0);
      crashes = Date.now() - began > 60000 ? 1 : crashes + 1;
      if (crashes > 5) { console.error('Wanderpost keeps stopping right after the start; giving up. See the messages above.'); process.exit(code == null ? 1 : code); }
      const wait = Math.min(60, 2 ** (crashes - 1));
      console.error(`Wanderpost stopped unexpectedly (code ${code}); starting again in ${wait} s …`);
      // Kept in a file too: the window with these messages may be closed by then.
      fs.appendFile(path.join(APP_DIR, 'wanderpost.log'), `${new Date().toISOString()} stopped unexpectedly (code ${code}, signal ${signal}); restart in ${wait} s\n`, () => {});
      setTimeout(() => start(true), wait * 1000);
    });
  };
  start(false);
}

// Is Wanderpost itself running on this port (started twice)?
async function wanderpostAt(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/folder-version`, { headers: { 'X-Wanderpost': '1' }, signal: AbortSignal.timeout(2000) });
    return res.ok && typeof (await res.json()).boot === 'string';
  } catch {
    return false;
  }
}

function listen(port) {
  server.removeAllListeners('listening'); // drop the handler from a port that was taken
  server.once('error', async err => {
    if (err.code === 'EADDRINUSE' && await wanderpostAt(port)) {
      // A second start would work on the same settings and journey files: show the
      // running one instead.
      console.log(`Wanderpost is already running at http://localhost:${port}/ (opening it).`);
      if (!process.argv.includes('--no-browser')) reveal(`http://localhost:${port}/`);
      setTimeout(() => process.exit(0), 500);
      return;
    }
    if (err.code === 'EADDRINUSE' && port < FIRST_PORT + 20) listen(port + 1);
    else { console.error(err.message); process.exit(1); }
  });
  server.listen(port, '127.0.0.1', () => {
    server.removeAllListeners('error');
    const url = `http://localhost:${port}/`;
    console.log(`Wanderpost is running at ${url}`);
    console.log('Close this window to stop it.');
    if (!process.argv.includes('--no-browser')) {
      reveal(url);
    }
  });
}

// Required by the tests (require('./server.js')), nothing starts: they get the helpers
// below and start the server themselves (test/helpers/server.js).
module.exports = {
  stamp, stampFromDate, localStampAt, dateFromName, parseIso6709, validGeo, cleanCrop, cleanSpeed, mediaType,
  parseAnimals, distM, osmKind, journeyName, pickFolderScript, sameFolder, videoBitrateK, videoPieces, statusVideoFilter,
  statusVideoArgs, shortSideFor, dataUrlBuffer, RELEASE_RE, PART_RE, DEFAULT_LIMITS, MIN_PIECE_SECONDS,
  partFileName, renderStatusVideo, tool, MB_BYTES,
};

if (require.main === module) (async () => {
  if (!process.argv.includes('--child') && !process.argv.includes('--no-restart')) { supervise(); return; }
  watchApp();
  cleanCache().catch(err => logOnce('cache cleanup', err));
  // A folder given on the command line opens directly (and its journey, if it has one);
  // otherwise the last journey. If its folder is missing, the page shows the journeys.
  const arg = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (arg) {
    await openFolder(arg).catch(err => console.log(err.message));
    const j = currentFolder && loadJourneys().find(x => sameFolder(x.folder, currentFolder));
    currentJourney = j ? j.id : null;
  } else {
    const last = loadSettings().lastJourney || (loadJourneys()[0] || {}).id;
    if (last) await openJourney(last).catch(err => console.log(err.message));
  }
  if (!tool('ffmpeg')) console.log('Note: ffmpeg was not found. Viewing and marking work, but scenes cannot be exported.');
  listen(FIRST_PORT);
})();
