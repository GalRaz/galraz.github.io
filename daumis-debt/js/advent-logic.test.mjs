// Pure-logic tests for the advent calendar.
// Run with: node js/advent-logic.test.mjs
import {
  SLOTS, doorId, unlockDate, unlockedCount, doorState, cardCopy, fitWithin, escapeHtml,
  entryVisible, applyLocalStamps, needsReload, PATIENCE, nextPatience,
  PHOTO_ATTEMPTS, THUMB_EDGE, MAX_PHOTO_CHARS, FINALE_DAY, letterParagraphs,
  collageId, collageRows, wrapOffset, driftStep,
  spiralPath, LIFE_PROLOGUE, LIFE_WHEEL, LIFE_LAPS,
  toMillis, rewindVisible, rewindStats, rewindSlides, doorExcerpt, cleanFeedback, cheeseLabel, AGAIN_OPTIONS,
} from './advent-logic.js';
import assert from 'node:assert/strict';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok - ${name}`);
}

test('doorId pads the day', () => assert.equal(doorId(5), '2026-12-05'));

test('door 1 unlocks at Nov 30 15:00 UTC', () =>
  assert.equal(unlockDate(1).toISOString(), '2026-11-30T15:00:00.000Z'));

test('unlockedCount', () => {
  assert.equal(unlockedCount(new Date('2026-11-30T14:59:59Z')), 0);
  assert.equal(unlockedCount(new Date('2026-11-30T15:00:00Z')), 1);
  assert.equal(unlockedCount(new Date('2026-12-04T15:00:00Z')), 5);
  assert.equal(unlockedCount(new Date('2027-02-01T00:00:00Z')), 24);
});

const now = new Date('2026-12-05T03:00:00Z'); // Dec 5 in UTC+9
const st = (o) => doorState({ now, isAuthor: false, door: null, ...o });

test('recipient states', () => {
  assert.equal(st({ day: 6 }), 'locked');
  assert.equal(st({ day: 4 }), 'locked');
  assert.equal(st({ day: 5, door: { text: 'x' } }), 'ready');
  assert.equal(st({ day: 5, door: { text: 'x', openedAt: 1 } }), 'opened');
});

test('a denied read is shown as locked, even if the clock says unlocked', () =>
  assert.equal(st({ day: 5, denied: true }), 'locked'));

test('author states', () => {
  const a = (o) => doorState({ now, isAuthor: true, door: null, ...o });
  assert.equal(a({ day: 9 }), 'empty');
  assert.equal(a({ day: 6, door: { text: 'x' } }), 'set');
  assert.equal(a({ day: 5, door: { text: 'x' } }), 'live');
  assert.equal(a({ day: 2, door: { text: 'x', openedAt: 1 } }), 'seen');
  assert.equal(a({ day: 3, door: { text: 'x', openedAt: 1, redeemedAt: 1 } }), 'used');
});

test('SLOTS covers 1..24 once and fills a 4x8 grid', () => {
  assert.deepEqual(SLOTS.map((s) => s[0]).sort((a, b) => a - b), Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(SLOTS.reduce((n, s) => n + s[3] * s[4], 0), 32);
});

test('cardCopy hides for the recipient before Dec 1 and for everyone after January', () => {
  const doors = new Map();
  assert.equal(cardCopy({ now: new Date('2026-11-30T10:00:00Z'), doors, isAuthor: false, authorName: 'Gal' }), null);
  assert.notEqual(cardCopy({ now: new Date('2026-11-30T10:00:00Z'), doors, isAuthor: true, authorName: 'Gal' }), null);
  assert.equal(cardCopy({ now: new Date('2027-02-01T00:00:00Z'), doors, isAuthor: true, authorName: 'Gal' }), null);
});

test('cardCopy flags an unopened door for the recipient', () => {
  const c = cardCopy({ now, doors: new Map([[5, { text: 'x' }]]), isAuthor: false, authorName: 'Gal' });
  assert.equal(c.day, 5);
  assert.equal(c.ready, true);
  assert.equal(c.line, 'Door 5 is waiting for you');
});

test('cardCopy tells the author when today is still empty', () => {
  const c = cardCopy({ now, doors: new Map(), isAuthor: true, authorName: 'Gal' });
  assert.equal(c.line, 'Door 5 is empty');
  assert.equal(c.cta, 'Write');
});

test('fitWithin', () => {
  assert.deepEqual(fitWithin(4032, 3024, 1400), { w: 1400, h: 1050 });
  assert.deepEqual(fitWithin(3024, 4032, 1400), { w: 1050, h: 1400 });
  assert.deepEqual(fitWithin(800, 600, 1400), { w: 800, h: 600 });
});

test('escapeHtml', () => assert.equal(escapeHtml('<b> & "x"'), '&lt;b&gt; &amp; &quot;x&quot;'));

// --- The card is news, not a fixture: it only shows when there is something to do ---

test('cardCopy disappears once the recipient has opened everything available', () => {
  const doors = new Map([[5, { text: 'x', openedAt: 1 }]]);
  assert.equal(cardCopy({ now, doors, isAuthor: false, authorName: 'Gal' }), null);
});

test('cardCopy does not announce a door that is still being written', () => {
  assert.equal(cardCopy({ now, doors: new Map(), isAuthor: false, authorName: 'Gal' }), null);
});

test('cardCopy disappears for the author when today and tomorrow are written', () => {
  const doors = new Map([[5, { text: 'x' }], [6, { text: 'y' }]]);
  assert.equal(cardCopy({ now, doors, isAuthor: true, authorName: 'Gal' }), null);
});

test('cardCopy still nudges the author about an empty tomorrow', () => {
  const c = cardCopy({ now, doors: new Map([[5, { text: 'x' }]]), isAuthor: true, authorName: 'Gal' });
  assert.equal(c.day, 6);
  assert.equal(c.cta, 'Write');
});

test('cardCopy never announces a door the server refused (rules not deployed, clock ahead)', () => {
  const doors = new Map([[4, { text: 'x' }]]);
  // Day 5 was refused: fall back to the newest door we could actually read.
  const c = cardCopy({ now, doors, isAuthor: false, authorName: 'Gal', blocked: new Set([5]) });
  assert.equal(c.day, 4);
  // Everything refused: say nothing at all.
  assert.equal(cardCopy({ now, doors: new Map(), isAuthor: false, authorName: 'Gal', blocked: new Set([1, 2, 3, 4, 5]) }), null);
});

test('entryVisible: the header button shows Dec 1 – Jan 31 for the recipient, earlier for the author', () => {
  const before = new Date('2026-11-30T10:00:00Z');
  const after = new Date('2027-02-01T00:00:00Z');
  assert.equal(entryVisible({ now: before, isAuthor: false }), false);
  assert.equal(entryVisible({ now: before, isAuthor: true }), true);
  assert.equal(entryVisible({ now, isAuthor: false }), true);
  assert.equal(entryVisible({ now: after, isAuthor: false }), false);
  assert.equal(entryVisible({ now: after, isAuthor: true }), false);
});

// --- Review fixes ---

test('applyLocalStamps: a reload that has not caught up cannot un-open a door', () => {
  const doors = new Map([[5, { text: 'x', openedAt: null, redeemedAt: null }], [6, { text: 'y', openedAt: null }]]);
  const local = new Map([[5, { openedAt: 111, redeemedAt: 222 }]]);
  applyLocalStamps(doors, local);
  assert.equal(doors.get(5).openedAt, 111);
  assert.equal(doors.get(5).redeemedAt, 222);
  assert.equal(doors.get(6).openedAt, null);
});

test('applyLocalStamps: server values win once they exist, unknown days are ignored', () => {
  const doors = new Map([[5, { text: 'x', openedAt: 999 }]]);
  applyLocalStamps(doors, new Map([[5, { openedAt: 111 }], [9, { openedAt: 1 }]]));
  assert.equal(doors.get(5).openedAt, 999);
  assert.equal(doors.has(9), false);
});

test('needsReload: a door that unlocked after the last load must be fetched before judging it', () => {
  const justAfterMidnight = new Date(unlockDate(6).getTime() + 30000);
  assert.equal(needsReload({ day: 6, loadedCount: 5, now: justAfterMidnight }), true);
  assert.equal(needsReload({ day: 7, loadedCount: 5, now: justAfterMidnight }), false); // still locked
  assert.equal(needsReload({ day: 5, loadedCount: 5, now: justAfterMidnight }), false); // already loaded
});

// --- The recipient must not be able to tell which doors are written ---

test('an unlocked door with nothing behind it looks exactly like a future one', () => {
  assert.equal(st({ day: 5 }), st({ day: 20 }));
  assert.equal(st({ day: 5, door: { text: '' } }), 'locked');
});

test('there are several "be patient" lines and none is blank', () => {
  assert.ok(PATIENCE.length >= 6);
  assert.ok(PATIENCE.every((line) => typeof line === 'string' && line.trim().length > 0));
});

test('nextPatience never repeats the line she just saw and stays in range', () => {
  for (let prev = -1; prev < PATIENCE.length; prev++) {
    for (const r of [0, 0.2, 0.5, 0.77, 0.999999]) {
      const i = nextPatience(prev, r);
      assert.ok(Number.isInteger(i) && i >= 0 && i < PATIENCE.length, `in range for prev=${prev} r=${r}`);
      assert.notEqual(i, prev);
    }
  }
});

// --- Photo quality: the sharpest version that still fits one Firestore document ---

test('photos are tried at 2048px first, well above a phone screen', () => {
  assert.equal(PHOTO_ATTEMPTS[0][0], 2048);
  assert.ok(PHOTO_ATTEMPTS[0][1] >= 0.85);
  assert.ok(THUMB_EDGE >= 480);
});

test('photo attempts only ever step down, and end at the old safe floor', () => {
  for (let i = 1; i < PHOTO_ATTEMPTS.length; i++) {
    const [edge, q] = PHOTO_ATTEMPTS[i];
    const [prevEdge, prevQ] = PHOTO_ATTEMPTS[i - 1];
    assert.ok(edge <= prevEdge, `edge never grows at step ${i}`);
    if (edge === prevEdge) assert.ok(q < prevQ, `quality drops within an edge at step ${i}`);
  }
  assert.deepEqual(PHOTO_ATTEMPTS[PHOTO_ATTEMPTS.length - 1], [1400, 0.42]);
});

test('the size cap leaves headroom under Firestore\'s 1 MiB document limit', () => {
  assert.ok(MAX_PHOTO_CHARS <= 1000000);
});

// --- Door 24 opens as a letter ---

test('the finale is door 24, the big door in the middle', () => {
  assert.equal(FINALE_DAY, 24);
  const slot = SLOTS.find((s) => s[0] === FINALE_DAY);
  assert.equal(slot[3] * slot[4], 4);
});

test('letterParagraphs splits on blank lines and keeps single line breaks', () => {
  assert.deepEqual(
    letterParagraphs('Dear you,\n\nFirst line\nsecond line\n\n\n\nLast one.'),
    ['Dear you,', 'First line\nsecond line', 'Last one.'],
  );
});

test('letterParagraphs copes with Windows line endings, stray spaces and empty input', () => {
  assert.deepEqual(letterParagraphs('  One  \r\n \r\nTwo\r\n'), ['One', 'Two']);
  assert.deepEqual(letterParagraphs(''), []);
  assert.deepEqual(letterParagraphs('   \n\n  '), []);
  assert.deepEqual(letterParagraphs(null), []);
});

test('letterParagraphs leaves a short one-paragraph note as it is', () => {
  assert.deepEqual(letterParagraphs('Just this.'), ['Just this.']);
});

// --- The finale's collage: many photos, dealt into rows that drift past ---

test('collage photos have stable, sortable ids', () => {
  assert.equal(collageId(0), 'c01');
  assert.equal(collageId(9), 'c10');
  assert.equal(collageId(26), 'c27');
});

test('collageRows deals photos round-robin so every row gets early and late ones', () => {
  assert.deepEqual(collageRows(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 3), [['a', 'd', 'g'], ['b', 'e'], ['c', 'f']]);
});

test('collageRows never makes empty rows, and copes with nothing', () => {
  assert.deepEqual(collageRows(['a', 'b'], 3), [['a'], ['b']]);
  assert.deepEqual(collageRows([], 3), []);
  assert.deepEqual(collageRows(['a'], 1), [['a']]);
});

test('wrapOffset keeps a looping row within one span, whichever way it is pushed', () => {
  assert.equal(wrapOffset(-30, 100), -30);
  assert.equal(wrapOffset(-130, 100), -30);
  assert.equal(wrapOffset(30, 100), -70);
  assert.equal(wrapOffset(230, 100), -70);
  assert.equal(wrapOffset(-100, 100) + 0, 0);
  assert.equal(wrapOffset(50, 0), 0); // not measured yet
});

test('driftStep drifts at the row\'s own speed when left alone', () => {
  const next = driftStep({ x: -10, v: -24 }, { base: -24, span: 500, dt: 0.5 });
  assert.equal(next.v, -24);
  assert.equal(next.x, -22);
});

test('driftStep lets a flick coast and settle back into the drift', () => {
  let s = { x: 0, v: 900 };
  const first = driftStep(s, { base: -24, span: 500, dt: 0.016 });
  assert.ok(first.v < 900 && first.v > 800, 'still coasting the way it was flicked');
  for (let i = 0; i < 600; i++) s = driftStep(s, { base: -24, span: 500, dt: 0.016 });
  assert.ok(Math.abs(s.v - -24) < 0.01, 'back to drifting');
  assert.ok(s.x <= 0 && s.x > -500);
});

test('driftStep holds a row still under a resting finger', () => {
  assert.deepEqual(driftStep({ x: -40, v: -24 }, { base: -24, span: 500, dt: 0.016, held: true }), { x: -40, v: 0 });
});

test('spiralPath starts where the door is and ends in the centre, gone', () => {
  const path = spiralPath(150, -80, 24);
  assert.equal(path.length, 25);
  assert.ok(Math.abs(path[0].x - 150) < 1e-9 && Math.abs(path[0].y - -80) < 1e-9);
  assert.equal(path[0].scale, 1);
  assert.equal(path[0].opacity, 1);
  const end = path.at(-1);
  assert.ok(Math.abs(end.x) < 1e-9 && Math.abs(end.y) < 1e-9);
  assert.equal(end.opacity, 0);
  assert.ok(end.scale > 0 && end.scale < 0.2);
});

test('spiralPath swings a neighbouring door out before pulling it in', () => {
  const path = spiralPath(30, 0, 24);
  const far = Math.max(...path.map((p) => Math.hypot(p.x, p.y)));
  assert.ok(far > 90, `swings out to ${far}`);
  assert.ok(path.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.ok(spiralPath(0, 0, 8).every((p) => Number.isFinite(p.x)), 'a door already at the centre');
});

test('the wheel of life ends on rebirth and turns faster each lap', () => {
  assert.equal(LIFE_PROLOGUE[0], '🐸');
  assert.equal(LIFE_WHEEL[0], '👶');
  assert.equal(LIFE_WHEEL.at(-1), '🪷');
  assert.ok(LIFE_LAPS.every((ms, i) => i === 0 || ms < LIFE_LAPS[i - 1]));
});

// ---------- the rewind ----------

const at = (iso) => new Date(iso).getTime();
const rewindDoors = () => new Map([
  [1, { day: 1, text: 'Hello you. I am sorry ❤️', coupon: '', thumb: 't1', openedAt: at('2026-12-01T12:44:00Z') }],
  [2, { day: 2, text: 'Thank you for that walk.\n\nI promise I\'ll remember it. Sorry again! ❤️ 💜', coupon: 'Lamb chops', thumb: 't2', openedAt: { toMillis: () => at('2026-12-01T23:01:00Z') }, redeemedAt: 5 }],
  [3, { day: 3, text: 'Thanks. I’ll be better.', coupon: 'A hike', thumb: 't3', openedAt: { seconds: at('2026-12-03T01:30:00Z') / 1000 } }],
  [4, { day: 4, text: '', coupon: '', thumb: '' }],
]);

test('toMillis reads numbers, dates and both kinds of Firestore timestamp', () => {
  assert.equal(toMillis(1234), 1234);
  assert.equal(toMillis(new Date(99)), 99);
  assert.equal(toMillis({ toMillis: () => 7 }), 7);
  assert.equal(toMillis({ seconds: 2, nanoseconds: 5e8 }), 2500);
  assert.equal(toMillis(null), 0);
  assert.equal(toMillis(undefined), 0);
});

test('rewindVisible: from Christmas Day (UTC+9) until the entry goes away, and only with doors to show', () => {
  const doors = rewindDoors();
  assert.equal(rewindVisible({ now: new Date('2026-12-24T14:59:00Z'), doors }), false);
  assert.equal(rewindVisible({ now: new Date('2026-12-24T15:00:00Z'), doors }), true);
  assert.equal(rewindVisible({ now: new Date('2026-12-31T10:00:00Z'), doors }), true);
  assert.equal(rewindVisible({ now: new Date('2027-02-01T00:00:00Z'), doors }), false);
  assert.equal(rewindVisible({ now: new Date('2026-12-31T10:00:00Z'), doors: new Map() }), false);
});

test('rewindStats counts what was written', () => {
  const s = rewindStats(rewindDoors());
  assert.equal(s.doors, 3);
  assert.equal(s.words, 6 + 14 + 4);
  assert.equal(s.hearts, 3);
  assert.equal(s.sorries, 2);
  assert.equal(s.thanks, 2);
  assert.equal(s.promises, 3); // "I promise", "I'll", "I’ll"
});

test('rewindStats knows the coupons and which are still hers', () => {
  const s = rewindStats(rewindDoors());
  assert.deepEqual(s.coupons, [
    { day: 2, coupon: 'Lamb chops', redeemed: true },
    { day: 3, coupon: 'A hike', redeemed: false },
  ]);
});

test('rewindStats finds her quickest, slowest and usual opening time, on the calendar\'s clock', () => {
  const s = rewindStats(rewindDoors());
  assert.deepEqual(s.fastest, { day: 2, clock: '08:01' });
  assert.deepEqual(s.slowest, { day: 1, clock: '21:44' });
  assert.equal(s.usual, '10:30');
});

test('rewindStats copes with a calendar nobody opened', () => {
  const s = rewindStats(new Map([[1, { day: 1, text: 'x', coupon: '' }]]));
  assert.equal(s.fastest, null);
  assert.equal(s.slowest, null);
  assert.equal(s.usual, null);
  assert.deepEqual(s.coupons, []);
});

test('rewindSlides: title, numbers, every written door in order, then the stats and the form', () => {
  const doors = rewindDoors();
  const kinds = rewindSlides({ doors, stats: rewindStats(doors) }).map((sl) => (sl.kind === 'door' ? `door${sl.day}` : sl.kind));
  assert.deepEqual(kinds, ['title', 'numbers', 'door1', 'door2', 'door3', 'clock', 'words', 'coupons', 'form']);
});

test('rewindSlides leaves out slides it has nothing to say on', () => {
  const doors = new Map([[1, { day: 1, text: 'x', coupon: '' }]]);
  const kinds = rewindSlides({ doors, stats: rewindStats(doors) }).map((sl) => sl.kind);
  assert.deepEqual(kinds, ['title', 'numbers', 'door', 'words', 'form']);
});

test('doorExcerpt keeps short notes whole and cuts long ones at a word', () => {
  assert.equal(doorExcerpt('Short and sweet.'), 'Short and sweet.');
  assert.equal(doorExcerpt('One.\n\nTwo.'), 'One. Two.');
  const long = doorExcerpt('word '.repeat(80), 60);
  assert.ok(long.length <= 61 && long.endsWith('…') && !long.includes('  '));
  assert.equal(doorExcerpt(''), '');
});

test('cleanFeedback keeps only what the form can say', () => {
  assert.deepEqual(cleanFeedback({ trees: 4.6, favourite: '12', cheese: 130, again: 'coupons', note: '  hi  ', extra: 1 }),
    { trees: 5, favourite: 12, cheese: 100, again: 'coupons', note: 'hi' });
  assert.deepEqual(cleanFeedback({ trees: -2, favourite: 40, cheese: 'x', again: 'nope', note: 5 }),
    { trees: 0, favourite: null, cheese: 50, again: '', note: '' });
  assert.equal(cleanFeedback({ note: 'x'.repeat(3000) }).note.length, 1000);
  assert.ok(AGAIN_OPTIONS.some((o) => o.id === 'coupons'));
});

test('cheeseLabel has a name for every level', () => {
  const labels = [0, 25, 50, 75, 100].map(cheeseLabel);
  assert.equal(new Set(labels).size, 5);
  assert.ok(labels.every((l) => typeof l === 'string' && l.length > 2));
});

test('cardCopy announces the rewind to her, and the review to him, when nothing else is news', () => {
  const doors = new Map(Array.from({ length: 24 }, (_, i) => [i + 1, { text: 'x', openedAt: 1 }]));
  const late = new Date('2026-12-31T03:00:00Z');
  assert.equal(cardCopy({ now: late, doors, isAuthor: false, authorName: 'Gal' }), null);
  const hers = cardCopy({ now: late, doors, isAuthor: false, authorName: 'Gal', rewind: 'ready' });
  assert.equal(hers.rewind, true);
  assert.equal(hers.mini, '▶');
  assert.match(hers.line, /rewind/i);
  const his = cardCopy({ now: late, doors, isAuthor: true, authorName: 'Gal', recipientName: 'Daum', rewind: 'reviewed' });
  assert.equal(his.rewind, true);
  assert.match(his.line, /Daum/);
  // A door still waiting to be opened comes first.
  doors.get(24).openedAt = null;
  assert.equal(cardCopy({ now: late, doors, isAuthor: false, authorName: 'Gal', rewind: 'ready' }).day, 24);
});

console.log(`\n${passed} passed`);
