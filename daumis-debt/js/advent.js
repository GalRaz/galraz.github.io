// Advent calendar — UI.
//
// Renders the way in (the 🎄 header button #btn-advent, plus a dashboard card
// #advent-card only when there is news) and the calendar screen
// (#screen-advent): 24 doors, the reveal (photo + words + coupon) and, for the
// author, the editor. All data goes through a store (see advent-store.js), so
// this module runs unchanged against Firestore or the in-memory harness.

import {
  SLOTS, MAX_PHOTO_CHARS, unlockedCount, doorState, cardCopy, fitWithin, escapeHtml,
  entryVisible, applyLocalStamps, needsReload, PATIENCE, nextPatience,
  PHOTO_ATTEMPTS, THUMB_EDGE, FINALE_DAY, letterParagraphs, collageRows,
  DRIFT_SPEED, wrapOffset, driftStep, spiralPath, LIFE_PROLOGUE, LIFE_WHEEL, LIFE_LAPS, rewindVisible,
} from './advent-logic.js';

const SAVE_TIMEOUT_MS = 20000;
const DRAFT_KEY = (day) => `daumis-debt-advent-draft-${day}`;
// The rewind is news until she has watched it; her review is news to him until
// he has read it. Remembered per device.
const REWIND_SEEN_KEY = 'daumis-debt-advent-rewind-seen';
const REVIEW_SEEN_KEY = 'daumis-debt-advent-review-seen';
const remembered = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const remember = (key, value) => { try { localStorage.setItem(key, String(value)); } catch { /* private mode */ } };

function decodeImage(file) {
  const viaImg = () => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Couldn’t read that image')); };
    img.src = url;
  });
  if (!globalThis.createImageBitmap) return viaImg();
  // from-image: honour the EXIF rotation phone cameras write.
  return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(viaImg);
}

/**
 * Downscale a picked photo to something Firestore can hold.
 * Returns JPEG data URLs: { photo (full size), thumb (for the grid) }.
 */
export async function shrinkPhoto(file) {
  const src = await decodeImage(file);
  const sw = src.naturalWidth || src.width;
  const sh = src.naturalHeight || src.height;
  if (!sw || !sh) throw new Error('Couldn’t read that image');

  const draw = (edge) => {
    const { w, h } = fitWithin(sw, sh, edge);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // transparent PNGs would turn black as JPEG
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    return canvas;
  };

  const thumb = draw(THUMB_EDGE).toDataURL('image/jpeg', 0.74);
  // Sharpest first; step down only as far as needed to fit one document.
  const canvases = new Map();
  for (const [edge, quality] of PHOTO_ATTEMPTS) {
    if (!canvases.has(edge)) canvases.set(edge, draw(edge));
    const photo = canvases.get(edge).toDataURL('image/jpeg', quality);
    if (photo.length <= MAX_PHOTO_CHARS) return { photo, thumb };
  }
  throw new Error('That photo is too big to store');
}

/**
 * One JPEG data URL, at most `edge` px on the long side. For the finale's
 * collage, whose tiles are small and many.
 */
