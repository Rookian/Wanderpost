'use strict';
// ---------- Show the journey ----------
// Every post that was sent to WhatsApp, in the order of the releases, full screen and
// one after the other like WhatsApp Status: to show the journey to friends again.
// Click the right side (or →) for the next post, the left side (or ←) for the one before;
// hold the mouse to pause, Space pauses too; ↑/↓ jump between releases; Esc ends it.

const SHOW_SECONDS = { image: 5, text: 6 }; // how long a photo or a text post stays (WhatsApp: about 5 s)
const show = { warmed: new Set(), list: [], i: 0, paused: false, held: false, elapsed: 0, last: 0, raf: 0, ownsFullscreen: false, muted: false };

// Every sent post: { item, r, p, src, day }, in the order of the releases and their parts.
function sentPostsInOrder() {
  const out = [];
  for (const r of posts.releases) {
    for (const p of r.parts) {
      const days = itemDays(p.items);
      p.items.forEach((item, k) => {
        if (!item.sentAt) return;
        // Videos come through /show-file: a lighter copy when the original is too heavy
        // to play smoothly full screen (made once, on the computer running Wanderpost).
        const src = item.type === 'video'
          ? `/show-file?release=${encodeURIComponent(r.release)}&part=${encodeURIComponent(p.part)}&file=${encodeURIComponent(item.file)}`
          : releaseFileUrl(r.release, p.part, item.file);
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
  const v = $('#showStage video');
  if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  $('#showStage').replaceChildren();
  if ($('#showDlg').open) $('#showDlg').close();
  if (show.ownsFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  show.ownsFullscreen = false;
}

// The posts of the release the current one belongs to (the bars at the top).
const showGroup = i => {
  const r = show.list[i].r;
  let a = i, b = i;
  while (a > 0 && show.list[a - 1].r === r) a--;
  while (b < show.list.length - 1 && show.list[b + 1].r === r) b++;
  return [a, b];
};

function showAt(i) {
  if (i < 0) i = 0;
  if (i >= show.list.length) { closeShow(); return; }
  show.i = i;
  show.elapsed = 0;
  const x = show.list[i], stage = $('#showStage');
  const old = stage.querySelector('video');
  if (old) { old.pause(); old.removeAttribute('src'); old.load(); }
  let node;
  if (x.item.type === 'video') {
    node = el('video', { src: x.src, playsinline: '', preload: 'auto' });
    node.muted = show.muted;
    // "Loading …" while its copy is made or it waits for data.
    $('#showLoading').hidden = false;
    node.addEventListener('playing', () => { $('#showLoading').hidden = true; });
    node.addEventListener('waiting', () => { $('#showLoading').hidden = false; });
    node.addEventListener('ended', () => { if (show.list[show.i] === x) showAt(show.i + 1); });
    node.addEventListener('error', () => { if (show.list[show.i] === x) toast(`${x.item.file} can't be played`); });
    if (!show.paused && !show.held) node.play().catch(() => {});
  } else {
    $('#showLoading').hidden = true;
    node = el('img', { src: x.src, alt: x.item.text || x.item.caption || '' });
  }
  stage.replaceChildren(node);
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
  // The next picture is loaded already, so it shows at once.
  const next = show.list[i + 1];
  if (next && next.item.type !== 'video') new Image().src = next.src;
  // The next two videos are asked for already, so their light copies are ready in time.
  show.list.slice(i + 1, i + 4).filter(n => n.item.type === 'video').slice(0, 2)
    .forEach(n => { if (!show.warmed.has(n.src)) { show.warmed.add(n.src); fetch(n.src, { method: 'HEAD' }).catch(() => {}); } });
  showPauseButton();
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
        if ((show.paused || show.held) && !v.paused) v.pause();
        if (!show.paused && !show.held && v.paused && !v.ended) v.play().catch(() => {});
        frac = v.duration ? v.currentTime / v.duration : 0;
      }
    } else {
      if (!show.paused && !show.held) show.elapsed += dt;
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
