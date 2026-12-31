// Advent calendar — pure logic (no DOM, no Firebase), so it runs under node.
// Tests: node js/advent-logic.test.mjs

export const ADVENT_YEAR = 2026;
// Doors unlock at local midnight in UTC+9 (Japan / Korea).
export const UNLOCK_OFFSET_HOURS = 9;
export const AUTHOR_EMAIL = 'galraz@gmail.com';
// Firestore caps a document at 1 MiB; keep the photo data URL well under it.
export const MAX_PHOTO_CHARS = 900000;
// [long edge in px, JPEG quality], tried in order: the first result that fits
// under MAX_PHOTO_CHARS is stored. 2048px is comfortably more than a phone
// shows at full width (about 1300px), so there is room to zoom; the last steps
// are the fallback for unusually detailed photos.
export const PHOTO_ATTEMPTS = [
  [2048, 0.86], [2048, 0.8], [2048, 0.74],
  [1600, 0.82], [1600, 0.74],
  [1400, 0.74], [1400, 0.66], [1400, 0.58], [1400, 0.5], [1400, 0.42],
];
// Thumbnails fill doors up to ~170 CSS px (the big 24), i.e. ~510 device px.
export const THUMB_EDGE = 480;

const DAY_MS = 86400000;
// The dashboard card and header button go away at the end of January (the
// rewind and its review form live behind them); the calendar stays in Settings.
const CARD_HIDE_AT = Date.UTC(ADVENT_YEAR + 1, 1, 1) - UNLOCK_OFFSET_HOURS * 3600000;
// The rewind — the year-end look back over all the doors — opens on Christmas Day.
const REWIND_FROM = Date.UTC(ADVENT_YEAR, 11, 25) - UNLOCK_OFFSET_HOURS * 3600000;

// The calendar face: [day, column, row, width, height, shape].
// Fixed layout on a 4x8 grid, numbers shuffled like a paper calendar.
export const SLOTS = [
  [7, 1, 1, 2, 1, 'pill'], [15, 3, 1, 1, 1, 'round'], [2, 4, 1, 1, 2, 'arch'],
  [20, 1, 2, 1, 1, 'sq'], [11, 2, 2, 1, 1, 'arch'], [4, 3, 2, 1, 1, 'sq'],
  [18, 1, 3, 1, 1, 'round'], [9, 2, 3, 1, 1, 'sq'], [13, 3, 3, 2, 1, 'sq'],
  [5, 1, 4, 1, 1, 'arch'], [24, 2, 4, 2, 2, 'arch'], [22, 4, 4, 1, 1, 'round'],
  [16, 1, 5, 1, 2, 'arch'], [1, 4, 5, 1, 1, 'sq'],
  [8, 2, 6, 1, 1, 'round'], [21, 3, 6, 1, 1, 'arch'], [12, 4, 6, 1, 1, 'sq'],
  [3, 1, 7, 1, 1, 'sq'], [17, 2, 7, 1, 1, 'arch'], [6, 3, 7, 2, 1, 'pill'],
  [23, 1, 8, 1, 1, 'round'], [10, 2, 8, 1, 1, 'sq'], [19, 3, 8, 1, 1, 'arch'], [14, 4, 8, 1, 1, 'round'],
];

export function doorId(day) {
  return `${ADVENT_YEAR}-12-${String(day).padStart(2, '0')}`;
}

/** The instant door `day` unlocks. */
export function unlockDate(day) {
  return new Date(Date.UTC(ADVENT_YEAR, 11, day) - UNLOCK_OFFSET_HOURS * 3600000);
}

/** How many doors have unlocked by `now`: 0 before Dec 1, capped at 24. */
export function unlockedCount(now) {
  const n = Math.floor((now.getTime() - unlockDate(1).getTime()) / DAY_MS) + 1;
  return Math.max(0, Math.min(24, n));
}

const hasContent = (door) => !!(door && door.text);

/**
 * Recipient: 'locked' | 'ready' | 'opened'.
 * Author:    'empty' | 'set' | 'live' | 'seen' | 'used'.
 *
 * The recipient must not be able to tell which doors have been written, so a
 * door with nothing behind it yet looks exactly like one that hasn't unlocked:
 * shut, with a "be patient" line when tapped.
 *
 * `denied` means the server refused the read (e.g. the device clock is ahead):
 * the server is the authority, so the door is locked.
 */
