// Advent calendar — the rewind.
//
// A year-end look back, in the shape of a story: full-screen slides that move
// on by themselves, with a row of progress bars on top. Tap the right side to
// skip ahead, the left to go back, hold to pause, swipe either way. It opens
// with a title and a few numbers, walks through every door, shows off some
// statistics, and ends on a small review form for her — which he gets to read
// in the same place.
//
// All copy and arithmetic live in advent-logic.js; this file is the DOM.

import {
  rewindStats, rewindSlides, doorExcerpt, escapeHtml, cleanFeedback, cheeseLabel,
  AGAIN_OPTIONS, FEEDBACK_NOTE_MAX,
} from './advent-logic.js';

// How long each kind of slide stays up (ms). The form waits for her.
const DURATION = { title: 5500, numbers: 7000, door: 5500, clock: 7500, words: 7500, coupons: 8000 };
const SEND_TIMEOUT_MS = 15000;
const CONFETTI = ['🎄', '✨', '❄️', '⭐', '🎁', '❤️', '🔔', '🎉'];
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Play the rewind over `host`. `doors` is the calendar's Map<day, door>;
 * `feedback` her review so far, if any. Calls `onSeen` when the last slide is
 * reached, `onFeedback(review)` when she sends one, `onClose` when it shuts.
 */
