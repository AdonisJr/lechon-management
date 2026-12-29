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
  cookAgain, finishAnimal, markReady, moveAnimal, pickupBoard, startCooking, undoReady, undoStart, unload,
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
  assert.deepEqual((await slotBoard(db)).map((s) => s.name), ['Slot 2', 'Slot 10', 'Slot 1'], 'the board keeps the order slots were added');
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
  await assert.rejects(unload(db, admin, animals[0].id), /already cooking. Mark it done, or move it/);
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
  assert.equal(a.status, 'ready_for_pickup'); // finishing makes it ready for pickup
  assert.equal(a.cooking.at(-1).slotName, 'Slot 1');
  assert.ok(a.cooking.at(-1).item.startedAt && a.cooking.at(-1).item.finishedAt);
  assert.equal(a.history.at(-2).remarks, 'Slot 1, cooked in 2 h 30 min. Crispy skin');
  assert.equal(a.history.at(-1).remarks, 'Ready for pickup');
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
  await assert.rejects(unload(db, admin, animals[1].id), /not in a slot/);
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

test('one animal can be done early; the slot frees when the last is done', async () => {
  const slot3 = await saveSlot(db, admin, { name: 'Slot 3', size: 'large', capacity: 5 });
  const { animals, booking } = await bellies(2);
  await loadSlot(db, admin, { slotId: slot3.id, animalIds: ids(animals) });
  await assert.rejects(finishAnimal(db, admin, { animalId: animals[0].id }), /has not started cooking/);
  await startCooking(db, admin, { slotId: slot3.id, at: ago(90) });
  const first = await finishAnimal(db, admin, { animalId: animals[0].id });
  assert.equal(first.took, '1 h 30 min');
  assert.equal(first.freed, false);
  let s = await slotOf(slot3);
  assert.equal(s.state, 'cooking');
  assert.equal(s.items.length, 1);
  assert.equal(s.left[0].state, 'done');
  assert.deepEqual(await statuses(booking.id), ['ready_for_pickup', 'cooking']);
  await assert.rejects(undoStart(db, admin, slot3.id), /already done, were moved/);
  // still no new animals while the other one cooks
  const { animals: more } = await bellies(1);
  await assert.rejects(loadSlot(db, admin, { slotId: slot3.id, animalIds: ids(more) }), /already cooking/);
  const last = await finishAnimal(db, admin, { animalId: animals[1].id });
  assert.equal(last.freed, true);
  s = await slotOf(slot3);
  assert.equal(s.state, 'free');
  const [run] = await cookingHistory(db, { slotId: slot3.id });
  assert.deepEqual(run.items.map((i) => i.state), ['done', 'done']);
});

test('moving a waiting animal: to a free or loading slot, not a cooking one', async () => {
  const a = await saveSlot(db, admin, { name: 'Pit A', size: 'large', capacity: 2 });
  const b = await saveSlot(db, admin, { name: 'Pit B', size: 'large', capacity: 2 });
  const c = await saveSlot(db, admin, { name: 'Pit C', size: 'large', capacity: 2 });
  const { animals, booking } = await bellies(3);
  await loadSlot(db, admin, { slotId: a.id, animalIds: [animals[0].id] });
  await loadSlot(db, admin, { slotId: c.id, animalIds: [animals[2].id] });
  await startCooking(db, admin, { slotId: c.id });
  await assert.rejects(moveAnimal(db, admin, { animalId: animals[0].id, toSlotId: c.id }), /Pit C is already cooking/);
  await assert.rejects(moveAnimal(db, admin, { animalId: animals[0].id, toSlotId: a.id }), /already in that slot/);
  const moved = await moveAnimal(db, admin, { animalId: animals[0].id, toSlotId: b.id });
  assert.deepEqual(moved, { from: 'Pit A', to: 'Pit B' });
  assert.equal((await slotOf(a)).state, 'free'); // emptied before starting: free, no history
  assert.equal((await slotOf(b)).state, 'loading');
  assert.equal((await slotOf(b)).items[0].movedFrom, 'Pit A');
  const now = (await getBooking(db, booking.id)).animals[0];
  assert.equal(now.status, 'scheduled');
  assert.equal(now.history.at(-1).remarks, 'Moved from Pit A to Pit B');
});

test('moving a cooking animal keeps its cooking time; a free slot starts cooking, a loading one refuses', async () => {
  const [a, b, c] = (await listSlots(db)).filter((s) => s.name.startsWith('Pit '));
  const { animals, booking } = await bellies(2);
  await loadSlot(db, admin, { slotId: a.id, animalIds: ids(animals) });
  await startCooking(db, admin, { slotId: a.id, at: ago(60) });
  await assert.rejects(moveAnimal(db, admin, { animalId: animals[0].id, toSlotId: b.id }), /Pit B has animals waiting to start/);
  // Pit C is cooking one belly and holds 2: there is room for one more
  await moveAnimal(db, admin, { animalId: animals[0].id, toSlotId: c.id });
  await assert.rejects(moveAnimal(db, admin, { animalId: animals[1].id, toSlotId: c.id }), /Pit C is full/);
  const pitD = await saveSlot(db, admin, { name: 'Pit D', size: 'large', capacity: 2 });
  await moveAnimal(db, admin, { animalId: animals[1].id, toSlotId: pitD.id });
  assert.equal((await slotOf(pitD)).state, 'cooking'); // a free slot starts cooking from the move
  assert.equal((await slotOf(a)).state, 'free'); // everything moved out: Pit A's run is finished
  const [aRun] = await cookingHistory(db, { slotId: a.id });
  assert.deepEqual(aRun.items.map((i) => [i.state, i.movedTo]), [['moved', 'Pit C'], ['moved', 'Pit D']]);
  // each animal keeps the hour it already cooked
  const { took } = await finishAnimal(db, admin, { animalId: animals[1].id });
  assert.equal(took, '1 h');
  const trail = (await getBooking(db, booking.id)).animals[1].cooking;
  assert.deepEqual(trail.map((t) => [t.slotName, t.movedTo ?? null, Boolean(t.item.finishedAt)]), [['Pit A', 'Pit D', false], ['Pit D', null, true]]);
});