export function doorState({ day, now, door, isAuthor, denied = false }) {
  const unlocked = day <= unlockedCount(now);
  if (isAuthor) {
    if (!hasContent(door)) return 'empty';
    if (!unlocked) return 'set';
    if (door.redeemedAt) return 'used';
    if (door.openedAt) return 'seen';
    return 'live';
  }
  if (denied || !unlocked || !hasContent(door)) return 'locked';
  return door.openedAt ? 'opened' : 'ready';
}

// What a shut door says when she taps it. Deliberately the same for "not
// today yet" and "not written yet".
export const PATIENCE = [
  'Be patient! 😌',
  'Patience, my love.',
  'Not yet. Good things take time.',
  'No peeking! 🙈',
  'Soon. Very soon.',
  'Nice try. Come back later 😏',
  'This one is still wrapped 🎁',
  'Almost… but not today.',
];

/** Index of the next line to show: random (`r` in [0, 1)), never the one she just saw. */
export function nextPatience(prev, r) {
  const n = PATIENCE.length;
  if (prev < 0 || prev >= n) return Math.min(n - 1, Math.floor(r * n));
  const i = Math.min(n - 2, Math.floor(r * (n - 1)));
  return i >= prev ? i + 1 : i;
}

/**
 * Whether the calendar's entry point (the header button) is shown at all:
 * Dec 1 – Jan 6 for the recipient, and ahead of Dec 1 for the author, who
 * needs to get in to write. Afterwards the calendar lives on in Settings.
 */
export function entryVisible({ now, isAuthor }) {
  if (now.getTime() >= CARD_HIDE_AT) return false;
  return isAuthor || unlockedCount(now) > 0;
}

/**
 * Copy for the dashboard card, or null when there is nothing to announce.
 * The card is news, not a fixture: it shows when a door is waiting to be
 * opened (recipient) or still needs writing (author), and otherwise stays
 * out of the way — the header button is the permanent way in.
 *
 * `doors` is a Map<day, door>. `blocked` holds days whose read was refused or
 * failed; we know nothing about those, so they are never announced.
 */
export function cardCopy({ now, doors, isAuthor, authorName, recipientName, blocked = new Set(), rewind = null }) {
  if (!entryVisible({ now, isAuthor })) return null;
  const count = unlockedCount(now);
  const name = authorName || 'Your person';

  if (!isAuthor) {
    // Newest unlocked door that has something in it and hasn't been opened.
    for (let d = count; d >= 1; d--) {
      if (blocked.has(d)) continue;
      const door = doors.get(d);
      if (hasContent(door) && !door.openedAt) {
        return { day: d, line: `Door ${d} is waiting for you`, sub: `A little something from ${name}`, cta: 'Open', ready: true };
      }
    }
    if (rewind === 'ready') {
      return { day: 24, mini: '▶', rewind: true, line: 'Your advent rewind is ready', sub: 'All 24 doors in two minutes, and one tiny form', cta: 'Watch', ready: true };
    }
    return null;
  }

  if (count === 0) {
    return hasContent(doors.get(1))
      ? null
      : { day: 1, line: 'Door 1 is empty', sub: 'It opens on Dec 1 — write it before midnight', cta: 'Write', ready: true };
  }
  const today = doors.get(count);
  if (!hasContent(today)) {
    return { day: count, line: `Door ${count} is empty`, sub: 'It stays shut until you write it', cta: 'Write', ready: true };
  }
  if (count < 24 && !hasContent(doors.get(count + 1))) {
    const status = today.openedAt ? `Door ${count} was opened ✓` : `Door ${count} is live · not opened yet`;
    return { day: count + 1, line: 'Tomorrow’s door is empty', sub: status, cta: 'Write', ready: false };
  }
  if (rewind === 'reviewed') {
    return { day: 24, mini: '★', rewind: true, line: `${recipientName || 'She'} reviewed your calendar`, sub: 'It’s at the end of the rewind', cta: 'Read', ready: true };
  }
  return null;
}

/**
 * Re-apply stamps this device set itself ("she opened it", "she redeemed it")
 * onto freshly loaded doors. A reload can race the write — a pending server
 * timestamp reads back as null — and must not snap an opened door shut.
 * Server values win as soon as they exist. Mutates and returns `doors`.
 */
