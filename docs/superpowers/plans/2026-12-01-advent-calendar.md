# Advent Calendar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 24-door advent calendar inside Daumi's Debt that Gal writes day by day (photo, words, optional coupon) and Daum opens one door a day.

**Architecture:** Pure date/state logic in one module with node tests. Data access behind a small store interface with two implementations (Firestore for the app, in-memory for a local harness), so the whole UI can be exercised without signing in. One UI module renders the dashboard card, the calendar screen, the reveal and the editor. Firestore rules enforce the date lock server-side.

**Tech Stack:** Plain ES modules (no build), Firebase compat SDK 10.12 (Firestore), CSS in `css/style.css`, node's built-in `assert` for tests.

**Spec:** `docs/superpowers/specs/2026-12-01-advent-calendar-design.md`
**Look:** `daumis-debt/mockups/advent.html` is the approved visual reference: copy its layout (`SLOTS`), shapes, colours, copy and animations.

## Global Constraints

- All UI copy in English.
- No photo, message or draft text is ever written to a file in this repo (it is public). Sample content in the harness stays generic placeholder text.
- No build step, no new dependencies.
- Year is fixed: 2026. Doors are days 1–24 of December.
- A door unlocks at 00:00 UTC+9 on its day (`UNLOCK_OFFSET_HOURS = 9`).
- Author is the account with email `galraz@gmail.com`; everyone else allowed by the rules is the recipient.
- Firestore documents must stay under 1 MiB: full photo data URL ≤ 900,000 characters.
- Never overwrite `openedAt` / `redeemedAt` when the author saves.
- New JS/CSS files must be listed in `sw.js` `ASSETS`, and `CACHE_NAME` bumped to `daumis-debt-v55`.
- Do not commit, push, or deploy rules without Gal's explicit OK.

## Review Focus

1. **Device clock ahead of the server / other timezone** — the client thinks a door is unlocked, the rule denies the read. Expected: the door shows as locked, no error screen.
2. **Large or HEIC phone photo, portrait orientation** — expected: saved upright, under the size cap; if it cannot be made small enough, a toast says so and nothing is saved.
3. **Offline or failed save** — expected: the editor stays open with the text intact and a toast explains; Daum still sees doors already cached.
4. **Author edits a door Daum already opened/redeemed** — expected: `openedAt` and `redeemedAt` survive the edit.
5. **Text with `<`, `&`, emoji, blank lines, or 1,000+ characters** — expected: shown literally, line breaks kept, layout scrolls instead of breaking.

---

### Task 1: Pure logic (`advent-logic.js`)

**Files:**
- Create: `daumis-debt/js/advent-logic.js`
- Test: `daumis-debt/js/advent-logic.test.mjs` (same style as `js/duel-logic.test.mjs`)

**Interfaces — Produces:**
- `ADVENT_YEAR = 2026`, `UNLOCK_OFFSET_HOURS = 9`, `AUTHOR_EMAIL = 'galraz@gmail.com'`, `MAX_PHOTO_CHARS = 900000`
- `SLOTS`: array of `[day, col, row, w, h, shape]`, copied verbatim from the mockup
- `doorId(day: number): string` → `'2026-12-05'`
- `unlockDate(day: number): Date`
- `unlockedCount(now: Date): number` → 0 before Dec 1 00:00 UTC+9, then 1…24, capped at 24
- `doorState({ day, now, door, isAuthor, denied }): string` where `door` is the stored object or `null`.
  Recipient: `'locked' | 'soon' | 'ready' | 'opened'`. Author: `'empty' | 'set' | 'live' | 'seen' | 'used'`.
- `cardCopy({ now, doors, isAuthor, authorName }): { day, line, sub, cta, ready } | null` — `doors` is a `Map<day, door>`. `null` means hide the card (recipient before Dec 1; anyone after 2027-01-06).
- `fitWithin(w, h, max): { w, h }` — scale so the long edge ≤ `max`, never upscale, integers.
- `escapeHtml(s: string): string`

- [ ] **Step 1: Write the failing tests**

```js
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
  assert.equal(st({ day: 4 }), 'soon');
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
test('cardCopy hides for the recipient before Dec 1 and for everyone after Jan 6', () => {
  const doors = new Map();
  assert.equal(cardCopy({ now: new Date('2026-11-30T10:00:00Z'), doors, isAuthor: false, authorName: 'Gal' }), null);
  assert.notEqual(cardCopy({ now: new Date('2026-11-30T10:00:00Z'), doors, isAuthor: true, authorName: 'Gal' }), null);
  assert.equal(cardCopy({ now: new Date('2027-01-07T00:00:00Z'), doors, isAuthor: true, authorName: 'Gal' }), null);
});
test('cardCopy flags an unopened door for the recipient', () => {
  const c = cardCopy({ now, doors: new Map([[5, { text: 'x' }]]), isAuthor: false, authorName: 'Gal' });
  assert.equal(c.day, 5); assert.equal(c.ready, true); assert.equal(c.line, 'Door 5 is waiting for you');
});
test('fitWithin', () => {
  assert.deepEqual(fitWithin(4032, 3024, 1400), { w: 1400, h: 1050 });
  assert.deepEqual(fitWithin(3024, 4032, 1400), { w: 1050, h: 1400 });
  assert.deepEqual(fitWithin(800, 600, 1400), { w: 800, h: 600 });
});
test('escapeHtml', () => assert.equal(escapeHtml('<b> & "x"'), '&lt;b&gt; &amp; &quot;x&quot;'));
```

