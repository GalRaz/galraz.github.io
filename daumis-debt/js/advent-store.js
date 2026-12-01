// Advent calendar — data access.
//
// Two implementations of one interface, so the UI can run against Firestore in
// the app and against memory in the local harness (mockups/advent-live.html):
//
//   loadDoors(now)  -> { doors: Map<day, door>, denied: Set<day>, failed: Set<day> }
//   loadPhoto(day)  -> full-size photo data URL, or null
//   saveDoor(day, { text, caption, coupon, thumb?, photo? })
//   markOpened(day) / markRedeemed(day)
//
// door = { day, text, caption, coupon, thumb, openedAt, redeemedAt }
//
// Firestore layout: advent/{2026-12-DD} holds the door; the full photo sits in
// advent/{id}/photo/full so the grid only downloads small thumbnails.

import { doorId, unlockDate, unlockedCount } from './advent-logic.js';

function toDoor(day, data) {
  return {
    day,
    text: data.text || '',
    caption: data.caption || '',
    coupon: data.coupon || '',
    thumb: data.thumb || '',
    openedAt: data.openedAt || null,
    redeemedAt: data.redeemedAt || null,
  };
}

export function firestoreStore(db, { isAuthor }) {
  // Looked up lazily: the compat SDK is a browser global, absent under node.
  const fs = () => globalThis.firebase.firestore;
  const doorRef = (day) => db.collection('advent').doc(doorId(day));
  const photoRef = (day) => doorRef(day).collection('photo').doc('full');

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
  };
}

/** In-memory store for the harness and the node tests. `seed`: { [day]: door fields + optional photo }. */
export function memoryStore({ seed = {} } = {}) {
  const doors = new Map();
  const photos = new Map();
  for (const [key, value] of Object.entries(seed)) {
    const day = Number(key);
    const { photo, ...rest } = value;
    doors.set(day, { ...rest });
    if (photo) photos.set(day, photo);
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
  };
}
