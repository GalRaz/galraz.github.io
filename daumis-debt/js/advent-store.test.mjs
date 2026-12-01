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

console.log(`\n${passed} passed`);
