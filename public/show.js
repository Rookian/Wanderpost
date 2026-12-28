'use strict';
// ---------- Show the journey ----------
// Every post that was sent to WhatsApp, in the order of the releases, full screen and
// one after the other like WhatsApp Status: to show the journey to friends again.
// Click the right side (or →) for the next post, the left side (or ←) for the one before;
// hold the mouse to pause, Space pauses too; ↑/↓ jump between releases; Esc ends it.

const SHOW_SECONDS = { image: 5, text: 6 }; // how long a photo or a text post stays (WhatsApp: about 5 s)
const show = { blobs: new Map(), ahead: new Map(), movedAt: -Infinity, settle: 0, ready: false, list: [], i: 0, paused: false, held: false, elapsed: 0, last: 0, raf: 0, ownsFullscreen: false, muted: false };

// Every sent post: { item, r, p, src, day }, in the order of the releases and their parts.
function sentPostsInOrder() {
  const out = [];
  for (const r of posts.releases) {
    for (const p of r.parts) {
      const days = itemDays(p.items);
      p.items.forEach((item, k) => {
        if (!item.sentAt) return;
        // sound=1: a video without a sound track gets a silent one, or Chrome keeps stopping
        // it (see withSound in server.js).
        const src = releaseFileUrl(r.release, p.part, item.file) + (item.type === 'video' ? '&sound=1' : '');
        out.push({ item, r, p, day: days[k], src });
      });
    }
  }
  return out;
}

// Starts the show at the first sent post of release r (part p), or at the very start.
function openShow(r = null, p = null) {
  const list = sentPostsInOrder();
  if (!list.length) { toast('No post was sent yet'); return; }
  show.list = list;
  const at = list.findIndex(x => (!r || x.r === r) && (!p || x.p === p));
  show.paused = show.held = false;
  holdBackgroundLoads(true);
  $('#showDlg').showModal();
  show.ownsFullscreen = false;
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => { show.ownsFullscreen = true; }).catch(() => {});
  }
  showAt(Math.max(0, at));
  cancelAnimationFrame(show.raf);
  show.last = performance.now();
  show.raf = requestAnimationFrame(showTick);
}