- [ ] **Step 2: Run** `node daumis-debt/js/advent-logic.test.mjs` — expected: fails on import.
- [ ] **Step 3: Implement the module.** Card copy strings are the ones in the mockup's `renderHome()`.
- [ ] **Step 4: Run** `node daumis-debt/js/advent-logic.test.mjs` — expected: every line `ok`.

### Task 2: Stores (`advent-store.js`)

**Files:**
- Create: `daumis-debt/js/advent-store.js`
- Test: `daumis-debt/js/advent-store.test.mjs`

**Interfaces — Consumes:** `doorId`, `unlockDate`, `unlockedCount` from Task 1.

**Interfaces — Produces:** both factories return the same shape.
- `memoryStore({ seed?: Record<day, door> })` and `firestoreStore(db, { isAuthor })`
- `loadDoors(now): Promise<{ doors: Map<number, door>, denied: Set<number> }>` — author: one collection read; recipient: one `get()` per day `1…unlockedCount(now)`, a `permission-denied` error puts the day in `denied`.
- `loadPhoto(day): Promise<string | null>` — full-size data URL.
- `saveDoor(day, { text, caption, coupon, thumb?, photo? }): Promise<void>` — writes `day`, `unlockAt`, `updatedAt` plus the given fields with merge semantics; writes the photo doc only when `photo` is given.
- `markOpened(day)`, `markRedeemed(day)`: `Promise<void>` — update only that one field.
- Door shape: `{ day, text, caption, coupon, thumb, openedAt, redeemedAt }`.

Firestore layout: `advent/{doorId}` for the door, `advent/{doorId}/photo/full` holding `{ data, unlockAt }`.

- [ ] **Step 1: Write the failing test** (memory store, which is the contract the UI relies on)

```js
test('saving again keeps openedAt and redeemedAt', async () => {
  const s = memoryStore();
  await s.saveDoor(3, { text: 'a', caption: '', coupon: 'c', thumb: 't', photo: 'p' });
  await s.markOpened(3); await s.markRedeemed(3);
  await s.saveDoor(3, { text: 'b', caption: '', coupon: 'c' });
  const { doors } = await s.loadDoors(new Date('2026-12-05T03:00:00Z'));
  assert.equal(doors.get(3).text, 'b');
  assert.ok(doors.get(3).openedAt); assert.ok(doors.get(3).redeemedAt);
  assert.equal(await s.loadPhoto(3), 'p');
});
test('loadDoors returns only written doors', async () => {
  const { doors } = await memoryStore({ seed: { 2: { text: 'x' } } }).loadDoors(new Date('2026-12-05T03:00:00Z'));
  assert.deepEqual([...doors.keys()], [2]);
});
```

- [ ] **Step 2: Run** `node daumis-debt/js/advent-store.test.mjs` — expected: fails on import.
- [ ] **Step 3: Implement both stores.** The Firestore store uses `set(data, { merge: true })` for saves and `update({ openedAt })` / `update({ redeemedAt })` with `firebase.firestore.FieldValue.serverTimestamp()`; it must not reference `firebase` at module top level so node can import the file.
- [ ] **Step 4: Run** the test — expected: every line `ok`.

### Task 3: Firestore rules

**Files:**
- Modify: `firestore.rules` (add inside the existing `match /databases/{database}/documents` block)

- [ ] **Step 1: Add the rules**

```
function isAdventAuthor() {
  return request.auth != null && request.auth.token.email == 'galraz@gmail.com';
}
function adventUnlocked() {
  return resource == null || request.time >= resource.data.unlockAt;
}
match /advent/{doorId} {
  allow read, write: if isAdventAuthor();
  allow get: if isAllowedUser() && adventUnlocked();
  allow update: if isAllowedUser() && request.time >= resource.data.unlockAt
    && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['openedAt', 'redeemedAt']);
  match /photo/{photoId} {
    allow read, write: if isAdventAuthor();
    allow get: if isAllowedUser() && adventUnlocked();
  }
}
```

- [ ] **Step 2: Validate syntax** with the Firebase MCP tool `firebase_validate_security_rules` (no Java here, so no emulator). Expected: no errors.
- [ ] **Step 3: Stop. Deploying (`firebase deploy --only firestore:rules`) needs Gal's OK** and happens in Task 6.

### Task 4: UI (`advent.js`, markup, styles, harness)