export function applyLocalStamps(doors, local) {
  for (const [day, stamps] of local) {
    const door = doors.get(day);
    if (!door) continue;
    if (!door.openedAt && stamps.openedAt) door.openedAt = stamps.openedAt;
    if (!door.redeemedAt && stamps.redeemedAt) door.redeemedAt = stamps.redeemedAt;
  }
  return doors;
}

/**
 * True when `day` has unlocked since the doors were last loaded (the screen
 * was left open over midnight): what we hold for it is stale, so fetch before
 * deciding whether it is ready or still shut.
 */
export function needsReload({ day, loadedCount, now }) {
  return day > loadedCount && day <= unlockedCount(now);
}

// The last door is the finale: it opens as a letter instead of a photo card.
export const FINALE_DAY = 24;

/**
 * A letter's text as paragraphs: split on blank lines, keep single line
 * breaks inside a paragraph (a signature block, a short list).
 */
export function letterParagraphs(text) {
  return String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Stored id of the i-th (0-based) collage photo: c01, c02, … */
export function collageId(i) {
  return `c${String(i + 1).padStart(2, '0')}`;
}

/**
 * Deal collage photos into `rows` rows, round-robin, so each row mixes early
 * and late photos. No empty rows.
 */
export function collageRows(items, rows) {
  const out = Array.from({ length: Math.max(1, Math.min(rows, items.length)) }, () => []);
  items.forEach((item, i) => out[i % out.length].push(item));
  return items.length ? out : [];
}

// How fast a collage row drifts on its own (px/s), and how quickly a flicked
// row settles back into that drift (per second).
export const DRIFT_SPEED = 24;
const DRIFT_EASE = 2.2;

/**
 * A collage row is its photos twice over, `span` px each, so any offset can
 * be folded into (-span, 0] without a visible jump.
 */
export function wrapOffset(x, span) {
  if (!(span > 0)) return 0;
  const m = x % span;
  return m > 0 ? m - span : m;
}

/**
 * One frame of a collage row: `x` is its offset in px, `v` its speed in px/s.
 * Left alone the speed eases back to `base`, the row's own drift, so a flick
 * coasts and then settles. A resting finger (`held`) stops it dead.
 */
export function driftStep({ x, v }, { base, span, dt, held = false }) {
  if (held) return { x, v: 0 };
  const next = v + (base - v) * Math.min(1, dt * DRIFT_EASE);
  return { x: wrapOffset(x + next * dt, span), v: next };
}

// The last door's entrance turns through a wheel of lives. A prologue plays
// once (frog to person), then the wheel: born, growing up, together, old,
// gone, born again.
export const LIFE_PROLOGUE = ['🐸', '🐒', '🧍'];
export const LIFE_WHEEL = ['👶', '🧒', '👫', '🧓', '💀', '🪷'];
// How long each life lasts on each turn of the wheel (ms): it speeds up.
export const LIFE_LAPS = [400, 130, 60, 36];

/**
 * The path one door flies as it is drawn into the last door: from (dx, dy)
 * relative to the centre, swinging around it and in. Returns `steps + 1`
 * points { x, y, scale, turn (deg), opacity }: the first is where it starts,
 * the last is the centre. Doors right next to the centre still swing out wide.
 */
export function spiralPath(dx, dy, steps = 24, turns = 1.35) {
  const r0 = Math.hypot(dx, dy);
  const a0 = Math.atan2(dy, dx);
  const wide = Math.max(r0, 120);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const r = (r0 + (wide - r0) * Math.min(1, t * 4)) * (1 - t * t);
    const a = a0 + turns * 2 * Math.PI * t ** 1.5;
    return {
      x: r * Math.cos(a), y: r * Math.sin(a),
      scale: 1 - 0.85 * t, turn: 400 * t, opacity: t < 0.8 ? 1 : (1 - t) / 0.2,
    };
  });
}

// ---------- the rewind: a year-end look back over all the doors ----------

/** Milliseconds from a number, a Date or a Firestore timestamp; 0 for nothing. */
export function toMillis(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.getTime === 'function') return v.getTime();
  if (typeof v.seconds === 'number') return v.seconds * 1000 + (v.nanoseconds || 0) / 1e6;
  return 0;
}

/** The rewind exists from Christmas Day until the calendar's entry goes away. */
export function rewindVisible({ now, doors }) {
  const t = now.getTime();
  if (t < REWIND_FROM || t >= CARD_HIDE_AT) return false;
  return [...doors.values()].some(hasContent);
}