export function openRewind({
  host, doors, store, isAuthor, authorName, recipientName,
  feedback = null, onSeen = () => {}, onFeedback = () => {}, onClose = () => {},
}) {
  const stats = rewindStats(doors);
  const slides = rewindSlides({ doors, stats });
  const her = isAuthor ? recipientName : 'you';
  const Her = isAuthor ? recipientName : 'You';
  const opened = [...doors.values()].filter((d) => d.text && d.openedAt).length;
  const photos = new Map(); // day -> full photo, once fetched
  let review = feedback;
  let idx = -1;
  let elapsed = 0;
  let held = false;
  let closed = false;
  let down = null;

  const root = document.createElement('div');
  root.className = 'adv-rw';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Advent rewind');
  root.innerHTML = `
    <div class="adv-rw-stage"></div>
    <div class="adv-rw-bars" aria-hidden="true">${slides.map(() => '<i><b></b></i>').join('')}</div>
    <button type="button" class="adv-rw-x" aria-label="Close the rewind">✕</button>`;
  const stage = root.querySelector('.adv-rw-stage');
  const fills = [...root.querySelectorAll('.adv-rw-bars b')];
  host.appendChild(root);

  // ---------- little effects ----------

  function confetti(n = 26) {
    if (typeof root.animate !== 'function') return;
    const box = root.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const el = document.createElement('span');
      el.className = 'adv-rw-bit';
      el.textContent = CONFETTI[i % CONFETTI.length];
      el.style.left = `${Math.random() * 100}%`;
      root.appendChild(el);
      el.animate([
        { transform: 'translateY(-40px) rotate(0deg)', opacity: 1 },
        { transform: `translate(${Math.round(Math.random() * 120 - 60)}px, ${box.height + 60}px) rotate(${Math.round(Math.random() * 720 - 360)}deg)`, opacity: 0.9 },
      ], { duration: 1500 + Math.random() * 1500, delay: Math.random() * 500, easing: 'cubic-bezier(0.3, 0.1, 0.7, 1)', fill: 'both' })
        .onfinish = () => el.remove();
    }
  }

  /** Run every [data-count] in `el` up from zero. */
  function countUp(el) {
    const targets = [...el.querySelectorAll('[data-count]')];
    const start = performance.now();
    const step = (t) => {
      if (closed || !el.isConnected) return;
      const p = Math.min(1, (t - start) / 1300);
      const eased = 1 - (1 - p) ** 3;
      for (const b of targets) b.textContent = Math.round(Number(b.dataset.count) * eased).toLocaleString('en');
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function loadPhoto(day) {
    if (photos.has(day)) return Promise.resolve(photos.get(day));
    const door = doors.get(day);
    if (!door || !door.thumb) return Promise.resolve(null);
    return store.loadPhoto(day).then((photo) => {
      if (photo) photos.set(day, photo);
      return photo;
    }).catch(() => null);
  }

  // ---------- slides ----------

  const row = (n, label, i) => `<p class="adv-rw-stat" style="--i:${i}"><b data-count="${n}">0</b><span>${label}</span></p>`;

  const render = {
    title: () => `
      <p class="adv-rw-eyebrow" style="--i:0">Advent 2026</p>
      <h2 class="adv-rw-big" style="--i:1">The<br>Rewind</h2>
      <div class="adv-rw-chips" aria-hidden="true">${Array.from({ length: 24 }, (_, k) => `<span style="--i:${k}">${k + 1}</span>`).join('')}</div>
      <p class="adv-rw-sub" style="--i:5">Twenty-four doors, one December.<br>Let’s look back.</p>
      <p class="adv-rw-tap">tap to skip ahead · hold to pause</p>`,

    numbers: () => `
      <p class="adv-rw-eyebrow" style="--i:0">In numbers</p>
      ${row(opened, opened === 1 ? 'door opened' : 'doors opened', 1)}
      ${row(stats.words, `words from ${escapeHtml(authorName)}`, 2)}
      ${row(stats.hearts, 'hearts ❤️', 3)}
      <p class="adv-rw-sub" style="--i:5">Not that anyone is counting.</p>`,

    door: ({ day }) => {
      const door = doors.get(day);
      const src = photos.get(day) || door.thumb;
      return `
        <span class="adv-rw-ghost" aria-hidden="true">${day}</span>
        <p class="adv-rw-eyebrow" style="--i:0">December ${day}</p>
        <figure class="adv-rw-pol adv-rw-in${day % 4}" style="--tilt:${((day % 5) - 2) * 1.4}deg">
          ${src ? `<img src="${escapeHtml(src)}" alt="">` : '<span class="adv-rw-letter">💌</span>'}
          ${door.caption ? `<figcaption>${escapeHtml(door.caption)}</figcaption>` : ''}
        </figure>
        <p class="adv-rw-quote" style="--i:3">${escapeHtml(doorExcerpt(door.text))}</p>
        ${door.coupon ? `<p class="adv-rw-ticket" style="--i:4">🎟 ${escapeHtml(door.coupon)}${door.redeemedAt ? ' <b>redeemed ✓</b>' : ''}</p>` : ''}`;
    },

    clock: () => `
      <p class="adv-rw-eyebrow" style="--i:0">Door o’clock ⏰</p>
      <h2 class="adv-rw-big is-clock" style="--i:1">${stats.usual}</h2>
      <p class="adv-rw-sub" style="--i:2">is when ${escapeHtml(her)} usually opened the day’s door.</p>
      <p class="adv-rw-line" style="--i:4">⚡ Quickest: <b>door ${stats.fastest.day}</b>, open by ${stats.fastest.clock}</p>
      ${stats.slowest ? `<p class="adv-rw-line" style="--i:5">😴 Slowest: <b>door ${stats.slowest.day}</b>, kept waiting until ${stats.slowest.clock}</p>` : ''}`,

    words: () => `
      <p class="adv-rw-eyebrow" style="--i:0">${escapeHtml(authorName)}, by the numbers</p>
      ${row(stats.sorries, 'times “sorry” 🙇', 1)}
      ${row(stats.thanks, 'times “thank you” 🙏', 2)}
      ${row(stats.promises, 'promises made 🤞', 3)}
      <p class="adv-rw-sub" style="--i:5">The promises all still stand.</p>`,

    coupons: () => {
      const done = stats.coupons.filter((c) => c.redeemed).length;
      const left = stats.coupons.length - done;
      return `
        <p class="adv-rw-eyebrow" style="--i:0">The coupon book 🎟</p>
        <p class="adv-rw-stat" style="--i:1"><b data-count="${done}">0</b><span>of ${stats.coupons.length} redeemed</span></p>
        <ul class="adv-rw-tickets">${stats.coupons.slice(0, 8).map((c, k) => `
          <li style="--i:${k + 2}" class="${c.redeemed ? 'is-done' : ''}"><span>${escapeHtml(c.coupon)}</span><i>${c.redeemed ? 'redeemed' : 'still yours'}</i></li>`).join('')}
        </ul>
        <p class="adv-rw-sub" style="--i:${Math.min(8, stats.coupons.length) + 3}">${left === 0
    ? `${escapeHtml(Her)} cashed in every single one. Ruthless. 🫡`
    : `${left} still waiting to be claimed.`}</p>`;
    },

    form: () => (isAuthor ? reviewHtml() : formHtml()),
  };

  const foot = `
    <div class="adv-rw-foot">
      <button type="button" data-nav="again">↺ Watch again</button>
      <button type="button" data-nav="close">Done</button>
    </div>`;

  function formHtml() {
    const r = review || cleanFeedback({});
    return `
      <div class="adv-rw-form">
        <p class="adv-rw-eyebrow">That’s a wrap 🎁</p>
        <h2 class="adv-rw-h">One tiny review</h2>
        <p class="adv-rw-sub">Goes straight to ${escapeHtml(authorName)}. Be honest. (Be nice.)</p>

        <div class="adv-rw-q" data-q="trees">
          <span class="adv-rw-ql">How was it?</span>
          <div class="adv-rw-trees" role="radiogroup" aria-label="Trees out of five">
            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-tree="${n}" class="${n <= r.trees ? 'on' : ''}" role="radio" aria-checked="${n === r.trees}" aria-label="${n} of 5">🎄</button>`).join('')}
          </div>
        </div>

        <div class="adv-rw-q">
          <span class="adv-rw-ql">Favourite door</span>
          <div class="adv-rw-favs">
            ${slides.filter((s) => s.kind === 'door').map(({ day }) => {
    const d = doors.get(day);
    return `<button type="button" data-fav="${day}" class="${r.favourite === day ? 'on' : ''}" aria-pressed="${r.favourite === day}" aria-label="Door ${day}">${d.thumb ? `<img src="${escapeHtml(d.thumb)}" alt="">` : '<span>💌</span>'}<i>${day}</i></button>`;
  }).join('')}
          </div>
        </div>

        <div class="adv-rw-q">
          <label class="adv-rw-ql" for="adv-rw-cheese">Cheese level 🧀</label>
          <input type="range" id="adv-rw-cheese" min="0" max="100" step="5" value="${r.cheese}">
          <output class="adv-rw-cheese-out">${escapeHtml(cheeseLabel(r.cheese))}</output>
        </div>

        <div class="adv-rw-q">
          <span class="adv-rw-ql">Again next year?</span>
          <div class="adv-rw-again">
            ${AGAIN_OPTIONS.map((o) => `<button type="button" data-again="${o.id}" class="${r.again === o.id ? 'on' : ''}" aria-pressed="${r.again === o.id}">${escapeHtml(o.label)}</button>`).join('')}
          </div>
        </div>

        <div class="adv-rw-q">
          <label class="adv-rw-ql" for="adv-rw-note">Anything else for ${escapeHtml(authorName)}?</label>
          <textarea id="adv-rw-note" maxlength="${FEEDBACK_NOTE_MAX}" placeholder="Requests, complaints, compliments…">${escapeHtml(r.note)}</textarea>
        </div>

        <button type="button" class="adv-btn is-teal adv-rw-send">${review ? 'Update my review' : `Send to ${escapeHtml(authorName)} 💌`}</button>
        <p class="adv-rw-status" role="status">${review ? 'You’ve sent this already. Change your mind any time.' : ''}</p>
        ${foot}
      </div>`;
  }

  function reviewHtml() {
    if (!review) {
      return `
        <div class="adv-rw-form">
          <p class="adv-rw-eyebrow">That’s a wrap 🎁</p>
          <h2 class="adv-rw-h">No review yet</h2>
          <p class="adv-rw-sub">${escapeHtml(recipientName)} gets a little form here: trees out of five, her favourite door, a cheese level, “again next year?” and room for a note. Her answers will show up on this page.</p>
          ${foot}
        </div>`;
    }
    const fav = review.favourite ? doors.get(review.favourite) : null;
    const again = AGAIN_OPTIONS.find((o) => o.id === review.again);
    const when = new Date(review.at).toLocaleDateString('en', { day: 'numeric', month: 'short' });
    return `
      <div class="adv-rw-form is-review">
        <p class="adv-rw-eyebrow">The verdict ★</p>
        <h2 class="adv-rw-h">${escapeHtml(recipientName)}’s review</h2>
        <div class="adv-rw-q">
          <span class="adv-rw-ql">How was it?</span>
          <div class="adv-rw-trees is-fixed" aria-label="${review.trees} of 5 trees">${[1, 2, 3, 4, 5].map((n) => `<span class="${n <= review.trees ? 'on' : ''}">🎄</span>`).join('')}</div>
        </div>
        ${fav ? `<div class="adv-rw-q"><span class="adv-rw-ql">Favourite door</span>
          <div class="adv-rw-favs is-fixed"><span class="on">${fav.thumb ? `<img src="${escapeHtml(fav.thumb)}" alt="">` : '<span>💌</span>'}<i>${review.favourite}</i></span><p>${escapeHtml(doorExcerpt(fav.text, 90))}</p></div></div>` : ''}
        <div class="adv-rw-q">
          <span class="adv-rw-ql">Cheese level 🧀</span>
          <div class="adv-rw-meter"><b style="width:${review.cheese}%"></b></div>
          <output class="adv-rw-cheese-out">${escapeHtml(cheeseLabel(review.cheese))}</output>
        </div>
        ${again ? `<div class="adv-rw-q"><span class="adv-rw-ql">Again next year?</span><div class="adv-rw-again is-fixed"><span class="on">${escapeHtml(again.label)}</span></div></div>` : ''}
        ${review.note ? `<div class="adv-rw-q"><span class="adv-rw-ql">And she says</span><p class="adv-rw-said">${escapeHtml(review.note)}</p></div>` : ''}
        <p class="adv-rw-status">Sent ${escapeHtml(when)}.</p>
        ${foot}
      </div>`;
  }

  // ---------- the form ----------

  function readForm() {
    const q = (sel) => stage.querySelector(sel);
    return cleanFeedback({
      trees: stage.querySelectorAll('.adv-rw-trees button.on').length,
      favourite: (q('.adv-rw-favs button.on') || { dataset: {} }).dataset.fav,
      cheese: q('#adv-rw-cheese').value,
      again: (q('.adv-rw-again button.on') || { dataset: {} }).dataset.again,
      note: q('#adv-rw-note').value,
    });
  }

  async function send(btn) {
    const status = stage.querySelector('.adv-rw-status');
    const fields = readForm();
    if (!fields.trees) {
      const trees = stage.querySelector('[data-q="trees"]');
      trees.classList.remove('is-nudged');
      void trees.offsetWidth;
      trees.classList.add('is-nudged');
      status.textContent = 'Pick your trees first 🎄';
      return;
    }
    if (globalThis.navigator && navigator.onLine === false) { status.textContent = 'You’re offline. Connect and try again.'; return; }
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      let timer;
      await Promise.race([
        store.saveFeedback(fields),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), SEND_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      review = { ...fields, at: Date.now() };
      onFeedback(review);
      btn.textContent = 'Update my review';
      status.textContent = `Sent to ${authorName} ✓ Thank you ❤️`;
      confetti(40);
    } catch (err) {
      console.warn('Advent rewind: review not sent', err);
      btn.textContent = review ? 'Update my review' : `Send to ${authorName} 💌`;
      status.textContent = 'That didn’t go through. Check your connection and try again.';
    }
    btn.disabled = false;
  }

  stage.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t || !stage.contains(t)) return;
    if (t.dataset.nav === 'again') { go(0); return; }
    if (t.dataset.nav === 'close') { close(); return; }
    if (t.dataset.tree) {
      const n = Number(t.dataset.tree);
      stage.querySelectorAll('.adv-rw-trees button').forEach((b) => {
        const on = Number(b.dataset.tree) <= n;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(Number(b.dataset.tree) === n));
      });
      return;
    }
    const group = t.dataset.fav ? '.adv-rw-favs' : t.dataset.again ? '.adv-rw-again' : null;
    if (group) {
      const was = t.classList.contains('on');
      stage.querySelectorAll(`${group} button`).forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
      if (!was) { t.classList.add('on'); t.setAttribute('aria-pressed', 'true'); }
      return;
    }
    if (t.classList.contains('adv-rw-send')) send(t);
  });
  stage.addEventListener('input', (e) => {
    if (e.target.id !== 'adv-rw-cheese') return;
    stage.querySelector('.adv-rw-cheese-out').textContent = cheeseLabel(Number(e.target.value));
  });

  // ---------- moving through it ----------

  const isForm = () => idx >= 0 && slides[idx].kind === 'form';

  function go(to) {
    if (closed) return;
    const next = Math.max(0, Math.min(slides.length - 1, to));
    if (next === idx) return;
    idx = next;
    elapsed = 0;
    const slide = slides[idx];
    // Door slides take their colour from the day, so neighbours never match.
    const shade = slide.kind === 'door' ? slide.day % 6 : { title: 0, numbers: 2, clock: 3, words: 4, coupons: 1, form: 6 }[slide.kind];
    stage.innerHTML = `<section class="adv-rw-slide is-${slide.kind} adv-rw-b${shade}">${render[slide.kind](slide)}</section>`;
    fills.forEach((b, i) => { b.style.transform = `scaleX(${i < idx || (i === idx && !DURATION[slide.kind]) ? 1 : 0})`; });
    countUp(stage);

    if (slide.kind === 'door') {
      // The grid only has thumbnails: sharpen this one, and fetch the next ahead of time.
      const { day } = slide;
      const img = stage.querySelector('.adv-rw-pol img');
      loadPhoto(day).then((photo) => { if (photo && img && img.isConnected) img.src = photo; });
    }
    const ahead = slides[idx + 1];
    if (ahead && ahead.kind === 'door') loadPhoto(ahead.day);
    if (slide.kind === 'title') confetti(18);
    if (slide.kind === 'form') { onSeen(); if (!isAuthor && !review) confetti(22); }
  }

  let last = 0;
  const tick = (t) => {
    if (closed) return;
    const dt = last ? Math.min(100, t - last) : 0;
    last = t;
    const total = idx >= 0 ? DURATION[slides[idx].kind] : 0;
    if (total && !held && !document.hidden) {
      elapsed += dt;
      fills[idx].style.transform = `scaleX(${Math.min(1, elapsed / total).toFixed(4)})`;
      if (elapsed >= total) go(idx + 1);
    }
    requestAnimationFrame(tick);
  };

  // Tap right to skip ahead, left to go back; hold to pause; swipe either way.
  // The form is an ordinary scrolling page and takes no part in any of that.
  stage.addEventListener('pointerdown', (e) => {
    if (isForm() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    down = { x: e.clientX, t: e.timeStamp, id: e.pointerId };
    held = true;
  });
  const lift = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x;
    const quick = e.timeStamp - down.t < 350;
    down = null;
    held = false;
    if (e.type !== 'pointerup') return;
    if (Math.abs(dx) > 45) { go(idx + (dx < 0 ? 1 : -1)); return; }
    if (!quick) return; // that was a pause
    const box = root.getBoundingClientRect();
    go(idx + (e.clientX - box.left < box.width * 0.3 ? -1 : 1));
  };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);

  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') go(idx + 1);
    if (e.key === 'ArrowLeft') go(idx - 1);
  };
  document.addEventListener('keydown', onKey);

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    root.classList.add('is-leaving');
    pause(260).then(() => root.remove());
    onClose();
  }
  root.querySelector('.adv-rw-x').addEventListener('click', close);

  go(0);
  requestAnimationFrame(tick);
  return { close };
}
