'use strict';
// Status videos: the limits, into how many posts a scene goes, and the ffmpeg settings.

// Video size limits count 1 MB = 1,000,000 bytes, so 9.9 MB stays under "10 MB"
// however WhatsApp (or the browser upload) counts it.
const MB_BYTES = 1000 * 1000;

// WhatsApp Status limits (WhatsApp Help Center, where it is clear; otherwise the
// safer value). Can be overridden with "releaseLimits" in settings.json.
const DEFAULT_LIMITS = {
  maxVideoSeconds: 90,   // Status shows only the first 90 s
  maxVideoMB: 9.9,       // WhatsApp Web takes Status videos up to about 10 MB (tested); see MB_BYTES
  maxVideoSide: 1920,    // longest side of very wide or tall videos
  maxVideoShort: 720,    // 720p: WhatsApp shows Status videos at most at 720p (no HD for status)
  maxImageSide: 2560,    // longest side of photos
};

// Into how many posts a scene goes. At least what the 90 s limit asks for; more when
// the size limit leaves it too few bits to look good (up to about 7 Mbit/s is aimed
// for), as long as every piece stays at least 5 s long.
const MIN_PIECE_SECONDS = 5;

// A video post within the limits: H.264/AAC MP4, longest side at most maxVideoSide
// (never enlarged), bitrate capped so the file stays under maxVideoMB.
// The scene in its original format; WhatsApp fits it to the screen.
const TURN_FILTER = { 90: 'transpose=1,', 180: 'hflip,vflip,', 270: 'transpose=2,' };

// atempo works between 0.5 and 2, so 1/4 speed is two steps of 1/2.
const ATEMPO = { 0.75: 'atempo=0.75', 0.5: 'atempo=0.5', 0.25: 'atempo=0.5,atempo=0.5' };

// Slow motion: a scene can play at 3/4, 1/2 or 1/4 speed (1 = normal, not stored).
const SPEEDS = [1, 0.75, 0.5, 0.25];

const cleanSpeed = v => (SPEEDS.includes(Number(v)) ? Number(v) : 1);

// The shorter side is at most 720 px (maxVideoShort): WhatsApp has no HD for Status,
// so more pixels would only cost bits. Under 1.2 Mbit/s it is 480 px.
const shortSideFor = (kbps, limits) => (kbps < 1200 ? Math.min(480, limits.maxVideoShort || 480) : limits.maxVideoShort || 0);

// Highest video bitrate (kbit/s) that keeps a clip of this length under the size
// limit, leaving room for audio; capped at 8 Mbit/s, which is plenty for 720p.
function videoBitrateK(seconds, limits) {
  const bits = limits.maxVideoMB * MB_BYTES * 8 * 0.92;
  return Math.max(500, Math.min(8000, Math.floor(bits / 1000 / Math.max(1, seconds)) - 160));
}

function videoPieces(seconds, needK, limits) {
  let k = Math.ceil(seconds / limits.maxVideoSeconds);
  if (!needK) return k;
  const target = Math.min(needK * 0.9, 7000);
  while (videoBitrateK(seconds / k, limits) < target && seconds / (k + 1) >= MIN_PIECE_SECONDS) k++;
  return k;
}

// The picture part of a status video: turned, cropped, slowed down, at most 30 frames
// per second (60 fps costs twice the bits for little gain on a phone), scaled down.
// fps: frame rate of the original, if known.
function statusVideoFilter(limits, kbps, rotate, speed, crop, fps) {
  const side = limits.maxVideoSide;
  const short = shortSideFor(kbps, limits);
  const keep = `scale='min(iw,${side})':'min(ih,${side})':force_original_aspect_ratio=decrease:force_divisible_by=2` +
    (short ? `,scale='if(gt(iw,ih),-2,min(iw,${short}))':'if(gt(iw,ih),min(ih,${short}),-2)'` : '');
  const slow = (speed < 1 ? `setpts=PTS/${speed},` : '') + (fps && fps * speed > 31 ? 'fps=30,' : '');
  const cut = crop ? `crop=trunc(iw*${crop.w}/2)*2:trunc(ih*${crop.h}/2)*2:trunc(iw*${crop.x}):trunc(ih*${crop.y}),` : '';
  return `${TURN_FILTER[rotate] || ''}${cut}${slow}${keep}`;
}

function statusVideoArgs(src, start, end, out, limits, kbps, rotate = 0, speed = 1, audio = true, lut = null, crop = null, fps = null) {
  const picture = statusVideoFilter(limits, kbps, rotate, speed, crop, fps);
  // lut: the colour grade as a .cube file name (see gradeLutFile), applied to the scaled picture.
  // crop: fractions of the turned picture; even sizes, as H.264 needs them.
  let graph = `[0:v]${picture}${lut ? `,lut3d=file=${lut}` : ''},setsar=1,format=yuv420p[v]`;
  let audioMap = ['-map', '0:a:0?'];
  // Slowed down: the sound is stretched too (same pitch), so it stays in sync.
  if (speed < 1 && audio) {
    graph += `;[0:a:0]${ATEMPO[speed]}[a]`;
    audioMap = ['-map', '[a]'];
  }
  return ['-y', '-v', 'error', '-ss', String(start), '-t', String(end - start), '-i', src,
    '-filter_complex', graph,
    '-map', '[v]', ...audioMap, '-map_metadata', '0',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`,
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out];
}

// ---------- Show the journey: light copies of heavy videos ----------
// A sent video may be far heavier than a laptop plays smoothly full screen (phone videos
// sent in their original format: 1080×1920 at 60 frames per second, 15 Mbit/s). The
// show then plays a lighter copy: shorter side at most 720 px, at most 30 frames per
// second. Light videos play as they are.
const SHOW_COPY = { maxShort: 720, maxFps: 30, maxKbps: 6000 };

// info: { width, height (as shown), fps, kbps }. True when it is worth a lighter copy.
function needsShowCopy({ width, height, fps, kbps }) {
  const short = Math.min(width || 0, height || 0);
  return short > SHOW_COPY.maxShort || (fps || 0) > SHOW_COPY.maxFps + 1 || (kbps || 0) > SHOW_COPY.maxKbps;
}

// The ffmpeg arguments for that copy (H.264/AAC MP4 that starts playing at once).
function showCopyArgs(src, out, { width, height, fps }) {
  const portrait = (height || 0) > (width || 0);
  const scale = portrait ? `scale='min(${SHOW_COPY.maxShort},iw)':-2` : `scale=-2:'min(${SHOW_COPY.maxShort},ih)'`;
  const vf = (fps || 0) > SHOW_COPY.maxFps + 1 ? `${scale},fps=${SHOW_COPY.maxFps}` : scale;
  return ['-y', '-v', 'error', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out];
}

module.exports = { SHOW_COPY, needsShowCopy, showCopyArgs, MB_BYTES, DEFAULT_LIMITS, MIN_PIECE_SECONDS, TURN_FILTER, ATEMPO, SPEEDS, cleanSpeed, shortSideFor, videoBitrateK, videoPieces, statusVideoFilter, statusVideoArgs };
