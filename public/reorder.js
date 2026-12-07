'use strict';
// Reordering posts in Compose by dragging (ADR-0002: shares the page's global scope).
//
// - Pick a card up and the others make room: a gap shows where it will land, the cards
//   around it slide aside. It can be dropped anywhere: on a card, in the gaps, at the end
//   of a row or on a day's header (= the start of that day).
// - While dragging, all cards shrink, so a whole release fits on the screen; near the top
//   or bottom edge the list scrolls, faster the closer to the edge.
// - Ctrl-click (Cmd on a Mac) adds posts to a selection, Shift-click selects a range;
//   dragging one of the selected posts moves them all, in their order.
// - Esc while dragging puts everything back; Esc otherwise clears the selection.
// - Against moving a post by accident: a card only lifts after the button was held a
//   moment (it grows a little when ready) or the mouse clearly moved; a quick click,
//   even a shaky one, only selects. Every move can be undone (the message's Undo, or
//   Ctrl+Z).
//
// Pointer events instead of the browser's own drag and drop: that can't move the other
// cards while dragging and scrolls only slowly.

const reorder = {
  multi: new Set(), // keys of the posts selected together (Ctrl / Shift click)
  drag: null,       // the drag in progress
  justDragged: false,
};

const DRAG_HOLD_MS = 250;    // held this long, a small move lifts the card ...
const DRAG_HOLD_PX = 4;
const DRAG_START_PX = 15;    // ... otherwise only a clear move
const EDGE_PX = 80;          // auto-scroll zone at the top and bottom of the list
const EDGE_SPEED_MAX = 28;   // pixels per frame, right at the edge

// Clicking a card: plain click selects one post; Ctrl/Cmd adds or removes it from the
// selection, Shift selects everything between the post shown and this one.
function cardClick(ev, key) {
  if (reorder.justDragged) return;
  if (ev.ctrlKey || ev.metaKey) {
    if (!reorder.multi.size && posts.selKey && posts.selKey !== key && isDraftKey(posts.selKey)) reorder.multi.add(posts.selKey);
    if (reorder.multi.has(key)) reorder.multi.delete(key); else reorder.multi.add(key);
    if (reorder.multi.size < 2) reorder.multi.clear();
  } else if (ev.shiftKey && posts.selKey && isDraftKey(posts.selKey)) {
    const keys = draftCardKeys();
    const a = keys.indexOf(posts.selKey), b = keys.indexOf(key);
    if (a >= 0 && b >= 0) {
      reorder.multi = new Set(keys.slice(Math.min(a, b), Math.max(a, b) + 1));
      if (reorder.multi.size < 2) reorder.multi.clear();
    }
  } else {
    clearMulti(false);
  }
  markMulti();
  selectEntry(key);
}

const isDraftKey = key => !!document.querySelector(`#gallery .gsec-new .card[data-key="${CSS.escape(key)}"]`);
const draftCards = () => [...document.querySelectorAll('#gallery .gsec-new .card[data-key]')];
const draftCardKeys = () => draftCards().map(c => c.dataset.key);

function clearMulti(mark = true) {
  if (!reorder.multi.size) return false;
  reorder.multi.clear();
  if (mark) markMulti();
  return true;
}

// The selection on the cards, and a line saying what it does.
function markMulti() {
  for (const c of draftCards()) c.classList.toggle('multi', reorder.multi.has(c.dataset.key));
  const head = document.querySelector('#gallery .gsec-new > .gsec-head');
  if (!head) return;
  let note = head.querySelector('.multi-note');
  if (!reorder.multi.size) { if (note) note.remove(); return; }
  if (!note) {
    note = el('span', { class: 'chip multi-note' });
    head.querySelector('.chip.new')?.after(note);
  }
  note.replaceChildren(`${reorder.multi.size} selected · drag to move them together · `,
    el('button', { class: 'linkbtn', onclick: () => clearMulti() }, 'clear'));
}

