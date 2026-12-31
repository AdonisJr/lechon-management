import assert from 'node:assert/strict';
import { test } from 'node:test';
import { can } from '../src/lib/permissions.js';
import { seed } from '../src/server/db/seed.js';
import { cancelBooking, createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { finishCooking, loadSlot, pickupBoard, saveSlot, startCooking, undoReady } from '../src/server/services/cooking.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { recordPayment } from '../src/server/services/payments.js';
import { addNotice, pickupCounts, pickupQueue, release, undoRelease } from '../src/server/services/pickup.js';
import { prepStep } from '../src/server/services/preparation.js';
import { listPaymentMethods } from '../src/server/services/settings.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const belly = (await listProducts(db)).find((p) => p.name === 'Pork belly');
const cash = (await listPaymentMethods(db))[0];
const maria = await saveCustomer(db, admin, { name: 'Maria Santos', phone: '09181234567' });
const slot = await saveSlot(db, admin, { name: 'Pit 1', size: 'large', capacity: 5 });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

/** A booking of n bellies, cooked; the first `ready` of them marked ready for pickup. */
async function cookedBooking(n, ready = n, { price = 300000, pickupDay = today, pickupTime = '23:59' } = {}) {
  const { id } = await createBooking(db, admin, {
    customer: { id: maria.id }, pickupDay, pickupTime,
    items: [{ productId: belly.id, service: 'ORDER', quantity: n, priceCentavos: price }],
  });
  const herd = (await getBooking(db, id)).animals.map((a) => a.id);
  await prepStep(db, admin, { animalIds: herd, to: 'prepared' });
  await loadSlot(db, admin, { slotId: slot.id, animalIds: herd });
  await startCooking(db, admin, { slotId: slot.id, at: new Date(Date.now() - 60 * 60_000) });
  await finishCooking(db, admin, { slotId: slot.id });
  for (const animalId of herd.slice(ready)) await undoReady(db, admin, animalId); // finishing made them all ready
  return { id, herd };
}
const statusOf = async (id) => (await getBooking(db, id)).status;

test('staff can run pickup', () => {
  assert.equal(can({ role: 'staff' }, 'pickup.manage'), true);
});

test('each animal is released on its own; the booking is partially completed, then completed', async () => {
  const { id, herd } = await cookedBooking(2);
  await recordPayment(db, admin, id, { amountCentavos: 600000, methodId: cash.id });
  const first = await release(db, admin, { bookingId: id, animalIds: [herd[0]], collectedBy: 'Her sister Liza' });
  assert.deepEqual(first, { count: 1, status: 'partially_completed', owed: 0, photoId: null });
  assert.equal(await statusOf(id), 'partially_completed');
  const b = await getBooking(db, id);
  assert.equal(b.animals[0].status, 'collected');
  assert.equal(b.animals[0].history.at(-1).remarks, 'Collected by Her sister Liza');
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: [herd[0]] }), /is collected\. Only animals ready/);
  await release(db, admin, { bookingId: id, animalIds: [herd[1]] });
  assert.equal(await statusOf(id), 'completed');
  // a completed booking cannot be cancelled
  await assert.rejects(cancelBooking(db, admin, id, 'Changed mind'), /already collected/);
  // undo reopens it
  await undoRelease(db, admin, herd[1]);
  assert.equal(await statusOf(id), 'partially_completed');
  assert.equal((await getBooking(db, id)).animals[1].status, 'ready_for_pickup');
  await assert.rejects(undoRelease(db, admin, herd[1]), /not collected/);
});

test('only ready animals are released, and only from their own booking', async () => {
  const { id, herd } = await cookedBooking(2, 1);
  const other = await cookedBooking(1);
  await recordPayment(db, admin, id, { amountCentavos: 600000, methodId: cash.id });
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: [herd[1]] }), /not ready yet\. Only animals ready/);
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: [other.herd[0]] }), /not on this booking/);
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: [] }), /Pick at least one/);
});

