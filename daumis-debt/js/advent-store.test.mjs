// Contract tests for the advent store, run against the in-memory implementation
// (the Firestore one has the same shape and needs a signed-in browser).
// Run with: node js/advent-store.test.mjs
import { memoryStore } from './advent-store.js';
import assert from 'node:assert/strict';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ok - ${name}`);
}

const NOW = new Date('2026-12-05T03:00:00Z'); // Dec 5 in UTC+9

await test('saving again keeps openedAt and redeemedAt', async () => {
  const s = memoryStore();
  await s.saveDoor(3, { text: 'a', caption: '', coupon: 'c', thumb: 't', photo: 'p' });
  await s.markOpened(3);
  await s.markRedeemed(3);
  await s.saveDoor(3, { text: 'b', caption: '', coupon: 'c' });
  const { doors } = await s.loadDoors(NOW);
  assert.equal(doors.get(3).text, 'b');
  assert.ok(doors.get(3).openedAt);
  assert.ok(doors.get(3).redeemedAt);
  assert.equal(await s.loadPhoto(3), 'p');
});

await test('saving without a new photo keeps the stored photo and thumb', async () => {
  const s = memoryStore();
  await s.saveDoor(2, { text: 'a', caption: '', coupon: '', thumb: 't', photo: 'p' });
  await s.saveDoor(2, { text: 'b', caption: 'cap', coupon: '' });
  const { doors } = await s.loadDoors(NOW);
  assert.equal(doors.get(2).thumb, 't');
  assert.equal(doors.get(2).caption, 'cap');
  assert.equal(await s.loadPhoto(2), 'p');
});

await test('loadDoors returns only written doors', async () => {
  const { doors, denied } = await memoryStore({ seed: { 2: { text: 'x' } } }).loadDoors(NOW);
  assert.deepEqual([...doors.keys()], [2]);
  assert.equal(denied.size, 0);
});

await test('loadPhoto of an unwritten door is null', async () => {
  assert.equal(await memoryStore().loadPhoto(9), null);
});

await test('doors carry their day number', async () => {
  const s = memoryStore();
  await s.saveDoor(7, { text: 'x', caption: '', coupon: '' });
  const { doors } = await s.loadDoors(NOW);
  assert.equal(doors.get(7).day, 7);
});

await test('a collage is stored in order and counted on the door', async () => {
  const s = memoryStore();
  await s.saveCollage(24, ['p1', 'p2', 'p3']);
  const { doors } = await s.loadDoors(NOW);
  assert.equal(doors.get(24).collage, 3);
  assert.deepEqual(await s.loadCollage(24, 3), ['p1', 'p2', 'p3']);
});

await test('writing the letter afterwards keeps the collage, and the other way round', async () => {
  const s = memoryStore();
  await s.saveCollage(24, ['p1', 'p2']);
  await s.saveDoor(24, { text: 'Dear you', caption: '', coupon: '', thumb: 't', photo: 'p' });
  let { doors } = await s.loadDoors(NOW);
  assert.equal(doors.get(24).collage, 2);
  assert.equal(doors.get(24).text, 'Dear you');
  await s.saveCollage(24, ['q1', 'q2', 'q3']);
  ({ doors } = await s.loadDoors(NOW));
  assert.equal(doors.get(24).text, 'Dear you');
  assert.equal(await s.loadPhoto(24), 'p');
  assert.deepEqual(await s.loadCollage(24, 3), ['q1', 'q2', 'q3']);
});

await test('a door without a collage has none, and missing photos are skipped', async () => {
  const s = memoryStore({ seed: { 2: { text: 'x' } } });
  const { doors } = await s.loadDoors(NOW);
  assert.equal(doors.get(2).collage, 0);
  assert.deepEqual(await s.loadCollage(2, 0), []);
  await s.saveCollage(24, ['p1']);
  assert.deepEqual(await s.loadCollage(24, 3), ['p1']);
});

await test('there is no review until she writes one, and a new one replaces the old', async () => {
  const s = memoryStore();
  assert.equal(await s.loadFeedback(), null);
  await s.saveFeedback({ trees: 5, favourite: 13, cheese: 80, again: 'yes', note: ' more coupons ', junk: true });
  const first = await s.loadFeedback();
  assert.deepEqual({ ...first, at: 0 }, { trees: 5, favourite: 13, cheese: 80, again: 'yes', note: 'more coupons', at: 0 });
  assert.ok(first.at > 0);
  await s.saveFeedback({ trees: 4 });
  assert.equal((await s.loadFeedback()).trees, 4);
  assert.equal((await s.loadFeedback()).favourite, null);
});

console.log(`\n${passed} passed`);
