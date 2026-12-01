# Advent calendar for Daumi's Debt — design

Date: 2026-12-01 · Status: approved and built; revised the same day (see "Revisions")

## Intent

A gift from Gal to Daum inside the app they both already open: 24 doors,
Dec 1–24, each with a photo of the two of them and something Gal wrote that
day. It should feel like a present, not a feature.

## Goals

- 24 doors. Today's and past doors open; future doors stay shut.
- Gal authors in the app: pick a photo from the phone, write the text,
  optionally attach a coupon Daum can redeem. He can write day by day or ahead.
- Daum gets a festive entry card on the dashboard, a door-opening moment, and
  a full-screen reveal (photo + words + coupon).
- Gal sees which doors Daum has opened and which coupons she has redeemed.
- All UI copy in English.
- The calendar stays reachable after Dec 24 as a keepsake.

## Non-goals

- Push notification for a new door (later).
- Reuse for other years / other authors. Hardcode 2026 and the two accounts.

## Anti-goals

- No photo or message may ever land in this repository: it is public. Content
  lives only in Firestore behind the existing two-account login.
- Daum must not be able to peek ahead, even with dev tools.

## Constraints

- No build step: plain ES modules, Firebase compat SDK, GitHub Pages.
- Firestore documents cap at 1 MB, so photos are downscaled on the device.
- Service worker caches the app shell: new files must be added to `sw.js`
  and `CACHE_NAME` bumped.
- Deploying `firestore.rules` is a separate, explicit step (ask Gal first).

## Approaches

1. **Firestore-backed, authored in-app (picked).** Private, lockable by rule,
   and matches "I want to write something every day".
2. Static content committed to the repo. Rejected: repo is public, and every
   door would be readable in the source.
3. Firebase Storage for photos. Rejected: extra product to set up and secure
   for 24 small images that fit in Firestore.

## Design

**Data** — collection `advent`, one doc per day, id `2026-12-DD`:
`day`, `unlockAt` (timestamp), `text`, `thumb` (small JPEG), `coupon`
(`{ title }` or null), `openedAt`, `redeemedAt`, `updatedAt`. The full-size
photo sits in a sibling doc so the grid stays light and the big image loads
only when a door is opened.

**Unlock time** — midnight UTC+9 (Japan/Korea) on the door's day, as one
constant. Gal's call to change.

**Rules** — Gal (by email): read/write everything. Daum: `get` a door only
once its day has come, decided from the door id and the server clock alone
(never from the document), so a future door is refused whether or not it has
been written; may update only `openedAt` / `redeemedAt`. Daum's client reads
doors by id (no list query), so the rule is enforced per document.

**Daum's view** — 🎄 button in the header → calendar screen with 24 doors:
shut (dimmed) · ready (glowing) · opened (photo thumbnail). Tapping a ready
door swings it open, then shows photo, text and coupon full screen. Redeeming
stamps the coupon. Tapping a shut door answers with a rotating "be patient"
line.

**Gal's view** — same grid in author mode: empty · scheduled · live ·
seen ✓ · redeemed. Tapping opens the editor (photo, text, coupon toggle).

## Left to the builder

- Exact image sizes/quality, animation timing, module layout
  (suggest `js/advent.js` + a block in `style.css`).
- How the dashboard card behaves before Dec 1 and after Dec 24.

## Revisions (2026-12-01, from Gal's feedback while building)

- **No permanent banner.** The dashboard card appears only when there is news
  (a door waiting for Daum; a door Gal still has to write). The permanent way
  in is a 🎄 button in the header (Dec 1 – Jan 6), then a row in Settings.
- **Daum cannot tell which doors are written.** A door with nothing behind it
  looks and behaves exactly like a future door, in the UI and in the rules.
  There is no "coming soon" state.
- **Preview without the database:** `mockups/advent-live.html?from=<local url>`
  loads `door-NN.jpg` / `door-NN.txt` from a folder served on localhost.