// Called for each draft card when it is made.
function addDragHandlers(card, e) {
  card.removeAttribute('draggable');
  for (const img of card.querySelectorAll('img')) img.draggable = false;
  card.addEventListener('pointerdown', ev => {
    if (ev.button !== 0 || ev.target.closest('button, a, input, textarea, select')) return;
    const d = { pending: true, key: e.key, card, x: ev.clientX, y: ev.clientY, pointerId: ev.pointerId, at: performance.now() };
    // Held long enough: the card shows it can be moved now.
    d.holdTimer = setTimeout(() => { if (reorder.drag === d && d.pending) card.classList.add('lift'); }, DRAG_HOLD_MS);
    reorder.drag = d;
  });
}

window.addEventListener('pointermove', ev => {
  const d = reorder.drag;
  if (!d || ev.pointerId !== d.pointerId) return;
  d.px = ev.clientX; d.py = ev.clientY;
  if (d.pending) {
    const dist = Math.hypot(ev.clientX - d.x, ev.clientY - d.y);
    const held = performance.now() - d.at >= DRAG_HOLD_MS;
    if (dist < (held ? DRAG_HOLD_PX : DRAG_START_PX)) return;
    startDrag(d);
  }
  moveGhost(d);
  if (!d.hitQueued) {
    d.hitQueued = true;
    requestAnimationFrame(() => { d.hitQueued = false; if (reorder.drag === d) placeGap(d); });
  }
});

window.addEventListener('pointerup', ev => {
  const d = reorder.drag;
  if (!d || ev.pointerId !== d.pointerId) return;
  if (d.pending) { dropPending(d); return; }
  endDrag(true);
});
window.addEventListener('pointercancel', () => {
  const d = reorder.drag;
  if (!d) return;
  if (d.pending) dropPending(d); else endDrag(false);
});

function dropPending(d) {
  clearTimeout(d.holdTimer);
  d.card.classList.remove('lift');
  reorder.drag = null;
}
window.addEventListener('blur', () => { if (reorder.drag && !reorder.drag.pending) endDrag(false); });
window.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape') return;
  if (reorder.drag && !reorder.drag.pending) { endDrag(false); ev.preventDefault(); ev.stopPropagation(); return; }
  if (inPostsView() && !document.querySelector('dialog[open]') && clearMulti()) { ev.preventDefault(); ev.stopPropagation(); }
}, true);
// The click that ends a drag is not a click on the card below.
window.addEventListener('click', ev => {
  if (reorder.justDragged) { ev.stopPropagation(); ev.preventDefault(); }
}, true);

function startDrag(d) {
  d.pending = false;
  clearTimeout(d.holdTimer);
  d.card.classList.remove('lift');
  const g = $('#gallery');
  const keys = reorder.multi.has(d.key) ? draftCardKeys().filter(k => reorder.multi.has(k)) : [d.key];
  d.keys = keys;
  d.cards = draftCards().filter(c => keys.includes(c.dataset.key));
  d.gallery = g;
  d.grid = d.card.parentElement;

  // A small picture of the card under the pointer (with the number of posts it carries).
  const frame = d.card.querySelector('.frame');
  const r = frame.getBoundingClientRect();
  const ghost = el('div', { class: 'drag-ghost' });
  const clone = frame.cloneNode(true);
  // A canvas loses its drawing when cloned.
  const src = frame.querySelector('canvas'), dst = clone.querySelector('canvas');
  if (src && dst) dst.getContext('2d').drawImage(src, 0, 0);
  ghost.append(clone);
  if (keys.length > 1) ghost.append(el('span', { class: 'drag-count' }, String(keys.length)));
  const w = 72;
  ghost.style.width = `${w}px`;
  ghost.style.height = `${Math.round(w * r.height / r.width)}px`;
  document.body.append(ghost);
  d.ghost = ghost;
  d.ghostW = w;

  // The gap where the posts will land, where the first of them is now.
  d.gap = el('div', { class: 'card drop-gap' }, el('div', { class: 'frame' }));
  d.card.before(d.gap);
  for (const c of d.cards) c.classList.add('drag-hidden');
  // A section whose posts are all being dragged: its header goes too.
  for (const h of d.grid.querySelectorAll(':scope > .gday')) {
    let n = h.nextElementSibling, empty = true;
    for (; n && !n.classList.contains('gday'); n = n.nextElementSibling) {
      if (n.dataset.key && !n.classList.contains('drag-hidden')) { empty = false; break; }
    }
    if (empty) h.classList.add('drag-hidden');
  }

  // Small cards: keep the gap under the pointer while the list shrinks.
  g.classList.add('reordering');
  document.body.classList.add('reordering-body');
  const gr = d.gap.getBoundingClientRect();
  g.scrollTop += (gr.top + gr.height / 2) - d.py;

  moveGhost(d);
  d.scrollRaf = requestAnimationFrame(() => autoScroll(d));
}

