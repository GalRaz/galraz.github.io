// Advent calendar — data access.
//
// Two implementations of one interface, so the UI can run against Firestore in
// the app and against memory in the local harness (mockups/advent-live.html):
//
//   loadDoors(now)  -> { doors: Map<day, door>, denied: Set<day>, failed: Set<day> }
//   loadPhoto(day)  -> full-size photo data URL, or null
//   saveDoor(day, { text, caption, coupon, thumb?, photo? })
//   markOpened(day) / markRedeemed(day)
//   saveCollage(day, photos) / loadCollage(day, count)   (the finale's photo wall)
//   saveFeedback(fields) / loadFeedback()                (her review, after the rewind)
//
// door = { day, text, caption, coupon, thumb, openedAt, redeemedAt, collage }
// `collage` is how many collage photos the door has (0 for nearly all doors).
//
// Firestore layout: advent/{2026-12-DD} holds the door; the full photo sits in
// advent/{id}/photo/full so the grid only downloads small thumbnails. Collage
// photos sit beside it as advent/{id}/photo/c01, c02, … — the recipient can
// only fetch documents by id, which is why the door carries the count.
// Her review of the whole thing is one document, adventFeedback/{year}: she
// writes it, both can read it.

import {
  doorId, unlockDate, unlockedCount, collageId, cleanFeedback, toMillis, ADVENT_YEAR,
} from './advent-logic.js';

function toDoor(day, data) {
  return {
    day,
    text: data.text || '',
    caption: data.caption || '',
    coupon: data.coupon || '',
    thumb: data.thumb || '',
    openedAt: data.openedAt || null,
    redeemedAt: data.redeemedAt || null,
    collage: Number(data.collage) || 0,
  };
}

export function firestoreStore(db, { isAuthor }) {
  // Looked up lazily: the compat SDK is a browser global, absent under node.
  const fs = () => globalThis.firebase.firestore;
  const doorRef = (day) => db.collection('advent').doc(doorId(day));
  const photoRef = (day) => doorRef(day).collection('photo').doc('full');
  const feedbackRef = () => db.collection('adventFeedback').doc(String(ADVENT_YEAR));

  return {
    async loadDoors(now) {
      const doors = new Map();
      const denied = new Set();
      const failed = new Set();
      if (isAuthor) {
        const snap = await db.collection('advent').get();
        snap.forEach((doc) => {
          const data = doc.data();
          if (data.day >= 1 && data.day <= 24) doors.set(data.day, toDoor(data.day, data));
        });
        return { doors, denied, failed };
      }
      // The recipient may only read unlocked doors, one document at a time —
      // the security rule is checked per document, so there is no list query.
      const days = Array.from({ length: unlockedCount(now) }, (_, i) => i + 1);
      await Promise.all(days.map(async (day) => {
        try {
          const doc = await doorRef(day).get();
          if (doc.exists) doors.set(day, toDoor(day, doc.data()));
        } catch (err) {
          if (err && err.code === 'permission-denied') denied.add(day);
          else failed.add(day);
        }
      }));
      return { doors, denied, failed };
    },

    async loadPhoto(day) {
      const doc = await photoRef(day).get();
      return doc.exists ? (doc.data().data || null) : null;
    },

    async saveDoor(day, { text, caption, coupon, thumb, photo }) {
      const unlockAt = fs().Timestamp.fromDate(unlockDate(day));
      const data = {
        day, unlockAt, text, caption: caption || '', coupon: coupon || '',
        updatedAt: fs().FieldValue.serverTimestamp(),
      };
      if (thumb) data.thumb = thumb;
      const batch = db.batch();
      if (photo) batch.set(photoRef(day), { data: photo, unlockAt });
      // merge: never touch openedAt / redeemedAt that the recipient wrote.
      batch.set(doorRef(day), data, { merge: true });
      await batch.commit();
    },

    markOpened(day) {
      return doorRef(day).update({ openedAt: fs().FieldValue.serverTimestamp() });
    },

    markRedeemed(day) {
      return doorRef(day).update({ redeemedAt: fs().FieldValue.serverTimestamp() });
    },

    /** Replace the door's collage. `photos` are data URLs, in display order. */
    async saveCollage(day, photos) {
      const unlockAt = fs().Timestamp.fromDate(unlockDate(day));
      const col = doorRef(day).collection('photo');
      // A few per batch: each photo is a few hundred KB and a batch tops out near 10 MB.
      for (let i = 0; i < photos.length; i += 4) {
        const batch = db.batch();
        photos.slice(i, i + 4).forEach((data, j) => batch.set(col.doc(collageId(i + j)), { data, unlockAt }));
        await batch.commit();
      }
      // merge: the letter and the stamps on the door stay as they are.
      await doorRef(day).set({
        day, unlockAt, collage: photos.length, updatedAt: fs().FieldValue.serverTimestamp(),
      }, { merge: true });
    },

    async loadCollage(day, count) {
      const col = doorRef(day).collection('photo');
      const docs = await Promise.all(Array.from({ length: count }, (_, i) => (
        col.doc(collageId(i)).get().catch(() => null)
      )));
      return docs.filter((d) => d && d.exists && d.data().data).map((d) => d.data().data);
    },

    saveFeedback(fields) {
      return feedbackRef().set({ ...cleanFeedback(fields), at: fs().FieldValue.serverTimestamp() });
    },

    /** Her review, or null if she hasn't written one. `at` is in milliseconds. */
    async loadFeedback() {
      const doc = await feedbackRef().get();
      if (!doc.exists) return null;
      const data = doc.data();
      // A just-written server timestamp reads back as null until it lands.
      return { ...cleanFeedback(data), at: toMillis(data.at) || Date.now() };
    },
  };
}

/** In-memory store for the harness and the node tests. `seed`: { [day]: door fields + optional photo }. */
export function memoryStore({ seed = {} } = {}) {
  const doors = new Map();
  const photos = new Map();
  const collages = new Map();
  let feedback = null;
  for (const [key, value] of Object.entries(seed)) {
    const day = Number(key);
    const { photo, collagePhotos, ...rest } = value;
    doors.set(day, { ...rest });
    if (photo) photos.set(day, photo);
    if (collagePhotos) {
      collages.set(day, collagePhotos);
      doors.get(day).collage = collagePhotos.length;
    }
  }

  return {
    async loadDoors() {
      const out = new Map();
      for (const [day, data] of doors) out.set(day, toDoor(day, data));
      return { doors: out, denied: new Set(), failed: new Set() };
    },

    async loadPhoto(day) {
      return photos.get(day) || null;
    },

    async saveDoor(day, { text, caption, coupon, thumb, photo }) {
      const next = { ...(doors.get(day) || {}), text, caption: caption || '', coupon: coupon || '' };
      if (thumb) next.thumb = thumb;
      doors.set(day, next);
      if (photo) photos.set(day, photo);
    },

    async markOpened(day) {
      doors.set(day, { ...(doors.get(day) || {}), openedAt: Date.now() });
    },

    async markRedeemed(day) {
      doors.set(day, { ...(doors.get(day) || {}), redeemedAt: Date.now() });
    },

    async saveCollage(day, list) {
      collages.set(day, [...list]);
      doors.set(day, { ...(doors.get(day) || {}), collage: list.length });
    },

    async loadCollage(day, count) {
      return (collages.get(day) || []).slice(0, count);
    },

    async saveFeedback(fields) {
      feedback = { ...cleanFeedback(fields), at: Date.now() };
    },

    async loadFeedback() {
      return feedback ? { ...feedback } : null;
    },
  };
}