test('finished animals are ready for pickup; not ready yet, ready again, and cook again if not done enough', async () => {
  const k1 = await saveSlot(db, admin, { name: 'Kiln 1', size: 'large', capacity: 2 });
  const k2 = await saveSlot(db, admin, { name: 'Kiln 2', size: 'large', capacity: 2 });
  const { animals, booking } = await bellies(2);
  const [a, b] = animals;
  await assert.rejects(markReady(db, admin, [a.id]), /Only cooked animals can be made ready/);
  await assert.rejects(cookAgain(db, admin, { animalId: a.id, toSlotId: k1.id }), /Only cooked animals can be cooked again/);
  await loadSlot(db, admin, { slotId: k1.id, animalIds: ids(animals) });
  await startCooking(db, admin, { slotId: k1.id, at: ago(120) });
  await finishCooking(db, admin, { slotId: k1.id });
  let out = (await pickupBoard(db)).filter((r) => r.bookingId === booking.id);
  assert.deepEqual(out.map((r) => [r.status, r.took, r.slots.join()]), [['ready_for_pickup', '2 h', 'Kiln 1'], ['ready_for_pickup', '2 h', 'Kiln 1']]);

  // not ready yet, and ready again
  await assert.rejects(markReady(db, admin, [a.id]), /ready for pickup/i);
  await undoReady(db, admin, a.id);
  assert.deepEqual(await statuses(booking.id), ['cooked', 'ready_for_pickup']);
  await assert.rejects(undoReady(db, admin, a.id), /not marked ready/);
  await markReady(db, admin, [a.id]);
  assert.deepEqual(await statuses(booking.id), ['ready_for_pickup', 'ready_for_pickup']);
  await undoReady(db, admin, a.id);

  // b is not cooked enough: into a free slot, it starts again now
  const again = await cookAgain(db, admin, { animalId: b.id, toSlotId: k2.id });
  assert.deepEqual(again, { slot: 'Kiln 2', started: true });
  let k2now = await slotOf(k2);
  assert.equal(k2now.state, 'cooking');
  assert.equal(k2now.items[0].again, true);
  assert.equal((await getBooking(db, booking.id)).animals[1].history.at(-1).remarks.startsWith('Cooking again in Kiln 2'), true);
  // a joins the slot already cooking
  await cookAgain(db, admin, { animalId: a.id, toSlotId: k2.id });
  assert.equal((await slotOf(k2)).items.length, 2);
  await assert.rejects(undoStart(db, admin, k2.id), /cannot be undone/);
  await finishAnimal(db, admin, { animalId: b.id });
  await finishAnimal(db, admin, { animalId: a.id });
  assert.equal((await slotOf(k2)).state, 'free');
  out = (await pickupBoard(db)).filter((r) => r.bookingId === booking.id);
  assert.deepEqual(out.map((r) => [r.rounds, r.slots.join()]), [[2, 'Kiln 1,Kiln 2'], [2, 'Kiln 1,Kiln 2']]);
  assert.equal(out[0].took, '2 h'); // the second round took under a minute
  const trail = (await getBooking(db, booking.id)).animals[1].cooking;
  assert.deepEqual(trail.map((s) => s.slotName), ['Kiln 1', 'Kiln 2']);
  const [round2] = await cookingHistory(db, { slotId: k2.id });
  assert.ok(round2.items.every((i) => i.again));
});

test('cooking again in a loading slot waits for the start; taking it out sends it back to preparing for pickup', async () => {
  const [k1] = (await listSlots(db)).filter((s) => s.name === 'Kiln 1');
  const { animals: fresh } = await bellies(1);
  const { animals: cooked, booking } = await bellies(1);
  await loadSlot(db, admin, { slotId: k1.id, animalIds: ids(cooked) });
  await startCooking(db, admin, { slotId: k1.id, at: ago(30) });
  await finishCooking(db, admin, { slotId: k1.id });
  await loadSlot(db, admin, { slotId: k1.id, animalIds: ids(fresh) });
  const again = await cookAgain(db, admin, { animalId: cooked[0].id, toSlotId: k1.id });
  assert.equal(again.started, false);
  assert.deepEqual(await statuses(booking.id), ['scheduled']);
  const { animals: more } = await bellies(1);
  await assert.rejects(cookAgain(db, admin, { animalId: more[0].id, toSlotId: k1.id }), /Only cooked/);
  await unload(db, admin, cooked[0].id);
  assert.deepEqual(await statuses(booking.id), ['cooked']);
  await unload(db, admin, fresh[0].id);
  assert.equal((await slotOf(k1)).state, 'free');
});

test('slots keep their place on the board whatever they are doing', async () => {
  const board = await slotBoard(db);
  assert.ok(new Set(board.map((s) => s.state)).size > 1 || board.length < 2, 'slots in different states');
  assert.deepEqual(board.map((s) => s.id), [...board.map((s) => s.id)].sort((a, b) => a - b));
});