function moveGhost(d) {
  if (!d.ghost) return;
  d.ghost.style.transform = `translate(${d.px - d.ghostW / 2}px, ${d.py - 20}px) rotate(-3deg)`;
}

// Near the top or bottom edge of the list it scrolls, faster closer to the edge.
function autoScroll(d) {
  if (reorder.drag !== d) return;
  const r = d.gallery.getBoundingClientRect();
  let v = 0;
  if (d.py < r.top + EDGE_PX) v = -EDGE_SPEED_MAX * Math.min(1, (r.top + EDGE_PX - d.py) / EDGE_PX);
  else if (d.py > r.bottom - EDGE_PX) v = EDGE_SPEED_MAX * Math.min(1, (d.py - (r.bottom - EDGE_PX)) / EDGE_PX);
  if (v) {
    const before = d.gallery.scrollTop;
    d.gallery.scrollTop += v;
    if (d.gallery.scrollTop !== before) placeGap(d);
  }
  d.scrollRaf = requestAnimationFrame(() => autoScroll(d));
}

// Where the gap goes for the pointer: on a day's header, the start of that day;
// otherwise next to the nearest card, in front of it on its left half and behind it on
// its right half.
function placeGap(d) {
  const { px, py } = d;
  const under = document.elementFromPoint(px, py);
  if (under && under.closest('.drop-gap')) return;
  const grid = d.grid;
  let ref = null, before = true;
  const day = under && under.closest('.gday');
  if (day && grid.contains(day)) {
    ref = day; before = false;
  } else {
    let best = null, bestD = Infinity;
    for (const c of grid.querySelectorAll(':scope > .card[data-key]:not(.drag-hidden)')) {
      const r = layoutRect(c);
      if (r.bottom < py - 400 || r.top > py + 400) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      // Rows count more than columns: the nearest card in the pointer's row wins.
      const dy = py < r.top ? r.top - py : py > r.bottom ? py - r.bottom : 0;
      const dist = Math.abs(px - cx) + dy * 4 + Math.abs(py - cy) * 0.01;
      if (dist < bestD) { bestD = dist; best = c; }
    }
    if (!best) return;
    const r = layoutRect(best);
    ref = best; before = px < r.left + r.width / 2;
  }
  const at = before ? ref : ref.nextElementSibling;
  if (at === d.gap || (before ? ref.previousElementSibling === d.gap : ref.nextElementSibling === d.gap)) return;
  slideCards(grid, () => { if (at) grid.insertBefore(d.gap, at); else grid.append(d.gap); });
}

// Where a card is in the layout, without the slide it may be in the middle of (so the
// target doesn't run away from the pointer while the cards glide).
function layoutRect(c) {
  const r = c.getBoundingClientRect();
  const t = getComputedStyle(c).transform;
  if (!t || t === 'none') return r;
  const m = new DOMMatrix(t);
  return { left: r.left - m.m41, right: r.right - m.m41, top: r.top - m.m42, bottom: r.bottom - m.m42, width: r.width, height: r.height };
}