const count = (text, re) => (text.match(re) || []).length;
const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.floor(minutes % 60)).padStart(2, '0')}`;

/**
 * The numbers the rewind shows off. Opening times are read on the calendar's
 * own clock (UTC+9): how far into its day each door was opened.
 */
export function rewindStats(doors) {
  const written = [...doors.values()].filter(hasContent).sort((a, b) => a.day - b.day);
  const all = written.map((d) => d.text).join('\n');
  const opened = written
    .map((d) => ({ day: d.day, minutes: (toMillis(d.openedAt) - unlockDate(d.day).getTime()) / 60000 }))
    // Stamps from this device, or from a wrong clock, can sit outside the day.
    .filter((o) => o.minutes >= 0 && o.minutes < 24 * 60 * 40)
    .sort((a, b) => a.minutes - b.minutes);
  const sameDay = opened.map((o) => o.minutes % (24 * 60)).sort((a, b) => a - b);
  const pick = (o) => (o ? { day: o.day, clock: clock(o.minutes % (24 * 60)) } : null);
  const byClock = [...opened].sort((a, b) => (a.minutes % 1440) - (b.minutes % 1440));
  return {
    doors: written.length,
    words: written.reduce((n, d) => n + d.text.trim().split(/\s+/).filter(Boolean).length, 0),
    hearts: count(all, /[\u2764\u{1F49C}\u{1F495}\u{1F496}\u{1F497}\u{1F498}\u{1F499}\u{1F49A}\u{1F49B}\u{1F49E}]/gu),
    sorries: count(all, /\bsorry\b/gi),
    thanks: count(all, /\bthank/gi),
    promises: count(all, /\bpromise|\bI['’]ll\b/gi),
    coupons: written.filter((d) => d.coupon).map((d) => ({ day: d.day, coupon: d.coupon, redeemed: !!d.redeemedAt })),
    fastest: pick(byClock[0]),
    slowest: byClock.length > 1 ? pick(byClock[byClock.length - 1]) : null,
    usual: sameDay.length ? clock((sameDay[Math.floor((sameDay.length - 1) / 2)] + sameDay[Math.ceil((sameDay.length - 1) / 2)]) / 2) : null,
  };
}

/** The rewind, slide by slide. Slides with nothing to say are left out. */
export function rewindSlides({ doors, stats }) {
  const written = [...doors.values()].filter(hasContent).sort((a, b) => a.day - b.day);
  return [
    { kind: 'title' },
    { kind: 'numbers' },
    ...written.map((d) => ({ kind: 'door', day: d.day })),
    ...(stats.fastest ? [{ kind: 'clock' }] : []),
    { kind: 'words' },
    ...(stats.coupons.length ? [{ kind: 'coupons' }] : []),
    { kind: 'form' },
  ];
}

/** A door's note, flattened and cut to fit on its rewind slide. */
export function doorExcerpt(text, max = 170) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max + 1).replace(/\s+\S*$/, '')}…`;
}

// The review form at the end of the rewind.
export const AGAIN_OPTIONS = [
  { id: 'yes', label: 'Yes!!' },
  { id: 'coupons', label: 'Yes, with more coupons' },
  { id: 'swap', label: 'Only if I make yours' },
];
export const FEEDBACK_NOTE_MAX = 1000;

/** How cheesy it was, 0–100, in words. */
export function cheeseLabel(v) {
  if (v < 20) return 'Barely any. Tasteful.';
  if (v < 40) return 'A light sprinkle';
  if (v < 60) return 'Properly cheesy';
  if (v < 80) return 'Raclette levels';
  return 'Full fondue 🫕';
}

/** Whatever came out of the form, reduced to the fields a review has. */
export function cleanFeedback(input = {}) {
  const num = (v) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : NaN);
  const trees = Math.round(num(input.trees));
  const favourite = Math.round(num(input.favourite));
  const cheese = num(input.cheese);
  return {
    trees: trees >= 1 ? Math.min(5, trees) : 0,
    favourite: favourite >= 1 && favourite <= 24 ? favourite : null,
    cheese: Number.isNaN(cheese) ? 50 : Math.max(0, Math.min(100, Math.round(cheese))),
    again: AGAIN_OPTIONS.some((o) => o.id === input.again) ? input.again : '',
    note: typeof input.note === 'string' ? input.note.trim().slice(0, FEEDBACK_NOTE_MAX) : '',
  };
}

/** Scale (w, h) so the long edge is at most `max`. Never upscales. */
export function fitWithin(w, h, max) {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