function closeShow() {
  cancelAnimationFrame(show.raf);
  clearTimeout(show.settle);
  clearStage();
  dropShowLoads();
  if ($('#showDlg').open) $('#showDlg').close();
  if (show.ownsFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  show.ownsFullscreen = false;
  holdBackgroundLoads(false);
}

// While the show runs, the page behind it loads nothing: the browser fetches at most six
// files at a time from Wanderpost, and hundreds of thumbnails and full-size photos still
// on their way kept the show's video waiting ("Loading the video …") or starved it while
// playing (it stopped every few frames). Pictures not loaded yet are let go and come back
// when the show ends; the views are hidden, so no new ones start.
function holdBackgroundLoads(on) {
  // Where the views were scrolled to, as hiding them can lose it.
  if (on) show.scrolls = [...document.querySelectorAll('main, main *')].filter(e => e.scrollTop > 0).map(e => [e, e.scrollTop]);
  document.body.classList.toggle('showing', on);
  if (!on) for (const [e, top] of show.scrolls || []) e.scrollTop = top;
  for (const img of document.querySelectorAll(on ? 'img:not(#showDlg img)' : 'img[data-held-src]')) {
    if (on) {
      if (img.complete || !img.getAttribute('src')) continue;
      img.dataset.heldSrc = img.getAttribute('src');
      img.removeAttribute('src');
    } else {
      img.setAttribute('src', img.dataset.heldSrc);
      delete img.dataset.heldSrc;
    }
  }
}

// The posts of the release the current one belongs to (the bars at the top).
const showGroup = i => {
  const r = show.list[i].r;
  let a = i, b = i;
  while (a > 0 && show.list[a - 1].r === r) a--;
  while (b < show.list.length - 1 && show.list[b + 1].r === r) b++;
  return [a, b];
};

// Skipping quickly (posts less than this many ms apart) only moves the counter; the post
// it stops at is loaded, not every one on the way.
const SHOW_SETTLE = 150;

let loadingTimer = 0;
function showLoading(on) {
  clearTimeout(loadingTimer);
  if (on) loadingTimer = setTimeout(() => { $('#showLoading').hidden = false; }, 600); else $('#showLoading').hidden = true;
}

// Takes the current post off the stage and ends its download.
function clearStage() {
  showLoading(false);
  for (const n of $('#showStage').children) {
    if (n.tagName === 'VIDEO') { reportPlayback(n); n.pause(); n.removeAttribute('src'); n.load(); } else n.removeAttribute('src');
  }
  $('#showStage').replaceChildren();
}

// Cancels the downloads of (and frees) every post not in keep, a set of addresses.
function dropShowLoads(keep = new Set()) {
  for (const [src, b] of show.blobs) {
    if (keep.has(src)) continue;
    show.blobs.delete(src);
    b.abort.abort();
    b.url.then(u => URL.revokeObjectURL(u)).catch(() => {});
  }
  for (const [src, img] of show.ahead) {
    if (keep.has(src)) continue;
    show.ahead.delete(src);
    img.removeAttribute('src');
  }
}

function showAt(i) {
  if (i < 0) i = 0;
  if (i >= show.list.length) { closeShow(); return; }
  show.i = i;
  show.elapsed = 0;
  show.ready = false;
  // Going to another post plays it, also after a pause.
  show.paused = show.held = false;
  clearStage();
  dropShowLoads(new Set(show.list.slice(Math.max(0, i - 1), i + 5).map(n => n.src)));
  showInfo(i);
  clearTimeout(show.settle);
  const now = performance.now(), fast = now - show.movedAt < SHOW_SETTLE;
  show.movedAt = now;
  if (fast) show.settle = setTimeout(() => loadPost(i), SHOW_SETTLE); else loadPost(i);
}

// Loads post i onto the stage, then the ones after it.
function loadPost(i) {
  const x = show.list[i];
  let node;
  if (x.item.type === 'video') {
    // The whole video is loaded first and plays from memory, so nothing on the way
    // (the disk, the local server) can make it stop halfway.
    node = el('video', { playsinline: '', preload: 'auto' });
    node.muted = show.muted;
    node.showLog = { file: x.item.file, t0: performance.now(), ev: [] };
    for (const name of ['loadeddata', 'playing', 'waiting', 'stalled', 'pause', 'seeking', 'ended', 'error']) {
      node.addEventListener(name, () => node.showLog.ev.push(`${name}@${node.currentTime.toFixed(2)}/${((performance.now() - node.showLog.t0) / 1000).toFixed(2)}s`));
    }
    // "Loading …" while it loads or waits, but not for a moment's wait: that would flicker.
    showLoading(true);
    for (const name of ['playing', 'loadeddata', 'pause']) node.addEventListener(name, () => showLoading(false));
    node.addEventListener('waiting', () => showLoading(true));
    node.addEventListener('ended', () => { if (show.list[show.i] === x) showAt(show.i + 1); });
    node.addEventListener('error', () => { if (show.list[show.i] === x) toast(`${x.item.file} can't be played`); });
    show.ready = true;
    showVideoUrl(x.src).then(url => {
      if (show.list[show.i] !== x || !node.isConnected) return;
      node.src = url;
      // Paused while it loaded: showTick starts it when playing goes on.
      if (show.paused || show.held) node.pausedByShow = true; else node.play().catch(() => {});
    }).catch(err => { if (show.list[show.i] === x) toast(`${x.item.file}: ${err.message}`); });
  } else {
    node = el('img', { alt: x.item.text || x.item.caption || '' });
    // Its time runs from when it can be seen, not from when it was asked for.
    const seen = () => { if (node.isConnected) show.ready = true; };
    node.addEventListener('load', seen);
    node.addEventListener('error', seen);
    node.src = x.src;
  }
  $('#showStage').replaceChildren(node);
  loadAhead(i);
}

// The next picture and the next two videos are loaded already, so they show at once
// (after the current video, so they don't hold it up).
function loadAhead(i) {
  const x = show.list[i];
  const ahead = () => {
    if (show.i !== i || !$('#showDlg').open) return;
    const next = show.list[i + 1];
    if (next && next.item.type !== 'video' && !show.ahead.has(next.src)) {
      const img = new Image();
      img.src = next.src;
      show.ahead.set(next.src, img);
    }
    show.list.slice(i + 1, i + 5).filter(n => n.item.type === 'video').slice(0, 2).forEach(n => showVideoUrl(n.src).catch(() => {}));
  };
  if (x.item.type === 'video') showVideoUrl(x.src).then(ahead, ahead); else ahead();
}

// Caption, title, count and bars of post i.
function showInfo(i) {
  const x = show.list[i];
  // The caption as WhatsApp shows it, under the picture.
  const cap = (x.item.caption || '').trim();
  $('#showCaption').textContent = cap;
  $('#showCaption').hidden = !cap;
  const [a, b] = showGroup(i);
  const day = x.day ? parseStamp(x.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  $('#showTitle').textContent = `Release ${releaseTitle(x.r.release)}${day ? ' · ' + day : ''}`;
  $('#showCount').textContent = `${i + 1} / ${show.list.length}`;
  $('#showBars').replaceChildren(...Array.from({ length: b - a + 1 }, (_, k) =>
    el('span', { class: a + k < i ? 'done' : '' }, el('i'))));
  showPauseButton();
}

// A video as an object URL of the whole file in memory (loaded once while near).
function showVideoUrl(src) {
  if (!show.blobs.has(src)) {
    const abort = new AbortController();
    const url = fetch(src, { priority: 'high', signal: abort.signal }).then(res => {
      if (!res.ok) throw new Error(`could not load (${res.status})`);
      return res.blob();
    }).then(b => URL.createObjectURL(b));
    const entry = { url, abort };
    show.blobs.set(src, entry);
    url.catch(() => { if (show.blobs.get(src) === entry) show.blobs.delete(src); });
  }
  return show.blobs.get(src).url;
}

// How a video played (events, dropped frames), into show-playback.log next to Wanderpost,
// to find out why videos stop on some computers.
function reportPlayback(v) {
  const l = v.showLog;
  if (!l || l.sent) return;
  l.sent = true;
  const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : {};
  api('/api/show-log', { file: l.file, at: v.currentTime, duration: v.duration, size: `${v.videoWidth}x${v.videoHeight}`,
    dropped: `${q.droppedVideoFrames}/${q.totalVideoFrames}`, events: l.ev.slice(0, 60), fullscreen: !!document.fullscreenElement,
    agent: navigator.userAgent }).catch(() => {});
}

// The bar of the current post fills while it is shown; then the next one comes.
function showTick(now) {
  if (!$('#showDlg').open) return;
  const dt = now - show.last;
  show.last = now;
  const x = show.list[show.i];
  let frac = 0;
  if (x) {
    if (x.item.type === 'video') {
      const v = $('#showStage video');
      if (v) {
        if ((show.paused || show.held) && !v.paused) { v.pause(); v.pausedByShow = true; }
        // Resumed only when the show had paused it (not on every frame).
        if (!show.paused && !show.held && v.pausedByShow && v.src) { v.pausedByShow = false; v.play().catch(() => {}); }
        frac = v.duration ? v.currentTime / v.duration : 0;
      }
    } else {
      if (!show.paused && !show.held && show.ready) show.elapsed += dt;
      const total = (SHOW_SECONDS[x.item.type] || SHOW_SECONDS.image) * 1000;
      frac = show.elapsed / total;
      if (frac >= 1) { showAt(show.i + 1); frac = 0; }
    }
  }
  const bar = $('#showBars span:not(.done) i');
  if (bar) bar.style.width = `${Math.min(100, frac * 100)}%`;
  show.raf = requestAnimationFrame(showTick);
}

function showPauseButton() {
  $('#showPause').replaceChildren(show.paused ? '▶' : '❚❚');
  $('#showPause').title = show.paused ? 'Play (Space)' : 'Pause (Space)';
  $('#showMute').replaceChildren(show.muted ? '🔇' : '🔊');
  $('#showPaused').hidden = !show.paused;
}
function toggleShowPause() { show.paused = !show.paused; showPauseButton(); }
function toggleShowMute() {
  show.muted = !show.muted;
  const v = $('#showStage video');
  if (v) v.muted = show.muted;
  showPauseButton();
}

// To the first post of the release before or after the current one.
function showRelease(dir) {
  const [a, b] = showGroup(show.i);
  if (dir > 0) showAt(b + 1 < show.list.length ? b + 1 : b);
  else showAt(show.i > a ? a : a > 0 ? showGroup(a - 1)[0] : 0);
}

function initShow() {
  const dlg = $('#showDlg'), stage = $('#showTap');
  dlg.addEventListener('close', closeShow);
  $('#showClose').addEventListener('click', closeShow);
  $('#showPause').addEventListener('click', toggleShowPause);
  $('#showMute').addEventListener('click', toggleShowMute);
  // A short click: left third back, elsewhere on; holding pauses, as in WhatsApp.
  let down = null, holdTimer = 0;
  stage.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    down = { t: performance.now(), x: ev.clientX };
    // Let go anywhere, also outside: otherwise the hold would never end.
    try { stage.setPointerCapture(ev.pointerId); } catch { /* a pointer already gone */ }
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { show.held = true; }, 250);
  });
  const up = ev => {
    clearTimeout(holdTimer);
    const was = down;
    down = null;
    if (show.held) { show.held = false; return; }
    if (!was || ev.type !== 'pointerup') return;
    const r = stage.getBoundingClientRect();
    showAt(show.i + (ev.clientX - r.left < r.width / 3 ? -1 : 1));
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  dlg.addEventListener('keydown', ev => {
    const keys = {
      ArrowRight: () => showAt(show.i + 1), ArrowLeft: () => showAt(show.i - 1),
      ArrowDown: () => showRelease(1), ArrowUp: () => showRelease(-1),
      PageDown: () => showRelease(1), PageUp: () => showRelease(-1),
      Home: () => showAt(0), End: () => showAt(show.list.length - 1),
      ' ': toggleShowPause, m: toggleShowMute, M: toggleShowMute,
    };
    if (!keys[ev.key]) return;
    ev.preventDefault();
    ev.stopPropagation();
    keys[ev.key]();
  });
}

// The button in Releases that starts it.
function showButton(r, p) {
  return el('button', {
    class: r ? '' : 'primary', title: r ? 'Show the sent posts full screen, from here on' : 'Show every sent post full screen, one after the other, like WhatsApp Status',
    onclick: () => openShow(r, p),
  }, ic('play'), r ? 'Show' : 'Show the journey');
}

document.addEventListener('DOMContentLoaded', initShow);