**Files:**
- Create: `daumis-debt/js/advent.js`
- Create: `daumis-debt/mockups/advent-live.html` (harness: real CSS + real `advent.js` on `memoryStore`, with the mockup's "view as" and "today is" controls)
- Modify: `daumis-debt/index.html` — `<div id="advent-card" class="hidden"></div>` directly after `#balance-display`; a `#screen-advent` screen (back button `#btn-back-advent`, title, subline, lights, `#advent-grid`, footer); an `#advent-overlay` and `#advent-file` (`<input type="file" accept="image/*" hidden>`) inside that screen
- Modify: `daumis-debt/css/style.css` — append one "ADVENT" block ported from the mockup, every class prefixed `adv-`

**Interfaces — Consumes:** everything from Tasks 1 and 2.

**Interfaces — Produces:**
- `createAdvent({ store, isAuthor, authorName, now = () => new Date(), onOpen, toast }): { refresh(): Promise<void>, open(): Promise<void> }`
  - `refresh()` loads doors and renders `#advent-card` (hidden when `cardCopy` returns `null`).
  - `open()` calls `onOpen()` (the app shows the screen), then renders the grid.
- `shrinkPhoto(file: File): Promise<{ photo: string, thumb: string }>` — JPEG data URLs. Full: long edge 1400, quality from 0.82 down in steps of 0.08 until ≤ `MAX_PHOTO_CHARS`, rejects below 0.42. Thumb: long edge 320, quality 0.7. Decode with `createImageBitmap(file, { imageOrientation: 'from-image' })`, falling back to an `<img>`.

Behaviour (all from the mockup unless noted):
- Recipient: tapping a `ready` door plays the flap animation, calls `markOpened`, then shows the reveal; `opened` shows the reveal; `locked` nudges and toasts `Opens Dec N` (`Tomorrow. Patience 😌` for the next day); `soon` toasts `<authorName> is still writing this one 💌`.
- Reveal: thumb first, swapped for `loadPhoto(day)` when it arrives; text via `escapeHtml` with `white-space: pre-line`; coupon ticket with `Redeem` → `markRedeemed` → stamp.
- Author: every door opens the editor (photo, caption, words, coupon toggle, status line, `Save door N`, plus a `Preview` button showing the reveal without marking anything). Save needs a photo (new or already stored) and non-empty text.
- A failed save or failed `shrinkPhoto` toasts the reason and leaves the editor open and filled.
- Respect `prefers-reduced-motion`.

- [ ] **Step 1: Build the harness page and the module together**, seeded like the mockup (doors 1–3 opened, 4 missing, 5 ready with coupon, 6–7 written ahead).
- [ ] **Step 2: Verify in the browser** via `daumis-debt/.claude/launch.json` (`daumis-debt-static`, port 8765) at `/mockups/advent-live.html`, at 390 px width. Check each item and the console for errors:
  - recipient: open door 5 → reveal → redeem → close → door shows as opened; tap a locked door; tap the "coming soon" door
  - author: write an empty door with a real image file → appears as `set`; edit door 3 (already redeemed) → still `used` afterwards
  - text containing `<b>` and blank lines shows literally with line breaks
  - save with no photo → toast, editor stays open
- [ ] **Step 3: Run** both node test files again — expected: all `ok`.

### Task 5: Wire into the app

**Files:**
- Modify: `daumis-debt/js/app.js` — in `showApp()`, after the first `loadDashboard`, lazily `import('./advent.js')` and `./advent-store.js`, create the instance with `firestoreStore(db, { isAuthor })`, `isAuthor = currentUser.email === AUTHOR_EMAIL`, `authorName = isAuthor ? getUserName(currentUser.uid) : getUserName(getPartnerUid())`, `onOpen: () => showScreen('advent', 'slide-forward')`, `toast: showDashboardToast`-style helper; call `refresh()`. `#btn-back-advent` → `goBack()` then `refresh()`. Failures are caught and logged; they must never block the dashboard.
- Modify: `daumis-debt/index.html` — a Settings group "Advent calendar" with an `Open` button (`#btn-open-advent`), so the calendar stays reachable after the card disappears.
- Modify: `daumis-debt/sw.js` — add `js/advent.js`, `js/advent-logic.js`, `js/advent-store.js` to `ASSETS`; `CACHE_NAME = 'daumis-debt-v55'`.

- [ ] **Step 1: Make the changes.**
- [ ] **Step 2: Verify** the app at `http://localhost:8765/` loads with no console errors on the sign-in screen and (if the pane is already signed in) on the dashboard. Without deployed rules the card must stay hidden rather than show an error.
- [ ] **Step 3: Run** both node test files — expected: all `ok`.

### Task 6: Ship (each step needs Gal's OK)

- [ ] **Step 1:** Commit on `feature/advent-calendar`.
- [ ] **Step 2:** Deploy rules: `firebase deploy --only firestore:rules`.
- [ ] **Step 3:** Merge to `master` and push (GitHub Pages deploys from `master`).
- [ ] **Step 4:** Gal writes door 1 on his phone; confirm on Daum's account that door 1 opens and door 2 does not.