// FLIP: the cards glide to their new places instead of jumping.
function slideCards(grid, change) {
  const cards = [...grid.querySelectorAll(':scope > .card:not(.drag-hidden), :scope > .gday:not(.drag-hidden)')];
  const old = new Map(cards.map(c => [c, c.getBoundingClientRect()]));  // where they are seen now
  change();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const c of cards) {
    const a = old.get(c), b = c.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) continue;
    c.style.transition = 'none';
    c.style.transform = `translate(${dx}px, ${dy}px)`;
    requestAnimationFrame(() => {
      c.style.transition = 'transform .16s ease-out';
      c.style.transform = '';
    });
  }
}

function endDrag(drop) {
  const d = reorder.drag;
  reorder.drag = null;
  cancelAnimationFrame(d.scrollRaf);
  if (d.ghost) d.ghost.remove();
  document.body.classList.remove('reordering-body');
  // Where the gap is: in front of the next post, or behind the one before it.
  let target = null, after = false;
  if (drop && d.gap) {
    for (let n = d.gap.nextElementSibling; n; n = n.nextElementSibling) {
      if (n.dataset && n.dataset.key && !n.classList.contains('drag-hidden')) { target = n.dataset.key; break; }
    }
    if (!target) {
      for (let n = d.gap.previousElementSibling; n; n = n.previousElementSibling) {
        if (n.dataset && n.dataset.key && !n.classList.contains('drag-hidden')) { target = n.dataset.key; after = true; break; }
      }
    }
  }
  const g = d.gallery;
  // Back to the normal size, the dropped post kept in view.
  g.classList.remove('reordering');
  if (d.gap) d.gap.remove();
  for (const c of d.gallery.querySelectorAll('.drag-hidden')) c.classList.remove('drag-hidden');
  reorder.justDragged = true;
  setTimeout(() => { reorder.justDragged = false; }, 0);
  if (target && movePosts(d.keys, target, after)) {
    selectEntry(d.key);
    toastMoved(d.keys);
  }
  markMulti();
}

// Moves posts (in their order) in front of or behind another one, in one step.
// true when the order changed.
function movePosts(keys, targetKey, after) {
  if (keys.includes(targetKey)) return false;
  const order = posts.entries.map(e => e.key);
  const moving = order.filter(k => keys.includes(k));
  const rest = order.filter(k => !keys.includes(k));
  const t = rest.indexOf(targetKey);
  if (t < 0 || !moving.length) return false;
  rest.splice(after ? t + 1 : t, 0, ...moving);
  if (rest.every((k, i) => k === order[i])) return false;
  rememberOrder();
  posts.data.order = rest;
  buildEntries();
  renderGallery();
  renderEditor();
  savePosts();
  return true;
}

// ---------- undo ----------
// The order before each move (by drag or Shift + arrow), the last 30.
const orderHistory = [];

function rememberOrder() {
  const o = posts.data.order;
  orderHistory.push(Array.isArray(o) ? o.slice() : null);
  if (orderHistory.length > 30) orderHistory.shift();
}

function undoOrder() {
  if (!orderHistory.length) { toast('Nothing to undo'); return; }
  const o = orderHistory.pop();
  if (o) posts.data.order = o; else delete posts.data.order;
  buildEntries();
  renderGallery();
  renderEditor();
  savePosts();
  toast('Move undone');
}

function toastMoved(keys) {
  const n = keys.length;
  const first = posts.entries.find(e => e.key === keys[0]);
  const no = first ? galleryNumber(first) : null;
  toast(n > 1 ? `Moved ${n} posts` : `Moved post${no ? ' ' + no : ''}`, { label: 'Undo', run: undoOrder });
}

// Ctrl+Z in Compose (not while typing).
window.addEventListener('keydown', ev => {
  if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'z') return;
  if (!inPostsView() || document.querySelector('dialog[open]')) return;
  const tag = ev.target.tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || ev.target.isContentEditable) return;
  ev.preventDefault();
  ev.stopPropagation();
  undoOrder();
}, true);
