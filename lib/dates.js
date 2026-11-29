'use strict';
// Dates as local "YYYY-MM-DDTHH:MM:SS" strings, and positions.
const tzLookup = require('tz-lookup');

const pad = n => String(n).padStart(2, '0');

// All dates are kept as local "YYYY-MM-DDTHH:MM:SS" strings, so they sort as text
// and group by day without time zone surprises.
function stamp(y, mo, d, h = 0, mi = 0, s = 0) {
  [y, mo, d, h, mi, s] = [y, mo, d, h, mi, s].map(Number);
  if (!(y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h < 24 && mi < 60 && s < 60)) return null;
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}`;
}

function stampFromDate(dt) {
  if (isNaN(dt)) return null;
  return stamp(dt.getFullYear(), dt.getMonth() + 1, dt.getDate(), dt.getHours(), dt.getMinutes(), dt.getSeconds());
}

// The local time at a place (time zone from its coordinates, offline), or in the PC's
// time zone when the place is unknown.
function localStampAt(dt, geo) {
  if (Number.isNaN(dt.getTime())) return null;
  let zone = null;
  if (geo) { try { zone = tzLookup(geo.lat, geo.lon); } catch { /* at sea, or outside the table */ } }
  if (!zone) return stampFromDate(dt);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(dt).map(p => [p.type, p.value]));
  return stamp(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second);
}

// ISO 6709 as phones write it in videos, e.g. "-08.4729+115.5325/" or "+37.7749-122.4194+010.000/".
function parseIso6709(s) {
  const m = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(String(s || ''));
  return m ? validGeo(parseFloat(m[1]), parseFloat(m[2])) : null;
}

function validGeo(lat, lon) {
  // 0,0 is what some cameras write when they had no GPS fix.
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
}

// Phone and WhatsApp file names often carry the date, e.g. IMG_20260712_100215.jpg,
// PXL_20260712_100215123.mp4 or IMG-20260712-WA0001.jpg.
function dateFromName(name) {
  let m = /(?:^|\D)(20\d{2})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})/.exec(name);
  if (m && stamp(...m.slice(1))) return stamp(...m.slice(1));
  m = /(20\d{2})-(\d{2})-(\d{2})[ _](\d{2})[.\-:](\d{2})[.\-:](\d{2})/.exec(name);
  if (m && stamp(...m.slice(1))) return stamp(...m.slice(1));
  m = /-(20\d{2})(\d{2})(\d{2})-WA\d+/i.exec(name);
  if (m) return stamp(...m.slice(1));
  return null;
}

module.exports = { pad, stamp, stampFromDate, localStampAt, parseIso6709, validGeo, dateFromName };
