'use strict';
// Rules of Wanderpost that don't need the page: days, map pins and links, counts, and
// how a release is cut into parts. Pure functions, so they are unit-tested
// (test/unit/rules.test.js). Used by the page (posts.js), where they are globals like
// in textsplit.js; in Node, module.exports.
(function (root) {
  // ---------- days ("YYYY-MM-DD") ----------
  function addDays(day, n) {
    const [y, m, d] = day.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  }
  function daysBetween(from, to) {
    const out = [];
    for (let d = from; d && d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
    return out;
  }
  // Monday of the week a day is in.
  function weekStart(day) {
    const [y, m, d] = day.split('-').map(Number);
    const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
    return addDays(day, -wd);
  }
  // "16.11." and "16.–22.11." / "30.11.–6.12." (German, for the audience)
  const shortDay = d => `${+d.slice(8, 10)}.${+d.slice(5, 7)}.`;
  function dayRangeDe(from, to) {
    if (!from) return '';
    if (!to || from === to) return shortDay(from);
    return from.slice(0, 7) === to.slice(0, 7) ? `${+from.slice(8, 10)}.–${shortDay(to)}` : `${shortDay(from)}–${shortDay(to)}`;
  }
  // ---------- map pins ----------
  // Spots closer than about 10 m are one pin.
  const pinKey = p => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
  const MAX_PINS = 60;

  // Many spots (a week): spots close together become one pin, closer ones first, until
  // the map has at most MAX_PINS (the map stays readable, the link short).
  function thinPins(pins, max = MAX_PINS) {
    for (const dec of [3, 2, 1]) {
      if (pins.length <= max) break;
      const seen = new Set();
      pins = pins.filter(p => {
        const k = `${p.lat.toFixed(dec)},${p.lon.toFixed(dec)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    return pins.slice(0, max);
  }

  // A short fingerprint of the spots on a map, to notice a change after a release was made.
  function mapSig(pins) {
    let h = 5381;
    for (const ch of (pins || []).map(pinKey).join('|')) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
    return `${(pins || []).length}:${h.toString(36)}`;
  }

  // Pins for the map page's link: like Google's polyline encoding (1e-5 degrees, deltas),
  // with a URL-safe alphabet so the link survives WhatsApp (docs/map/index.html decodes it).
  const PIN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function encodePins(pins) {
    let out = '', lat = 0, lon = 0;
    const put = d => {
      let v = d < 0 ? ~(d << 1) : d << 1;
      while (v >= 32) { out += PIN_ALPHABET[(v & 31) | 32]; v >>>= 5; }
      out += PIN_ALPHABET[v];
    };
    for (const p of pins) {
      const a = Math.round(p.lat * 1e5), o = Math.round(p.lon * 1e5);
      put(a - lat); put(o - lon);
      lat = a; lon = o;
    }
    return out;
  }
  function decodePins(s) {
    const pins = [];
    let i = 0, lat = 0, lon = 0;
    const get = () => {
      let v = 0, shift = 0, c;
      do { c = PIN_ALPHABET.indexOf(s[i++]); v |= (c & 31) << shift; shift += 5; } while (c >= 32);
      return v & 1 ? ~(v >> 1) : v >> 1;
    };
    while (i < s.length) { lat += get(); lon += get(); pins.push({ lat: lat / 1e5, lon: lon / 1e5 }); }
    return pins;
  }

  // ---------- counts ----------
  // Photos and videos in release items: a collage counts its photos, a video split into
  // several posts counts once.
  function mediaCount(items, sentOnly = false) {
    const c = { photos: 0, videos: 0, texts: 0 };
    const scenes = new Set();
    for (const i of items) {
      if (sentOnly && !i.sentAt) continue;
      if (i.type === 'image') c.photos++;
      else if (i.type === 'video') scenes.add(i.postKey || i.key);
      else if (i.collage) c.photos += (i.sources || []).length || 1;
      else c.texts++;
    }
    c.videos = scenes.size;
    return c;
  }
  const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

  // ---------- cutting a release ----------
  // The items of a release in posting order, told apart by these functions:
  //   isIntro(it): a day intro; isMedia(it): a photo or video; dayOf(it): its day;
  //   autoIntro(day): a new automatic intro for a day.

  // Intros with nothing after them (the next item is another intro, or none).
  function emptyIntros(items, { isIntro }) {
    return items.filter((it, i) => isIntro(it) && (!items[i + 1] || isIntro(items[i + 1])));
  }

  // The day a part begins in, or null when it begins with a day intro. Text posts in
  // front of it don't count: they take their day from the post before them, which for a
  // text at the very beginning is a post of an earlier release (so it would otherwise
  // open the part with "Fortsetzung" of a long-gone day).
  function partStartDay(items, i, { isIntro, isMedia, dayOf }) {
    for (let j = i; j < items.length; j++) {
      if (isIntro(items[j])) return null;
      if (isMedia(items[j])) return dayOf(items[j]) || null;
    }
    return null;
  }

  // The parts of a release. Every part starts with a day intro (an automatic one when it
  // begins in the middle of a day) and no part ends with one. Publishing posts one file
  // at a time, so new releases have one part (max = Infinity); older releases were made
  // in parts of 30.
  function releaseParts(allItems, how, max = Infinity) {
    const drop = new Set(emptyIntros(allItems, how));
    const items = allItems.filter(it => !drop.has(it));
    const parts = [];
    let i = 0;
    while (i < items.length) {
      const part = [];
      const day = partStartDay(items, i, how);
      if (day) part.push(how.autoIntro(day));
      while (i < items.length && part.length < max) part.push(items[i++]);
      // An intro at the end goes to the next part, together with its day.
      while (part.length > 1 && i < items.length && how.isIntro(part[part.length - 1])) {
        part.pop();
        i--;
      }
      parts.push(part);
    }
    if (!parts.length) parts.push([]);
    return parts.map((p, k) => ({ name: `part ${k + 1} of ${parts.length}`, items: p }));
  }

  // ---------- the main places of a journey ----------
  // From the locations of all photos and videos (points: { lat, lon, t: "YYYY-MM-DD…" },
  // any order) the stops of the journey, in the order they were visited:
  // [{ lat, lon, from, to, days, count }]. Points within radiusKm of a stop one after the
  // other belong to it; a short trip away and back the same day or the next (snorkeling
  // around Komodo from Labuan Bajo) counts to the stop around it; stops of a few photos
  // on a single day (a stopover) are left out once there are other stops; at most max
  // stops, those with the most days.
  const kmBetween = (a, b) => {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };

// The name a journey's main place gets: its island, else its town, else its region.
// area: { island, town, region } from /api/area.
const areaName = area => (area && (area.island || area.town || area.region)) || '';

// Places you add to a journey's route go where they make the shortest detour (between
// the two neighbours they are nearest to, or at an end). route, added: [{ lat, lon }].
function insertStops(route, added) {
  const out = route.slice();
  for (const a of added) {
    let best = 0, cost = Infinity;
    for (let i = 0; i <= out.length; i++) {
      const prev = out[i - 1], next = out[i];
      const c = (prev ? kmBetween(prev, a) : 0) + (next ? kmBetween(a, next) : 0) - (prev && next ? kmBetween(prev, next) : 0);
      if (c < cost) { cost = c; best = i; }
    }
    out.splice(best, 0, a);
  }
  return out;
}

// ---------- map view (Web Mercator, as Google's static maps draw it) ----------
// The map's center and zoom are worked out here instead of by Google, so the page
// knows where each pin is on the picture (click a pin to leave it off the map).
// w, h: the map's size in Google's pixels (before scale=2); 256 px is the world at zoom 0.
const mercX = lon => (lon + 180) / 360;
const mercY = lat => {
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const unMercY = y => (360 / Math.PI) * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - 90;
// The largest zoom at which all pins fit, with room for the markers at the edges.
function mapView(pins, w, h, { route = false } = {}) {
  if (!pins.length) return null;
  const xs = pins.map(p => mercX(p.lon)), ys = pins.map(p => mercY(p.lat));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const center = { lat: Math.round(unMercY((y0 + y1) / 2) * 1e5) / 1e5, lon: Math.round(((x0 + x1) / 2 * 360 - 180) * 1e5) / 1e5 };
  if (pins.length === 1 || (x1 - x0 < 1e-9 && y1 - y0 < 1e-9)) return { ...center, zoom: route ? 8 : 12 };
  const mx = 30, top = 50, bottom = 20;      // a marker stands up to ~45 px above its spot
  const zx = x1 > x0 ? Math.log2((w - 2 * mx) / ((x1 - x0) * 256)) : 21;
  const zy = y1 > y0 ? Math.log2((h - top - bottom) / ((y1 - y0) * 256)) : 21;
  return { ...center, zoom: Math.max(1, Math.min(16, Math.floor(Math.min(zx, zy)))) };
}
// Where a pin is on that map, in its pixels (0,0 at the top left).
function mapPoint(view, w, h, p) {
  const k = 256 * 2 ** view.zoom;
  return { x: w / 2 + (mercX(p.lon) - mercX(view.lon)) * k, y: h / 2 + (mercY(p.lat) - mercY(view.lat)) * k };
}
// The place at a point of that map (the other way round from mapPoint).
function mapLatLon(view, w, h, x, y) {
  const k = 256 * 2 ** view.zoom;
  const mx = mercX(view.lon) + (x - w / 2) / k, my = mercY(view.lat) + (y - h / 2) / k;
  return { lat: unMercY(my), lon: ((mx * 360 + 360) % 360) - 180 };
}
// The view zoomed by dz steps so the place under (x, y) stays where it is (mouse wheel).
function zoomAround(view, w, h, x, y, dz) {
  const zoom = Math.max(1, Math.min(18, view.zoom + dz));
  if (zoom === view.zoom) return view;
  const k = 256 * 2 ** zoom, p = mapLatLon(view, w, h, x, y);
  const cx = mercX(p.lon) - (x - w / 2) / k, cy = mercY(p.lat) - (y - h / 2) / k;
  return { lat: round5(unMercY(cy)), lon: round5(((cx * 360 + 360) % 360) - 180), zoom };
}
// The view moved by dragging the map dx, dy pixels (the map follows the mouse).
function panBy(view, w, h, dx, dy) {
  const c = mapLatLon(view, w, h, w / 2 - dx, h / 2 - dy);
  return { lat: round5(c.lat), lon: round5(c.lon), zoom: view.zoom };
}
const round5 = v => Math.round(v * 1e5) / 1e5;
// The pin a click at (x, y) on the map is on: its marker stands above its spot.
// Index into pins, or -1.
// head: how far above its spot a marker's head is; on a tie the pin drawn last (on top) wins.
function pinAtPoint(view, w, h, pins, x, y, reach = 22, head = 18) {
  let best = -1, bestD = Infinity;
  pins.forEach((p, i) => {
    const q = mapPoint(view, w, h, p);
    const d = Math.hypot(x - q.x, y - (q.y - head));
    if (d < reach && d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

// The days a journey ran: from its first to its last photo or video with a location.
// Files without one before or after (screenshots, downloads, photos from home before
// leaving) don't stretch it; with no location at all, every day with a file counts.
// files: [{ t: 'YYYY-MM-DD…', geo }]
function journeyDays(files) {
  const dayOf = f => (f.t || '').slice(0, 10);
  const all = [...new Set(files.map(dayOf).filter(Boolean))].sort();
  const located = files.filter(f => f.geo).map(dayOf).filter(Boolean).sort();
  if (!located.length) return all;
  const from = located[0], to = located[located.length - 1];
  return all.filter(d => d >= from && d <= to);
}

  function journeyStops(points, { radiusKm = 30, max = 12, minCount = 5 } = {}) {
    const pts = points.filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.t)
      .slice().sort((a, b) => a.t.localeCompare(b.t));
    const stop = p => ({ pts: [p], lat: p.lat, lon: p.lon });
    const add = (s, p) => {
      s.pts.push(p);
      s.lat += (p.lat - s.lat) / s.pts.length;
      s.lon += (p.lon - s.lon) / s.pts.length;
    };
    const merge = (into, from) => { for (const p of from.pts) add(into, p); };
    const days = s => new Set(s.pts.map(p => p.t.slice(0, 10)));
    // 1. One after the other: near the current stop, or a new one.
    let stops = [];
    for (const p of pts) {
      const cur = stops[stops.length - 1];
      if (cur && kmBetween(cur, p) <= radiusKm) add(cur, p); else stops.push(stop(p));
    }
    // 2. Short trips away and back (at most two days) count to the stop they started from.
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 1; i < stops.length - 1; i++) {
        const [a, b, c] = [stops[i - 1], stops[i], stops[i + 1]];
        if (days(b).size <= 2 && kmBetween(a, c) <= radiusKm) {
          a.pts.push(...b.pts);   // the trip counts, but the place stays where it was
          merge(a, c);
          stops.splice(i, 2);
          changed = true;
          break;
        }
      }
    }
    // 3. Stopovers (a few photos on one day) are no main places, unless that is all.
    const main = stops.filter(s => s.pts.length >= minCount || days(s).size > 1);
    if (main.length) stops = main;
    // 4. The ones with the most days, still in their order.
    if (stops.length > max) {
      const keep = new Set(stops.slice().sort((a, b) => days(b).size - days(a).size || b.pts.length - a.pts.length).slice(0, max));
      stops = stops.filter(s => keep.has(s));
    }
    return stops.map(s => {
      const d = [...days(s)].sort();
      return { lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), from: d[0], to: d[d.length - 1], days: d.length, count: s.pts.length };
    });
  }

  // ---------- posts out of time order ----------
  // Posts can be dragged out of time order (e.g. all hotel pictures together). In place
  // are the most posts that are still in time order (the longest such sequence); the
  // others are out of order. A text post (no day of its own, '') goes with the post before
  // it; day intros (fixed) are always in place.
  // days: each post's own day ("YYYY-MM-DD" or ''). Returns for each post whether it is
  // out of order, and the day it is released under: its own, or for posts out of order
  // the day of the post in place before them (at the start: of the first one in place).
  function timeOrder(days, fixed = []) {
    const idx = days.map((d, i) => i).filter(i => days[i] && !fixed[i]);
    // Longest non-decreasing subsequence of the days, O(n log n).
    const tails = [], tailAt = [], prev = new Array(days.length).fill(-1);
    for (const i of idx) {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] <= days[i]) lo = mid + 1; else hi = mid; }
      if (lo > 0) prev[i] = tailAt[lo - 1];
      tails[lo] = days[i];
      tailAt[lo] = i;
    }
    const inPlace = new Set();
    for (let i = tails.length ? tailAt[tails.length - 1] : -1; i >= 0; i = prev[i]) inPlace.add(i);
    const out = [];
    let lastMoved = false;
    for (let i = 0; i < days.length; i++) {
      const moved = days[i] ? !fixed[i] && !inPlace.has(i) : lastMoved;
      out.push(moved);
      lastMoved = moved;
    }
    const firstDay = days.find((d, i) => d && (fixed[i] || inPlace.has(i))) || days.find(Boolean) || '';
    let last = firstDay;
    const day = days.map((d, i) => {
      if (d && !out[i]) last = d;
      return last;
    });
    return { day, moved: out };
  }

  const api = {
    timeOrder, journeyStops, journeyDays, kmBetween, mapView, mapPoint, mapLatLon, zoomAround, panBy, pinAtPoint, areaName, insertStops,
    addDays, daysBetween, weekStart, shortDay, dayRangeDe,
    pinKey, MAX_PINS, thinPins, mapSig, PIN_ALPHABET, encodePins, decodePins,
    mediaCount, plural, emptyIntros, partStartDay, releaseParts,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof window !== 'undefined' ? window : globalThis);
