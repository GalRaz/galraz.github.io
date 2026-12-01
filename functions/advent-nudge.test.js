// Pure-logic tests for the advent calendar push nudge.
// Run with: node functions/advent-nudge.test.js
const assert = require('node:assert/strict');
const {
  doorIdFor, dayFromDoorId, unlockedCount, localHour, shouldNudge, nudgePayload,
} = require('./advent-nudge');

let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`  ok - ${name}`); }

const at = (iso) => new Date(iso);
// 2026-12-05 12:00 in UTC+9
const NOON_DEC5 = at('2026-12-05T03:00:00Z');
const written = { text: 'hello' };

test('door ids round-trip, junk ids are rejected', () => {
  assert.equal(doorIdFor(5), '2026-12-05');
  assert.equal(dayFromDoorId('2026-12-05'), 5);
  assert.equal(dayFromDoorId('2026-12-24'), 24);
  assert.equal(dayFromDoorId('2026-12-25'), null);
  assert.equal(dayFromDoorId('2026-11-05'), null);
  assert.equal(dayFromDoorId('foo'), null);
});

test('unlockedCount follows midnight UTC+9', () => {
  assert.equal(unlockedCount(at('2026-11-30T14:59:59Z')), 0);
  assert.equal(unlockedCount(at('2026-11-30T15:00:00Z')), 1);
  assert.equal(unlockedCount(NOON_DEC5), 5);
  assert.equal(unlockedCount(at('2027-01-10T00:00:00Z')), 24);
});

test('localHour is the hour in UTC+9', () => {
  assert.equal(localHour(at('2026-12-04T23:00:00Z')), 8);
  assert.equal(localHour(NOON_DEC5), 12);
  assert.equal(localHour(at('2026-12-04T15:30:00Z')), 0);
});

test('a written, unopened, unlocked door gets a nudge', () => {
  assert.equal(shouldNudge({ door: written, day: 5, now: NOON_DEC5 }), true);
});

test('never for a door that is still locked', () => {
  assert.equal(shouldNudge({ door: written, day: 6, now: NOON_DEC5 }), false);
});

test('never for an empty door, an opened door, or one already announced', () => {
  assert.equal(shouldNudge({ door: { text: '' }, day: 5, now: NOON_DEC5 }), false);
  assert.equal(shouldNudge({ door: null, day: 5, now: NOON_DEC5 }), false);
  assert.equal(shouldNudge({ door: { text: 'x', openedAt: 1 }, day: 5, now: NOON_DEC5 }), false);
  assert.equal(shouldNudge({ door: { text: 'x', notifiedAt: 1 }, day: 5, now: NOON_DEC5 }), false);
});

test('quiet hours: nothing between midnight and 8am UTC+9', () => {
  assert.equal(shouldNudge({ door: written, day: 5, now: at('2026-12-04T15:00:01Z') }), false); // 00:00
  assert.equal(shouldNudge({ door: written, day: 5, now: at('2026-12-04T22:59:59Z') }), false); // 07:59
  assert.equal(shouldNudge({ door: written, day: 5, now: at('2026-12-04T23:00:00Z') }), true);  // 08:00
});

test('only the newest door is worth a nudge, not a backlog', () => {
  assert.equal(shouldNudge({ door: written, day: 3, now: NOON_DEC5 }), false);
});

test('nothing once the calendar is over', () => {
  assert.equal(shouldNudge({ door: written, day: 24, now: at('2026-12-25T03:00:00Z') }), false);
});

test('the message is a christmas tree and a surprise, strings only', () => {
  const first = nudgePayload(1);
  assert.equal(first.title, '🎄 A surprise is waiting for you');
  assert.equal(first.type, 'advent');
  assert.equal(first.day, '1');
  assert.ok(first.body.length > 0);
  const later = nudgePayload(7);
  assert.equal(later.title, '🎄 A surprise is waiting for you');
  assert.ok(later.body.includes('7'));
  for (const v of Object.values(later)) assert.equal(typeof v, 'string');
});

console.log(`\n${passed} passed`);
