import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sizeOf } from '../src/lib/animals.js';
import { formatDuration } from '../src/lib/manila.js';
import { can } from '../src/lib/permissions.js';
import { seed } from '../src/server/db/seed.js';
import { read } from '../src/server/forms.js';
import { cancelBooking, createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import {
  cookingCounts, cookingHistory, finishCooking, listSlots, loadSlot, saveSlot, setSlotActive, slotBoard,
  startCooking, undoStart, unload,
} from '../src/server/services/cooking.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { prepStep, undoPrep } from '../src/server/services/preparation.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const products = await listProducts(db);
const belly = products.find((p) => p.name === 'Pork belly');
const juan = await saveCustomer(db, admin, { name: 'Juan Dela Cruz', phone: '09171234567' });

/** Prepared freezer bellies on one booking. */
async function bellies(n) {
  const b = await getBooking(db, (await createBooking(db, admin, {
    customer: { id: juan.id }, pickupDay: '2026-12-31', pickupTime: '18:00',
    items: [{ productId: belly.id, service: 'ORDER', quantity: n, priceCentavos: 300000 }],
  })).id);
  await prepStep(db, admin, { animalIds: b.animals.map((a) => a.id), to: 'prepared' });
  return { booking: b, animals: b.animals };
}
const ids = (list) => list.map((a) => a.id);
const slotOf = async (slot) => (await slotBoard(db)).find((s) => s.id === slot.id);
const statuses = async (bookingId) => (await getBooking(db, bookingId)).animals.map((a) => a.status);
const ago = (minutes) => new Date(Date.now() - minutes * 60_000);

let slot1;
let slot2;

test('staff can cook; sizes and durations read well', () => {
  assert.equal(can({ role: 'staff' }, 'cooking.manage'), true);
  assert.equal(sizeOf('slaughterhouse', 30), 'Small');
  assert.equal(sizeOf('slaughterhouse', 49), 'Medium');
  assert.equal(sizeOf('slaughterhouse', 50), 'Large');
  assert.equal(formatDuration(150 * 60_000), '2 h 30 min');
  assert.equal(formatDuration(120 * 60_000), '2 h');
  assert.equal(formatDuration(45 * 60_000), '45 min');
});

test('slots are listed in natural order; names are unique', async () => {
  slot2 = await saveSlot(db, admin, { name: 'Slot 2', size: 'large', capacity: 5 });
  await saveSlot(db, admin, { name: 'Slot 10', size: 'small', capacity: 5 });
  slot1 = await saveSlot(db, admin, { name: 'Slot 1', size: 'large', capacity: 5 });
  await assert.rejects(saveSlot(db, admin, { name: 'SLOT 1', size: 'large', capacity: 5 }), /already a slot with that name/);
  assert.deepEqual((await listSlots(db)).map((s) => s.name), ['Slot 1', 'Slot 2', 'Slot 10']);
  assert.ok((await slotBoard(db)).every((s) => s.state === 'free'));
});

test('a free slot takes 1 to 5 prepared animals, then cooks; nothing more goes in while cooking', async () => {
  const { booking, animals } = await bellies(6);
  await loadSlot(db, admin, { slotId: slot1.id, animalIds: ids(animals.slice(0, 3)) });
  let s = await slotOf(slot1);
  assert.equal(s.state, 'loading');
  assert.equal(s.items.length, 3);
  await assert.rejects(loadSlot(db, admin, { slotId: slot1.id, animalIds: ids(animals.slice(3, 6)) }), /holds 5\. There is room for 2 more/);
  await loadSlot(db, admin, { slotId: slot1.id, animalIds: ids(animals.slice(3, 5)) }); // 5 of 5
  await assert.rejects(loadSlot(db, admin, { slotId: slot1.id, animalIds: [animals[5].id] }), /holds 5\. It is full/);
  assert.deepEqual(await statuses(booking.id), ['scheduled', 'scheduled', 'scheduled', 'scheduled', 'scheduled', 'prepared']);

  await startCooking(db, admin, { slotId: slot1.id, at: ago(150) });
  s = await slotOf(slot1);
  assert.equal(s.state, 'cooking');
  assert.equal(s.run.startedByName, admin.name);
  assert.equal(s.usualMinutes, belly.cookingMinutes);
  assert.deepEqual((await statuses(booking.id)).slice(0, 5), ['cooking', 'cooking', 'cooking', 'cooking', 'cooking']);
  await assert.rejects(startCooking(db, admin, { slotId: slot1.id }), /already cooking/);

  // even after one comes out of a full slot, a cooking slot takes nothing new
  await assert.rejects(loadSlot(db, admin, { slotId: slot1.id, animalIds: [animals[5].id] }), /already cooking/);
  await assert.rejects(unload(db, admin, animals[0].id), /already cooking.*Undo the start first/);
});

test('finishing keeps the times and how long it took, and frees the slot', async () => {
  await assert.rejects(finishCooking(db, admin, { slotId: slot1.id, at: ago(200) }), /before cooking started/);
  const { took } = await finishCooking(db, admin, { slotId: slot1.id, notes: 'Crispy skin' });
  assert.equal(took, '2 h 30 min');
  assert.equal((await slotOf(slot1)).state, 'free');
  const [run] = await cookingHistory(db, { slotId: slot1.id });
  assert.equal(run.took, '2 h 30 min');
  assert.equal(run.items.length, 5);
  assert.equal(run.finishedByName, admin.name);
  assert.equal(run.notes, 'Crispy skin');
  const a = (await getBooking(db, run.items[0].bookingId)).animals[0];
  assert.equal(a.status, 'cooked');
  assert.equal(a.cooking.slotName, 'Slot 1');
  assert.ok(a.cooking.startedAt && a.cooking.finishedAt);
  assert.equal(a.history.at(-1).remarks, 'Slot 1, cooked in 2 h 30 min. Crispy skin');
  // the sixth belly can now go in
  await loadSlot(db, admin, { slotId: slot1.id, animalIds: [(await getBooking(db, run.items[0].bookingId)).animals[5].id] });
});

test('only prepared animals go in; taking one out before cooking puts it back; an empty slot is free', async () => {
  const b = await getBooking(db, (await createBooking(db, admin, {
    customer: { id: juan.id }, pickupDay: '2026-12-31', pickupTime: '18:00',
    items: [{ productId: belly.id, service: 'ORDER', quantity: 1, priceCentavos: 300000 }],
  })).id);
  await assert.rejects(loadSlot(db, admin, { slotId: slot2.id, animalIds: [b.animals[0].id] }), /in storage\. Only prepared animals/);
  const { animals } = await bellies(2);
  await loadSlot(db, admin, { slotId: slot2.id, animalIds: ids(animals) });
  await assert.rejects(loadSlot(db, admin, { slotId: slot1.id, animalIds: [animals[0].id] }), /in a slot\. Only prepared/);
  await assert.rejects(undoPrep(db, admin, animals[0].id), /no preparation step to undo/);
  await unload(db, admin, animals[0].id);
  assert.equal((await slotOf(slot2)).items.length, 1);
  await unload(db, admin, animals[1].id);
  assert.equal((await slotOf(slot2)).state, 'free');
  await assert.rejects(unload(db, admin, animals[1].id), /not waiting in a slot/);
});

test('undo start puts the animals back to waiting in the slot', async () => {
  const { animals, booking } = await bellies(1);
  await loadSlot(db, admin, { slotId: slot2.id, animalIds: ids(animals) });
  await startCooking(db, admin, { slotId: slot2.id });
  await undoStart(db, admin, slot2.id);
  assert.equal((await slotOf(slot2)).state, 'loading');
  assert.deepEqual(await statuses(booking.id), ['scheduled']);
  await assert.rejects(undoStart(db, admin, slot2.id), /not cooking/);
  await assert.rejects(finishCooking(db, admin, { slotId: slot2.id }), /not cooking/);
  await assert.rejects(startCooking(db, admin, { slotId: slot2.id, at: new Date(Date.now() + 3_600_000) }), /in the future/);
});

test('cancelling a booking takes its animals out of the slot', async () => {
  const { animals, booking } = await bellies(2);
  const other = (await slotOf(slot2)).items.length;
  await loadSlot(db, admin, { slotId: slot2.id, animalIds: ids(animals) });
  await assert.rejects(cancelBooking(db, admin, booking.id, 'Changed plans'), (e) => e.confirm && /in a cooking slot/.test(e.message));
  await cancelBooking(db, admin, booking.id, 'Changed plans', { force: true });
  assert.equal((await slotOf(slot2)).items.length, other);
});

test('a slot with animals cannot be deactivated; counts match the board', async () => {
  await assert.rejects(setSlotActive(db, admin, slot2.id, false), /has animals in it/);
  const counts = await cookingCounts(db);
  const board = await slotBoard(db);
  assert.equal(counts.cooking + counts.loading + counts.free, board.length);
  assert.equal(counts.loading, 2); // Slot 1 (the sixth belly) and Slot 2
});

test('the forms read a slot and an optional time', () => {
  const fd = new FormData();
  fd.set('slotId', '2');
  assert.deepEqual(read(fd, 'cookTime'), { slotId: 2, time: null, notes: null });
  fd.set('time', '07:45');
  assert.equal(read(fd, 'cookTime').time, '07:45');
  fd.set('time', '7pm');
  assert.throws(() => read(fd, 'cookTime'), /HH:MM/);
  const load = new FormData();
  load.set('animalIds', '[4,5]');
  assert.throws(() => read(load, 'load'), /Pick a slot/);
  load.set('slotId', '3');
  assert.deepEqual(read(load, 'load'), { slotId: 3, animalIds: [4, 5] });
});