test('releasing while money is owed asks first, then notes what is owed (D5)', async () => {
  const { id, herd } = await cookedBooking(1);
  await recordPayment(db, admin, id, { amountCentavos: 100000, methodId: cash.id });
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: herd }), (e) => {
    assert.match(e.message, /2,000.*still owed/);
    assert.equal(e.confirm, 'Release anyway');
    return true;
  });
  assert.equal((await getBooking(db, id)).animals[0].status, 'ready_for_pickup');
  const done = await release(db, admin, { bookingId: id, animalIds: herd, notes: 'Pays on Monday' }, { force: true });
  assert.equal(done.owed, 200000);
  assert.match((await getBooking(db, id)).animals[0].history.at(-1).remarks, /^Collected, with .*2,000.* still owed\. Pays on Monday$/);
});

test('releasing an animal with no price yet asks first', async () => {
  const { id, herd } = await cookedBooking(1, 1, { price: 0 });
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: herd }), (e) => {
    assert.match(e.message, /has no price yet/);
    assert.equal(e.confirm, 'Release anyway');
    return true;
  });
  await release(db, admin, { bookingId: id, animalIds: herd }, { force: true });
  assert.equal(await statusOf(id), 'completed');
});

test('staff record that the customer was told', async () => {
  const { id } = await cookedBooking(1);
  await addNotice(db, admin, { bookingId: id, method: 'call', notes: 'No answer' });
  await addNotice(db, admin, { bookingId: id, method: 'text' });
  await assert.rejects(addNotice(db, admin, { bookingId: id, method: 'pigeon' }), /Pick how/);
  const b = await getBooking(db, id);
  assert.deepEqual(b.notices.map((n) => [n.label, n.notes, n.by]), [['Called', 'No answer', 'Ana'], ['Texted', null, 'Ana']]);
});

test('the queue: ready, not ready yet, and collected today', async () => {
  const ready = await cookedBooking(1);
  const notYet = await cookedBooking(1, 0);
  const later = await createBooking(db, admin, {
    customer: { id: maria.id }, pickupDay: '2099-01-01', pickupTime: '10:00',
    items: [{ productId: belly.id, service: 'ORDER', quantity: 1, priceCentavos: 1 }],
  });
  const q = await pickupQueue(db);
  assert.ok(q.ready.some((b) => b.id === ready.id && b.readyCount === 1 && b.dueToday));
  assert.ok(q.waiting.some((b) => b.id === notYet.id));
  assert.ok(![...q.ready, ...q.waiting].some((b) => b.id === later.id), 'a pickup far ahead, not cooked, is not in the queue');
  assert.ok(q.ready.every((b) => b.readyCount > 0));
  await release(db, admin, { bookingId: ready.id, animalIds: ready.herd }, { force: true });
  const after = await pickupQueue(db);
  assert.ok(!after.ready.some((b) => b.id === ready.id));
  assert.equal(after.collected[0].animal.id, ready.herd[0]);
  const counts = await pickupCounts(db);
  assert.ok(counts.collected >= 1 && counts.ready >= 1);
});

test('pickup and the cooked lists can show one product only', async () => {
  const pig = (await listProducts(db)).find((p) => p.name === 'Whole pig');
  const { id, herd } = await cookedBooking(1);
  const shown = async (productId) => {
    const { books, collected } = await pickupQueue(db, { productId });
    return { books: books.map((b) => b.id), collected: collected.map((c) => c.animal.id) };
  };
  assert.ok((await shown(belly.id)).books.includes(id));
  assert.ok(!(await shown(pig.id)).books.includes(id));
  await recordPayment(db, admin, id, { amountCentavos: 300000, methodId: cash.id });
  await release(db, admin, { bookingId: id, animalIds: herd });
  assert.ok((await shown(belly.id)).collected.includes(herd[0]));
  assert.ok(!(await shown(pig.id)).collected.includes(herd[0]));
  // the cooking page's lists
  const { id: next } = await cookedBooking(1, 0);
  const out = async (productId) => (await pickupBoard(db, { productId })).map((r) => r.bookingId);
  assert.ok((await out(belly.id)).includes(next));
  assert.ok(!(await out(pig.id)).includes(next));
});

test('the pickup search also finds a product', async () => {
  const { id } = await cookedBooking(1);
  assert.ok((await pickupQueue(db, { q: 'pork belly' })).books.some((b) => b.id === id));
  assert.ok(!(await pickupQueue(db, { q: 'whole pig' })).books.some((b) => b.id === id));
});