export async function shrinkTo(file, edge, quality = 0.8) {
  const src = await decodeImage(file);
  const sw = src.naturalWidth || src.width;
  const sh = src.naturalHeight || src.height;
  if (!sw || !sh) throw new Error('Couldn’t read that image');
  const { w, h } = fitWithin(sw, sh, edge);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

const reducedMotion = () => !!(globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

const MAX_FLING = 2600; // px/s
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const SPARKS = ['✨', '❄️', '⭐', '🎄', '✨', '🔔', '❄️', '🎁'];

/**
 * Set the collage rows moving. Each row drifts on its own, alternate rows in
 * opposite directions; a finger can rest on one to stop it, drag it either
 * way, and flick it — it coasts, then settles back into its drift. A plain tap
 * still reaches the photo underneath. Stops by itself once the wall is gone.
 */
function driftRows(wall) {
  const still = reducedMotion(); // no drifting on its own, but still draggable
  const rows = [...wall.querySelectorAll('.adv-row')].map((row, r) => {
    const track = row.firstElementChild;
    const base = still ? 0 : (r % 2 ? 1 : -1) * DRIFT_SPEED;
    const s = {
      track, base, x: 0, v: base, span: 0,
      pointer: null, held: false, dragging: false,
      startX: 0, startY: 0, lastX: 0, lastT: 0, fling: 0, draggedAt: -1e9,
    };
    const measure = () => { s.span = track.scrollWidth / 2; };
    measure();
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(track);
    else s.measure = measure;

    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      s.pointer = e.pointerId; s.held = true; s.dragging = false; s.fling = 0;
      s.startX = s.lastX = e.clientX; s.startY = e.clientY; s.lastT = e.timeStamp;
    });
    row.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.pointer) return;
      if (!s.dragging) {
        const dx = e.clientX - s.startX; const dy = e.clientY - s.startY;
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
        s.dragging = true;
        row.classList.add('is-grabbed');
        try { row.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      }
      const dx = e.clientX - s.lastX;
      const dt = Math.max(1, e.timeStamp - s.lastT);
      s.x = wrapOffset(s.x + dx, s.span);
      s.fling = 0.6 * (dx / dt) * 1000 + 0.4 * s.fling;
      s.lastX = e.clientX; s.lastT = e.timeStamp;
    });
    const release = (e) => {
      if (e.pointerId !== s.pointer) return;
      s.pointer = null; s.held = false;
      if (!s.dragging) return;
      s.dragging = false;
      row.classList.remove('is-grabbed');
      // A finger that paused before lifting lets go gently; a flick carries on.
      const flicked = e.type === 'pointerup' && e.timeStamp - s.lastT < 90;
      s.v = flicked ? Math.max(-MAX_FLING, Math.min(MAX_FLING, s.fling)) : 0;
      s.draggedAt = e.timeStamp;
    };
    row.addEventListener('pointerup', release);
    row.addEventListener('pointercancel', release);
    // The click that ends a drag is not a tap on a photo.
    row.addEventListener('click', (e) => {
      if (e.timeStamp - s.draggedAt < 400) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    return s;
  });

  let last = 0;
  const frame = (t) => {
    if (!wall.isConnected) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    for (const s of rows) {
      if (s.measure) s.measure();
      if (!s.dragging) Object.assign(s, driftStep(s, { base: s.base, span: s.span, dt, held: s.held }));
      s.track.style.transform = `translate3d(${s.x.toFixed(2)}px,0,0)`;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export function createAdvent({
  store, isAuthor, authorName = 'Your person', recipientName = 'your partner',
  now = () => new Date(), onOpen = () => {}, onBack = () => {},
}) {
  const card = document.getElementById('advent-card');
  const entryBtn = document.getElementById('btn-advent');
  const screen = document.getElementById('screen-advent');
  let doors = new Map();
  let denied = new Set();
  let failed = new Set();
  let loaded = false;
  let loadedCount = 0; // how many doors had unlocked when we last loaded
  // Stamps this device set itself; re-applied after every load (see applyLocalStamps).
  const local = new Map();
  let toastTimer = 0;
  let patience = -1; // index of the last "be patient" line shown
  let lastPeek = 0;
  let finale = false; // the door-24 ripple is playing: leave the grid alone
  let feedback = null; // her review of the calendar, once she has written one
  let rewinding = false;

  screen.classList.add('adv-screen');
  screen.innerHTML = `
    <div class="adv-head">
      <button type="button" class="btn-icon" data-act="back" aria-label="Back">&larr;</button>
      <h2 class="adv-title">Advent</h2>
    </div>
    <p class="adv-intro"></p>
    <div class="adv-rw-slot"></div>
    <div class="adv-lights" aria-hidden="true"></div>
    <div class="adv-grid"></div>
    <p class="adv-foot"></p>
    <div class="adv-overlay" role="dialog" aria-modal="true" aria-hidden="true"></div>
    <div class="adv-toast" role="status"></div>
    <input type="file" class="adv-file" accept="image/*" hidden>`;
  const $ = (sel) => screen.querySelector(sel);
  const grid = $('.adv-grid');
  const overlay = $('.adv-overlay');
  const fileInput = $('.adv-file');

  function toast(msg) {
    const el = $('.adv-toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 2400);
  }

  // ---------- data ----------

  async function load() {
    const at = now();
    const res = await store.loadDoors(at);
    doors = applyLocalStamps(res.doors, local);
    denied = res.denied || new Set();
    failed = res.failed || new Set();
    loadedCount = unlockedCount(at);
    loaded = true;
    // Her review rides along once the rewind exists. Never worth waiting for.
    if (rewindVisible({ now: at, doors }) && typeof store.loadFeedback === 'function') {
      store.loadFeedback().then((f) => {
        feedback = f;
        renderCard();
        renderRewindCta();
      }).catch(() => {});
    }
  }

  // ---------- the rewind ----------

  /** What the dashboard card may announce about the rewind: 'ready' | 'reviewed' | null. */
  function rewindNews() {
    if (!rewindVisible({ now: now(), doors })) return null;
    if (isAuthor) return feedback && feedback.at > Number(remembered(REVIEW_SEEN_KEY) || 0) ? 'reviewed' : null;
    return remembered(REWIND_SEEN_KEY) ? null : 'ready';
  }

  function renderRewindCta() {
    const slot = $('.adv-rw-slot');
    if (!rewindVisible({ now: now(), doors })) { slot.innerHTML = ''; return; }
    const sub = isAuthor
      ? (feedback ? `${recipientName}’s review is at the end ★` : `What ${recipientName} sees, review form and all`)
      : 'All 24 doors in two minutes';
    slot.innerHTML = `
      <button type="button" class="adv-rw-cta">
        <span class="adv-rw-cta-play" aria-hidden="true">▶</span>
        <span><b>Play the rewind</b><small>${escapeHtml(sub)}</small></span>
      </button>`;
    slot.firstElementChild.onclick = () => playRewind();
  }

  async function playRewind() {
    if (rewinding || !rewindVisible({ now: now(), doors })) return;
    rewinding = true;
    try {
      const { openRewind } = await import('./advent-rewind.js');
      openRewind({
        host: screen, doors, store, isAuthor, authorName, recipientName, feedback,
        onSeen: () => remember(isAuthor ? REVIEW_SEEN_KEY : REWIND_SEEN_KEY, isAuthor ? (feedback ? feedback.at : 0) : 1),
        onFeedback: (f) => { feedback = f; },
        onClose: () => { rewinding = false; renderCard(); renderRewindCta(); },
      });
    } catch (err) {
      rewinding = false;
      console.warn('Advent: could not open the rewind', err);
      toast('Couldn’t load the rewind — check your connection');
    }
  }

  function stamp(day, key) {
    const at = Date.now();
    local.set(day, { ...(local.get(day) || {}), [key]: at });
    const door = doors.get(day);
    if (door && !door[key]) door[key] = at;
  }
  function unstamp(day, key) {
    const stamps = local.get(day);
    if (stamps) delete stamps[key];
    const door = doors.get(day);
    if (door) door[key] = null;
  }

  function stateOf(day) {
    return doorState({
      day, now: now(), door: doors.get(day) || null, isAuthor,
      // Until the first load we don't know what's behind a door: keep it shut
      // until we do.
      denied: !loaded || denied.has(day) || failed.has(day),
    });
  }

  // ---------- the way in: header button, plus a card when there is news ----------

  function renderCard() {
    const blocked = new Set([...denied, ...failed]);
    const count = unlockedCount(now());
    // Nothing readable at all (rules not deployed yet, offline with no cache):
    // stay invisible rather than offer a calendar of locked doors.
    const nothingReadable = !isAuthor && count > 0
      && Array.from({ length: count }, (_, i) => i + 1).every((d) => blocked.has(d));
    const visible = loaded && !nothingReadable && entryVisible({ now: now(), isAuthor });
    const c = visible ? cardCopy({ now: now(), doors, isAuthor, authorName, recipientName, blocked, rewind: rewindNews() }) : null;

    if (entryBtn) {
      entryBtn.classList.toggle('hidden', !visible);
      entryBtn.classList.toggle('has-news', !!(c && c.ready));
      entryBtn.onclick = () => open();
    }
    if (!card) return;
    if (!c) { card.classList.add('hidden'); card.innerHTML = ''; return; }
    card.classList.remove('hidden');
    card.innerHTML = `
      <button type="button" class="adv-card">
        <span class="adv-mini ${c.ready ? 'is-ready' : ''}">${escapeHtml(c.mini || c.day)}</span>
        <span class="adv-copy">
          <span class="adv-eyebrow">Advent calendar</span>
          <span class="adv-line">${escapeHtml(c.line)}</span>
          <span class="adv-sub">${escapeHtml(c.sub)}</span>
        </span>
        <span class="adv-go">${escapeHtml(c.cta)}</span>
      </button>`;
    // The author's card points at the door that needs writing: go straight there.
    card.firstElementChild.onclick = () => {
      if (c.rewind) { open(); playRewind(); return; }
      open(isAuthor ? c.day : undefined);
    };
  }

  // ---------- grid ----------

  // The finale can be a letter with no photo of its own: its door then shows
  // a love letter instead of an empty frame.
  const thumbHtml = (door, day) => {
    if (door.thumb) return `<span class="adv-inner"><img src="${escapeHtml(door.thumb)}" alt=""></span>`;
    return day === FINALE_DAY ? '<span class="adv-inner adv-inner-letter">💌</span>' : '<span class="adv-inner"></span>';
  };

  function renderGrid() {
    const written = [...doors.values()].filter((d) => d.text).length;
    $('.adv-intro').innerHTML = isAuthor
      ? `Your calendar for ${escapeHtml(recipientName)} · <b>${written} of 24</b> written`
      : `Twenty-four little things, from <b>${escapeHtml(authorName)}</b>. One door a day.`;
    $('.adv-foot').textContent = isAuthor
      ? `Tap any door to write it. ${recipientName} can’t tell which doors are written — unwritten ones just stay shut.`
      : 'One door a day. No peeking.';

    let html = '';
    for (const [day, col, row, w, h, shape] of SLOTS) {
      const door = doors.get(day);
      const state = stateOf(day);
      const colour = day === 24 ? 'adv-c1' : `adv-c${(day * 7) % 6}`;
      const size = w === 2 && h === 2 ? 'adv-big' : h === 2 ? 'adv-tall' : w === 2 ? 'adv-wide' : '';
      const cls = `adv-door is-${state} adv-${shape} ${size} ${colour} adv-p${day % 4}`;
      const at = `style="grid-column:${col} / span ${w};grid-row:${row} / span ${h}"`;
      const badge = `<span class="adv-badge">${day}</span>`;
      let inner; let label;
      switch (state) {
        case 'locked':
          inner = `<span class="adv-flap">${day}</span>`; label = `Door ${day}, locked`; break;
        case 'ready':
          inner = `${thumbHtml(door, day)}<span class="adv-flap">${day}</span>`; label = `Door ${day}, ready to open`; break;
        case 'opened':
          inner = `${badge}${thumbHtml(door, day)}${door.coupon && !door.redeemedAt ? '<span class="adv-tick is-gold">🎟</span>' : ''}`;
          label = `Door ${day}, opened`; break;
        case 'empty':
          inner = `${badge}<span class="adv-inner"><b>+</b>${day <= unlockedCount(now()) ? 'missing' : 'write'}</span>`;
          label = `Door ${day}, not written`; break;
        default: { // author: set | live | seen | used
          const tick = {
            set: '<span class="adv-tick is-ghost">set</span>',
            live: '<span class="adv-tick is-coral">live</span>',
            seen: '<span class="adv-tick">seen ✓</span>',
            used: '<span class="adv-tick is-gold">🎟 used</span>',
          }[state];
          inner = `${badge}${thumbHtml(door, day)}${tick}`; label = `Door ${day}, ${state}`;
        }
      }
      html += `<button type="button" class="${cls}" ${at} data-day="${day}" aria-label="${label}">${inner}</button>`;
    }
    grid.innerHTML = html;
    renderRewindCta();
  }

  // ---------- overlay ----------

  function showOverlay(html, { letter = false } = {}) {
    overlay.innerHTML = html;
    overlay.scrollTop = 0;
    overlay.classList.toggle('is-letter', letter);
    overlay.classList.add('on');
    overlay.setAttribute('aria-hidden', 'false');
  }

  function closeOverlay() {
    overlay.classList.remove('on');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.onclick = null;
    renderGrid();
    renderCard();
  }

  const topBar = (label, closeLabel = 'Close') => `
    <div class="adv-ov-top">
      <span class="adv-ov-day">${label}</span>
      <button type="button" class="btn-icon" data-act="close" aria-label="${closeLabel}">✕</button>
    </div>`;

  /**
   * Photo + words + coupon. `preview` (author only) shows unsaved editor
   * content and never writes anything.
   *
   * Door 24 is the finale and opens as a letter: with `envelope` it starts
   * sealed and unfolds on a tap; without (coming back to it later) the letter
   * is simply there.
   */
  function openReveal(day, { preview = null, onClose = closeOverlay, envelope = false } = {}) {
    const door = preview || doors.get(day);
    if (!door) return;
    const canRedeem = !isAuthor && !preview;
    const isLetter = day === FINALE_DAY;

    let coupon = '';
    if (door.coupon) {
      const action = door.redeemedAt
        ? '<span class="adv-stamp is-still">Redeemed</span>'
        : canRedeem
          ? '<button type="button" class="adv-btn is-coral" data-act="redeem">Redeem</button>'
          : '<span class="adv-coupon-meta">Not redeemed yet</span>';
      coupon = `
        <div class="adv-coupon">
          <div class="adv-coupon-stub">🎟</div>
          <div class="adv-coupon-body">
            <div class="adv-coupon-eyebrow">Coupon · good for</div>
            <div class="adv-coupon-title">${escapeHtml(door.coupon)}</div>
            <div class="adv-coupon-act">${action}</div>
          </div>
        </div>`;
    }

    const src = door.photo || door.thumb;
    const head = `
      ${topBar(`December <b>${day}</b>`, preview ? 'Back to editing' : 'Close')}
      ${preview ? '<p class="adv-preview-note">Preview — this is what opens for her.</p>' : ''}`;
    const polaroid = `
      <figure class="adv-polaroid">
        ${src ? `<img class="adv-photo" src="${escapeHtml(src)}" alt="">` : ''}
        ${door.caption ? `<figcaption>${escapeHtml(door.caption)}</figcaption>` : ''}
      </figure>`;
    if (isLetter) {
      const sealed = envelope && !reducedMotion();
      const paragraphs = letterParagraphs(door.text)
        .map((p, i) => `<p class="adv-paper-p" style="--i:${i}">${escapeHtml(p)}</p>`).join('');
      showOverlay(`
        ${head}
        <div class="adv-env-stage" ${sealed ? '' : 'hidden'}>
          <div class="adv-env" data-act="unseal" role="button" tabindex="0" aria-label="Open the letter">
            <span class="adv-env-back"></span>
            <span class="adv-env-sheet"></span>
            <span class="adv-env-front"></span>
            <span class="adv-env-flap"></span>
            <span class="adv-env-seal">♥</span>
          </div>
          <p class="adv-env-hint">Tap to open</p>
        </div>
        <article class="adv-paper ${sealed ? 'is-waiting' : ''}">
          <p class="adv-paper-date">December 24, 2026</p>
          ${paragraphs}
          ${src ? polaroid : ''}
          ${coupon}
        </article>
        ${door.collage ? `<section class="adv-collage ${sealed ? 'is-waiting' : ''}" aria-label="Photos" hidden></section>` : ''}`, { letter: true });

      // The photo wall after the letter: rows of small prints drifting past
      // in opposite directions, that she can grab and fling. Loaded on its own so the letter never waits.
      const wall = overlay.querySelector('.adv-collage');
      if (wall) {
        store.loadCollage(day, door.collage).then((photos) => {
          if (!wall.isConnected || !photos.length) return;
          const rows = collageRows(photos, photos.length >= 9 ? 3 : photos.length >= 4 ? 2 : 1);
          wall.innerHTML = rows.map((row, r) => {
            const tiles = row.map((p, i) => (
              `<button type="button" class="adv-tile" data-act="zoom" style="--tilt:${(((i + r) % 3) - 1) * 1.6}deg"><img src="${escapeHtml(p)}" alt=""></button>`
            )).join('');
            // Each row twice over, so the track loops without a seam.
            return `<div class="adv-row"><div class="adv-track">${tiles}${tiles}</div></div>`;
          }).join('');
          wall.hidden = false;
          driftRows(wall);
        }).catch(() => {});
      }
    } else {
      showOverlay(`
        ${head}
        ${polaroid}
        <p class="adv-note">${escapeHtml(door.text)}</p>
        <p class="adv-sign">— ${escapeHtml(authorName)}</p>
        ${coupon}`);
    }

    // The grid only has the thumbnail; swap in the full photo when it arrives.
    // Hold on to *this* reveal's <img>: by the time a slow photo lands she may
    // have closed this door and opened another one.
    if (!door.photo) {
      const img = overlay.querySelector('.adv-photo');
      store.loadPhoto(day).then((photo) => {
        if (photo && img && img.isConnected) img.src = photo;
      }).catch(() => {});
    }

    // The envelope is a div with role="button" (its flap and the letter rise
    // well outside its box), so give it the keyboard behaviour of a button.
    overlay.onkeydown = (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][data-act]')) {
        e.preventDefault();
        e.target.click();
      }
    };

    overlay.onclick = async (e) => {
      const act = e.target.closest('[data-act]');
      if (!act) return;
      if (act.dataset.act === 'close') return onClose();
      if (act.dataset.act === 'unseal') {
        // Flap up, letter out of the envelope, then the page unfolds.
        if (act.classList.contains('is-open')) return undefined;
        act.classList.add('is-open');
        setTimeout(() => {
          const stage = overlay.querySelector('.adv-env-stage');
          const paper = overlay.querySelector('.adv-paper');
          if (!stage || !paper) return;
          stage.hidden = true;
          paper.classList.remove('is-waiting');
          paper.classList.add('is-unfolding');
          const wall = overlay.querySelector('.adv-collage');
          if (wall) wall.classList.remove('is-waiting');
          overlay.scrollTop = 0;
        }, 1300);
        return undefined;
      }
      if (act.dataset.act === 'zoom') {
        // A collage print, full screen. Tap anywhere to put it back.
        const img = act.querySelector('img');
        if (!img) return undefined;
        const zoom = document.createElement('div');
        zoom.className = 'adv-zoom';
        zoom.dataset.act = 'unzoom';
        zoom.innerHTML = `<img src="${escapeHtml(img.src)}" alt="">`;
        overlay.appendChild(zoom);
        return undefined;
      }
      if (act.dataset.act === 'unzoom') return act.remove();
      if (act.dataset.act === 'redeem') {
        // Stamp right away: offline, the write is queued and its promise only
        // settles on reconnect, which would leave the button dead.
        const slot = overlay.querySelector('.adv-coupon-act');
        const before = slot.innerHTML;
        stamp(day, 'redeemedAt');
        slot.innerHTML =
          `<span class="adv-stamp">Redeemed</span> <span class="adv-coupon-meta">${escapeHtml(authorName)} can see this.</span>`;
        store.markRedeemed(day).catch(() => {
          unstamp(day, 'redeemedAt');
          if (slot.isConnected) slot.innerHTML = before;
          toast('Couldn’t redeem — try again in a moment');
        });
      }
    };
  }

  // ---------- editor (author) ----------

  function readDraft(day) {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY(day)) || 'null'); } catch (e) { return null; }
  }
  function writeDraft(day, draft) {
    try {
      // Words only — photos are too big for localStorage and easy to re-pick.
      localStorage.setItem(DRAFT_KEY(day), JSON.stringify({ text: draft.text, caption: draft.caption, coupon: draft.coupon, couponOn: draft.couponOn }));
    } catch (e) {}
  }
  function clearDraft(day) {
    try { localStorage.removeItem(DRAFT_KEY(day)); } catch (e) {}
  }

  /** `draft` carries unsaved editor state across a preview round-trip. */
  function openEditor(day, draft) {
    const saved = doors.get(day) || null;
    const d = draft || (() => {
      const base = {
        text: saved ? saved.text : '', caption: saved ? saved.caption : '',
        coupon: saved ? saved.coupon : '', couponOn: !!(saved && saved.coupon),
        photo: '', thumb: '', dirty: false,
      };
      const stored = readDraft(day);
      return stored ? { ...base, ...stored, dirty: true } : base;
    })();
    const state = stateOf(day);
    const status = {
      empty: day <= unlockedCount(now())
        ? 'This day has already unlocked. The door stays shut until you save.'
        : `Stays locked for ${escapeHtml(recipientName)} until <b>Dec ${day}, 00:00</b>.`,
      set: `Locked for ${escapeHtml(recipientName)} until <b>Dec ${day}, 00:00</b>.`,
      live: `Live now — ${escapeHtml(recipientName)} hasn’t opened it yet.`,
      seen: `<b>${escapeHtml(recipientName)} has opened this door.</b> Edits still show up.`,
      used: `${escapeHtml(recipientName)} opened this door and <b>redeemed the coupon</b>.`,
    }[state];
    const shown = d.photo || (saved && saved.thumb) || '';
    // With a collage behind it, the letter doesn't need a photo of its own.
    const photoOptional = day === FINALE_DAY && !!(saved && saved.collage);
    const needs = photoOptional ? 'Write your letter first' : 'Add a photo and a few words first';

    showOverlay(`
      ${topBar(`Write door <b>${day}</b>`)}
      <div class="adv-ed-label">Photo${photoOptional ? ' <span>(optional)</span>' : ''}</div>
      <button type="button" class="adv-ed-photo ${shown ? 'has' : ''}" data-act="pick">
        ${shown ? `<img src="${escapeHtml(shown)}" alt=""><span class="adv-ed-change">Change photo</span>` : '＋ Choose a photo'}
      </button>
      <label class="adv-ed-label" for="adv-ed-cap">Caption <span>(optional)</span></label>
      <input type="text" id="adv-ed-cap" maxlength="80" placeholder="where / when" value="${escapeHtml(d.caption)}">
      <label class="adv-ed-label" for="adv-ed-text">${day === FINALE_DAY ? 'Your letter' : 'Your words'}</label>
      <textarea id="adv-ed-text" class="${day === FINALE_DAY ? 'is-letter' : ''}" placeholder="Write something for ${escapeHtml(recipientName)}…">${escapeHtml(d.text)}</textarea>
      ${day === FINALE_DAY ? '<p class="adv-ed-hint">The last door opens as a letter: a sealed envelope first, then your words on paper, then the photo if you add one. Leave a blank line between paragraphs and sign it yourself — nothing is added after your last line. Preview plays the whole thing.</p>' : ''}
      ${day === FINALE_DAY && saved && saved.collage ? `<p class="adv-ed-hint">A collage of ${saved.collage} photos follows the letter.</p>` : ''}
      <div class="adv-ed-row">
        <span>🎟 Add a coupon</span>
        <button type="button" class="adv-switch ${d.couponOn ? 'on' : ''}" data-act="coupon" role="switch" aria-checked="${d.couponOn}" aria-label="Add a coupon"></button>
      </div>
      <input type="text" id="adv-ed-coupon" maxlength="120" placeholder="Good for…" value="${escapeHtml(d.coupon)}" ${d.couponOn ? '' : 'hidden'}>
      <div class="adv-ed-status">${status}</div>
      <div class="adv-ed-actions">
        <button type="button" class="adv-btn" data-act="preview">Preview</button>
        <button type="button" class="adv-btn is-teal" data-act="save">Save door ${day}</button>
      </div>`);

    // A saved door only carries its small grid thumbnail. Swap in the stored
    // photo so the author sees it as sharp as the recipient will, instead of a
    // thumbnail stretched across the editor.
    if (!d.photo && saved && saved.thumb) {
      const img = overlay.querySelector('.adv-ed-photo img');
      store.loadPhoto(day).then((photo) => {
        if (photo && img && img.isConnected) img.src = photo;
      }).catch(() => {});
    }

    const el = (id) => overlay.querySelector(`#${id}`);
    const sync = () => {
      d.text = el('adv-ed-text').value;
      d.caption = el('adv-ed-cap').value;
      d.coupon = el('adv-ed-coupon').value;
    };
    overlay.oninput = () => { sync(); d.dirty = true; writeDraft(day, d); };

    const pickPhoto = () => {
      fileInput.value = '';
      fileInput.onchange = async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const btn = overlay.querySelector('.adv-ed-photo');
        if (btn) btn.textContent = 'Preparing photo…';
        try {
          const out = await shrinkPhoto(file);
          d.photo = out.photo;
          d.thumb = out.thumb;
          d.dirty = true;
        } catch (err) {
          toast(`${(err && err.message) || 'Couldn’t use that photo'} — try another one`);
        }
        sync();
        if (overlay.classList.contains('on')) openEditor(day, d);
      };
      fileInput.click();
    };

    const save = async (btn) => {
      sync();
      const text = d.text.trim();
      const hasPhoto = !!(d.photo || (saved && saved.thumb));
      if ((!hasPhoto && !photoOptional) || !text) { toast(needs); return; }
      if (d.couponOn && !d.coupon.trim()) { toast('Say what the coupon is good for'); return; }
      if (globalThis.navigator && navigator.onLine === false) { toast('You’re offline — connect and try again'); return; }
      btn.disabled = true;
      btn.textContent = 'Saving…';
      try {
        const fields = { text, caption: d.caption.trim(), coupon: d.couponOn ? d.coupon.trim() : '' };
        if (d.photo) { fields.photo = d.photo; fields.thumb = d.thumb; }
        let timer;
        await Promise.race([
          store.saveDoor(day, fields),
          new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('slow'), { code: 'advent/slow' })), SAVE_TIMEOUT_MS); }),
        ]).finally(() => clearTimeout(timer));
        clearDraft(day);
        await load().catch(() => {});
        closeOverlay();
        toast(day > unlockedCount(now()) ? `Saved · unlocks Dec ${day}` : `Saved · door ${day} is live`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = `Save door ${day}`;
        if (err && err.code === 'advent/slow') {
          // With offline persistence the write is queued, not lost.
          toast('Still sending — it will go through once you’re back online');
        } else {
          const why = err && err.code === 'permission-denied' ? 'not allowed (are the rules deployed?)' : (err && err.message) || 'unknown error';
          toast(`Couldn’t save — ${why}`);
        }
      }
    };

    overlay.onclick = (e) => {
      const act = e.target.closest('[data-act]');
      if (!act) return;
      switch (act.dataset.act) {
        case 'close':
          // Typed words survive as a draft; an unsaved photo does not.
          if (d.photo && !globalThis.confirm('Close without saving? The new photo will be lost.')) return;
          overlay.oninput = null;
          return closeOverlay();
        case 'pick':
          return pickPhoto();
        case 'coupon':
          sync();
          d.couponOn = !d.couponOn;
          d.dirty = true;
          writeDraft(day, d);
          act.classList.toggle('on', d.couponOn);
          act.setAttribute('aria-checked', String(d.couponOn));
          el('adv-ed-coupon').hidden = !d.couponOn;
          if (d.couponOn) el('adv-ed-coupon').focus();
          return undefined;
        case 'preview': {
          sync();
          const thumb = d.thumb || (saved && saved.thumb) || '';
          if ((!thumb && !photoOptional) || !d.text.trim()) { toast(needs); return undefined; }
          overlay.oninput = null;
          const show = () => openReveal(day, {
            preview: {
              text: d.text.trim(), caption: d.caption.trim(), coupon: d.couponOn ? d.coupon.trim() : '',
              thumb, photo: d.photo, redeemedAt: saved ? saved.redeemedAt : null,
              collage: saved ? saved.collage : 0,
            },
            onClose: () => openEditor(day, d),
            envelope: true,
          });
          if (day !== FINALE_DAY) return show();
          // Play the whole finale the way she will get it: the calendar
          // ripples, the doors are drawn into the last one, then the envelope.
          overlay.classList.remove('on');
          ripple().then(() => spectacle(show)).then((played) => { if (!played) show(); });
          return undefined;
        }
        case 'save':
          return save(act);
        default:
          return undefined;
      }
    };
  }

  // ---------- door taps ----------

  function nudge(el) {
    el.classList.remove('is-nudged');
    void el.offsetWidth; // restart the animation
    el.classList.add('is-nudged');
  }

  /**
   * The finale's opening beat: every door that already shows its photo pops
   * in turn, 1 to 23, so the calendar reads as the whole year at once.
   * Resolves when the last one has landed.
   */
  function ripple() {
    if (reducedMotion()) return Promise.resolve();
    const els = [...grid.querySelectorAll('.adv-door')]
      .filter((el) => Number(el.dataset.day) !== FINALE_DAY && el.querySelector('.adv-inner img') && !el.querySelector('.adv-flap'))
      .sort((a, b) => Number(a.dataset.day) - Number(b.dataset.day));
    if (!els.length) return Promise.resolve();
    finale = true;
    els.forEach((el, i) => {
      el.classList.remove('is-ripple');
      el.style.setProperty('--d', `${i * 70}ms`);
      void el.offsetWidth; // restart the animation
      el.classList.add('is-ripple');
    });
    return new Promise((resolve) => {
      setTimeout(() => {
        els.forEach((el) => el.classList.remove('is-ripple'));
        finale = false;
        resolve();
      }, (els.length - 1) * 70 + 600);
    });
  }

  /**
   * The last door's entrance, after the ripple. The other 23 doors leave the
   * wall, circle the last one and are drawn into it. It then turns through a
   * wheel of lives — frog to person; born, grown, together, old, gone, born
   * again — faster every lap, until it all collapses into a heart and a flash
   * of light. `onPeak` runs under that flash: open the letter there.
   * Resolves false, having done nothing, where it can't or shouldn't play.
   */
  async function spectacle(onPeak) {
    const door = grid.querySelector(`.adv-door[data-day="${FINALE_DAY}"]`);
    if (reducedMotion() || !door || typeof door.animate !== 'function') return false;
    finale = true;
    const layer = document.createElement('div');
    layer.className = 'adv-finale';
    layer.setAttribute('aria-hidden', 'true');
    screen.appendChild(layer);

    const play = async () => {
      const box = layer.getBoundingClientRect();
      const cx = box.width / 2;
      const cy = box.height * 0.44;
      const lift = (el) => {
        const r = el.getBoundingClientRect();
        const copy = el.cloneNode(true);
        copy.removeAttribute('style');
        copy.classList.remove('is-ripple', 'is-ready', 'is-nudged');
        copy.tabIndex = -1;
        return { copy, r, x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 };
      };
      const at = (el, r) => Object.assign(el.style, {
        left: `${r.left - box.left}px`, top: `${r.top - box.top}px`, width: `${r.width}px`, height: `${r.height}px`,
      });
      const spark = (emoji, reach, ms = 800) => {
        const el = document.createElement('span');
        el.className = 'adv-spark';
        el.textContent = emoji;
        el.style.left = `${cx}px`; el.style.top = `${cy}px`;
        layer.appendChild(el);
        const a = Math.random() * 2 * Math.PI;
        el.animate([
          { transform: 'translate(0, 0) scale(0.4)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * reach}px, ${Math.sin(a) * reach}px) scale(1.25) rotate(${Math.round(Math.random() * 120 - 60)}deg)`, opacity: 0 },
        ], { duration: ms, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)', fill: 'both' }).onfinish = () => el.remove();
      };

      // 1. Every door steps off the wall, exactly where it was.
      const flyers = [...grid.querySelectorAll('.adv-door')]
        .filter((el) => Number(el.dataset.day) !== FINALE_DAY)
        .sort((a, b) => Number(a.dataset.day) - Number(b.dataset.day))
        .map((el) => {
          const f = lift(el);
          f.copy.classList.add('adv-fly');
          at(f.copy, f.r);
          layer.appendChild(f.copy);
          return f;
        });
      const h = lift(door);
      const halo = document.createElement('div');
      halo.className = 'adv-halo';
      halo.style.left = `${cx}px`; halo.style.top = `${cy}px`;
      layer.appendChild(halo);
      const hero = document.createElement('div');
      hero.className = 'adv-hero';
      at(hero, h.r);
      hero.appendChild(h.copy);
      layer.appendChild(hero);
      grid.classList.add('is-staged');

      // 2. The last door rises to the middle of the night.
      const grow = Math.min(1.6, (box.width * 0.46) / h.r.width);
      hero.animate([
        { transform: 'none' },
        { transform: `translate(${cx - h.x}px, ${cy - h.y}px) scale(${grow})` },
      ], { duration: 800, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'both' });

      // 3. The others circle it and are drawn in, each one feeding its glow.
      const FLIGHT = 1800; const GAP = 70; const START = 550;
      halo.animate([
        { transform: 'scale(0.1)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ], { duration: START + flyers.length * GAP + FLIGHT, easing: 'ease-in', fill: 'both' });
      flyers.forEach((f, i) => {
        const frames = spiralPath(f.x - cx, f.y - cy).map((p) => ({
          transform: `translate(${(cx + p.x - f.x).toFixed(1)}px, ${(cy + p.y - f.y).toFixed(1)}px) rotate(${p.turn.toFixed(1)}deg) scale(${p.scale.toFixed(3)})`,
          opacity: p.opacity,
        }));
        f.copy.animate(frames, { duration: FLIGHT, delay: START + i * GAP, easing: 'ease-in', fill: 'both' }).onfinish = () => {
          f.copy.remove();
          hero.style.setProperty('--glow', ((i + 1) / flyers.length).toFixed(2));
          h.copy.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 170 });
          spark(SPARKS[i % SPARKS.length], 90 + Math.random() * 90);
        };
      });
      await pause(START + Math.max(0, flyers.length - 1) * GAP + FLIGHT + 260);

      // 4. The wheel of life. First the long way here…
      const life = document.createElement('span');
      life.className = 'adv-life';
      life.style.fontSize = `${Math.round(h.r.width * 0.5)}px`;
      hero.appendChild(life);
      hero.classList.add('is-turning');
      const show = (emoji, ms) => {
        life.textContent = emoji;
        if (ms >= 100) {
          life.animate([
            { transform: 'scale(0.5)', opacity: 0.2 },
            { transform: 'scale(1.14)', opacity: 1, offset: 0.6 },
            { transform: 'scale(1)', opacity: 1 },
          ], { duration: Math.min(280, ms) });
        }
        return pause(ms);
      };
      for (const emoji of LIFE_PROLOGUE) await show(emoji, 430);

      // …then round and round: born, grown, together, old, gone, born again.
      const size = Math.min(box.width * 0.94, 380);
      const wheel = document.createElement('div');
      wheel.className = 'adv-wheel';
      Object.assign(wheel.style, { left: `${cx}px`, top: `${cy}px`, width: `${size}px`, height: `${size}px`, margin: `${-size / 2}px 0 0 ${-size / 2}px` });
      wheel.innerHTML = `<div class="adv-spokes"></div>${LIFE_WHEEL.map((emoji, k) => {
        const a = (k / LIFE_WHEEL.length) * 2 * Math.PI - Math.PI / 2;
        const rr = size / 2 - 4;
        return `<span class="adv-station" style="--x:${(Math.cos(a) * rr).toFixed(1)}px;--y:${(Math.sin(a) * rr).toFixed(1)}px">${emoji}</span>`;
      }).join('')}`;
      layer.insertBefore(wheel, hero);
      const stations = [...wheel.querySelectorAll('.adv-station')];
      wheel.animate([{ transform: 'scale(0.5)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 450, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.2)', fill: 'both' });
      const spin = wheel.firstElementChild.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 7000, iterations: Infinity });
      for (let lap = 0; lap < LIFE_LAPS.length; lap++) {
        spin.playbackRate = 1 + lap * 3.5;
        for (let k = 0; k < LIFE_WHEEL.length; k++) {
          stations.forEach((el, j) => el.classList.toggle('is-lit', j === k));
          await show(LIFE_WHEEL[k], LIFE_LAPS[lap]);
        }
      }

      // 5. All of it, every time round, comes down to this.
      stations.forEach((el) => {
        el.classList.add('is-lit');
        el.animate([{ opacity: 1 }, { transform: 'translate(0, 0) scale(0.3)', opacity: 0 }], { duration: 380, easing: 'ease-in', fill: 'both' });
      });
      wheel.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.25)', opacity: 0 }], { duration: 420, delay: 120, easing: 'ease-in', fill: 'both' });
      await pause(300);
      life.textContent = '❤️';
      life.animate([
        { transform: 'scale(0.3)' }, { transform: 'scale(1.5)', offset: 0.3 }, { transform: 'scale(1.1)', offset: 0.5 },
        { transform: 'scale(1.6)', offset: 0.75 }, { transform: 'scale(1.3)' },
      ], { duration: 900, fill: 'both' });
      for (let i = 0; i < 18; i++) spark(SPARKS[i % SPARKS.length], 130 + Math.random() * 170, 1100);
      await pause(900);
    };

    try {
      await Promise.race([play(), pause(22000)]);
    } catch (err) {
      console.warn('advent finale', err);
    }
    // Whatever happened above, the letter opens: under a flash of light.
    layer.classList.add('is-white');
    await pause(460);
    try { onPeak(); } catch (err) { console.warn('advent finale', err); }
    grid.classList.remove('is-staged');
    finale = false;
    renderGrid();
    await pause(260);
    layer.classList.add('is-leaving');
    await pause(850);
    layer.remove();
    return true;
  }

  grid.addEventListener('click', async (e) => {
    let el = e.target.closest('.adv-door');
    if (!el) return;
    if (finale) return; // mid-ripple: taps wait
    const day = Number(el.dataset.day);
    if (isAuthor) return openEditor(day);

    // Left open over midnight: this door unlocked after our last load, so what
    // we hold for it is stale. Fetch before deciding what it is.
    if (needsReload({ day, loadedCount, now: now() })) {
      await load().catch(() => {});
      renderGrid();
      renderCard();
      el = grid.querySelector(`.adv-door[data-day="${day}"]`);
      if (!el) return undefined;
    }

    let state = stateOf(day);
    // A shut door whose day has come may have been written since we last
    // looked: check quietly (at most every few seconds) before answering.
    if (state === 'locked' && day <= unlockedCount(now()) && Date.now() - lastPeek > 4000) {
      lastPeek = Date.now();
      await load().catch(() => {});
      renderGrid();
      renderCard();
      el = grid.querySelector(`.adv-door[data-day="${day}"]`);
      if (!el) return undefined;
      state = stateOf(day);
      // It just appeared: let it glow rather than fling it open under her finger.
      if (state === 'ready') return undefined;
    }
    if (state === 'locked') {
      // One answer for every shut door, whether it's a future day or simply
      // not written yet: she shouldn't be able to tell which.
      nudge(el);
      patience = nextPatience(patience, Math.random());
      return toast(PATIENCE[patience]);
    }
    if (state === 'opened') return openReveal(day);

    // ready: swing the door open, remember that she opened it, then reveal.
    if (el.classList.contains('is-opening')) return undefined;
    if (day === FINALE_DAY) {
      // The last door: the other 23 answer first.
      await ripple();
      el = grid.querySelector(`.adv-door[data-day="${day}"]`);
      if (!el || el.classList.contains('is-opening')) return undefined;
      const played = await spectacle(() => {
        stamp(day, 'openedAt');
        store.markOpened(day).catch(() => {});
        openReveal(day, { envelope: true });
      });
      if (played) return undefined;
      el = grid.querySelector(`.adv-door[data-day="${day}"]`);
      if (!el) return undefined;
    }
    el.classList.remove('is-ready');
    el.classList.add('is-opening');
    stamp(day, 'openedAt');
    store.markOpened(day).catch(() => {}); // worst case it glows again next launch
    setTimeout(() => openReveal(day, { envelope: true }), reducedMotion() ? 0 : 620);
    return undefined;
  });

  screen.querySelector('[data-act="back"]').addEventListener('click', () => {
    overlay.classList.remove('on');
    onBack();
  });

  // ---------- public ----------

  const opening = () => finale || !!grid.querySelector('.is-opening');

  async function refresh() {
    try {
      await load();
    } catch (err) {
      console.warn('Advent: could not load doors', err);
    }
    renderCard();
    if (screen.classList.contains('active') && !overlay.classList.contains('on') && !opening()) renderGrid();
  }

  /** Show the calendar. `day` (author) jumps straight into that door's editor. */
  async function open(day) {
    overlay.classList.remove('on');
    onOpen();
    renderGrid();
    if (isAuthor && day) openEditor(day);
    try {
      await load();
      if (failed.size) toast('Some doors didn’t load — check your connection');
    } catch (err) {
      console.warn('Advent: could not load doors', err);
      toast('Couldn’t load the calendar — check your connection');
    }
    if (!overlay.classList.contains('on') && !opening()) renderGrid();
    renderCard();
  }

  return { refresh, open };
}
