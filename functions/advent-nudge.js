/**
 * Advent calendar (Dec 2026) — when to tell the recipient that a door is
 * waiting, and what to say. Pure logic, no Firebase: see advent-nudge.test.js.
 *
 * Mirrors daumis-debt/js/advent-logic.js: doors are "2026-12-DD" and unlock at
 * midnight UTC+9 on their day.
 */

const ADVENT_YEAR = 2026;
const UNLOCK_OFFSET_HOURS = 9;
// No notifications between midnight and this hour (UTC+9): a door that
// unlocks at 00:00 is announced with the morning, not in the middle of the night.
const QUIET_UNTIL_HOUR = 8;
const AUTHOR_EMAIL = 'galraz@gmail.com';

const DAY_MS = 86400000;
const OFFSET_MS = UNLOCK_OFFSET_HOURS * 3600000;

function doorIdFor(day) {
  return `${ADVENT_YEAR}-12-${String(day).padStart(2, '0')}`;
}

/** 5 for "2026-12-05"; null for anything that is not door 1–24. */
function dayFromDoorId(id) {
  const m = /^2026-12-(\d{2})$/.exec(String(id || ''));
  if (!m) return null;
  const day = Number(m[1]);
  return day >= 1 && day <= 24 ? day : null;
}

/** How many doors have unlocked by `now`: 0 before Dec 1, capped at 24. */
function unlockedCount(now) {
  const first = Date.UTC(ADVENT_YEAR, 11, 1) - OFFSET_MS;
  const n = Math.floor((now.getTime() - first) / DAY_MS) + 1;
  return Math.max(0, Math.min(24, n));
}

/** Hour of the day (0–23) in UTC+9. */
function localHour(now) {
  return new Date(now.getTime() + OFFSET_MS).getUTCHours();
}

/** Today's door (1–24) in UTC+9, or null outside Dec 1–24, 2026. */
function todayDoor(now) {
  const local = new Date(now.getTime() + OFFSET_MS);
  if (local.getUTCFullYear() !== ADVENT_YEAR || local.getUTCMonth() !== 11) return null;
  const day = local.getUTCDate();
  return day <= 24 ? day : null;
}

/**
 * Nudge only for today's door, only once, only if there is something behind
 * it that she has not opened yet, and never during quiet hours.
 */
function shouldNudge({ door, day, now }) {
  if (!door || !door.text) return false;
  if (door.openedAt || door.notifiedAt) return false;
  if (day !== todayDoor(now)) return false;
  return localHour(now) >= QUIET_UNTIL_HOUR;
}

/** FCM data payload (all values must be strings). */
function nudgePayload(day) {
  return {
    title: '🎄 A surprise is waiting for you',
    body: day === 1 ? 'Open Daumi\'s Debt to find it.' : `Door ${day} is ready to open.`,
    type: 'advent',
    day: String(day),
  };
}

module.exports = {
  AUTHOR_EMAIL, QUIET_UNTIL_HOUR,
  doorIdFor, dayFromDoorId, unlockedCount, localHour, todayDoor, shouldNudge, nudgePayload,
};
