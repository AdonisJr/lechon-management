import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seed } from '../src/server/db/seed.js';
import { addDays } from '../src/lib/manila.js';
import { bookingTimeline, cookingSteps } from '../src/lib/trace.js';
import { createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import {
  cookAgain, cookingHistory, finishCooking, loadSlot, markReady, moveAnimal, saveSlot, startCooking,
} from '../src/server/services/cooking.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { listPayments, recordPayment } from '../src/server/services/payments.js';
import { pickupQueue, release } from '../src/server/services/pickup.js';
import { prepStep } from '../src/server/services/preparation.js';
import { listPaymentMethods } from '../src/server/services/settings.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const belly = (await listProducts(db)).find((p) => p.name === 'Pork belly');
const [cash] = await listPaymentMethods(db);
const lito = await saveCustomer(db, admin, { name: 'Lito Gomez', phone: '09175550123' });
const [pitA, pitB, pitC] = [
  await saveSlot(db, admin, { name: 'Trace A', size: 'large', capacity: 5 }),
  await saveSlot(db, admin, { name: 'Trace B', size: 'large', capacity: 5 }),
  await saveSlot(db, admin, { name: 'Trace C', size: 'large', capacity: 5 }),
];
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
const photo = (() => {
  const bytes = Buffer.alloc(2000, 7);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
})();

// One belly through everything: paid, prepared, cooked in A, moved to B, cooked again in C, ready, collected with a photo.
const { id } = await createBooking(db, admin, {
  customer: { id: lito.id }, pickupDay: today, pickupTime: '23:59',
  items: [{ productId: belly.id, service: 'ORDER', priceCentavos: 250000 }],
});
const [animalId] = (await getBooking(db, id)).animals.map((a) => a.id);
await recordPayment(db, admin, id, { amountCentavos: 250000, methodId: cash.id });
await prepStep(db, admin, { animalIds: [animalId], to: 'prepared' });
await loadSlot(db, admin, { slotId: pitA.id, animalIds: [animalId] });
await startCooking(db, admin, { slotId: pitA.id });
await moveAnimal(db, admin, { animalId, toSlotId: pitB.id });
await finishCooking(db, admin, { slotId: pitB.id });
await cookAgain(db, admin, { animalId, toSlotId: pitC.id });
await finishCooking(db, admin, { slotId: pitC.id });
await markReady(db, admin, [animalId]);
const { photoId } = await release(db, admin, { bookingId: id, animalIds: [animalId], collectedBy: 'Nena', photo });

test('cooking steps follow the animal through a move and a second round', async () => {
  const steps = cookingSteps((await getBooking(db, id)).animals[0].cooking);
  assert.deepEqual(steps.map((s) => [s.slot, s.state, s.round, s.fromSlot]), [
    ['Trace A', 'moved', 1, null],
    ['Trace B', 'done', 1, 'Trace A'],
    ['Trace C', 'done', 2, null],
  ]);
  assert.equal(steps[0].movedTo, 'Trace B');
  assert.equal(steps[0].movedByName, admin.name);
  assert.equal(steps[1].inAt.getTime(), steps[0].movedAt.getTime(), 'in B from the moment it was moved');
  assert.equal(steps[1].startedAt.getTime(), steps[0].startedAt.getTime(), 'the round keeps its start across the move');
  assert.equal(steps[1].finishedByName, admin.name);
  assert.equal(steps[0].startedByName, admin.name);
});

test('recently cooked runs carry each animal\'s whole cooking', async () => {
  const runs = (await cookingHistory(db, { limit: 50 })).filter((r) => r.items.some((i) => i.animalId === animalId));
  assert.deepEqual(runs.map((r) => r.slotName), ['Trace C', 'Trace B', 'Trace A'], 'newest first; A closed when the move emptied it');
  assert.equal(runs[2].items[0].state, 'moved');
  for (const r of runs) {
    const item = r.items.find((i) => i.animalId === animalId);
    assert.deepEqual(item.steps.map((s) => s.slot), ['Trace A', 'Trace B', 'Trace C']);
  }
});

test('the booking timeline traces payments, preparing, cooking and pickup, with the photo at the release', async () => {
  const events = bookingTimeline(await getBooking(db, id));
  const titles = events.map((e) => e.title);
  for (const t of ['Booked', 'Payment ₱2,500', 'Prepared', 'Cooking in Trace A', 'Moved from Trace A to Trace B',
    'Cooked in Trace B', 'Cooking again in Trace C', 'Cooked in Trace C', 'Ready for pickup', 'Collected']) {
    assert.ok(titles.includes(t), `has ${t}: ${titles.join(' | ')}`);
  }
  assert.ok(titles.indexOf('Booked') < titles.indexOf('Collected'));
  assert.ok(titles.indexOf('Cooked in Trace B') < titles.indexOf('Cooked in Trace C'));
  const collected = events.find((e) => e.kind === 'collected');
  assert.equal(collected.by, admin.name);
  assert.match(collected.detail, /Nena/);
  assert.deepEqual(collected.photos.map((p) => p.id), [photoId]);
  assert.ok(!events.some((e) => e.kind === 'photo'), 'the photo is not listed twice');
  assert.match(events.find((e) => e.title === 'Cooked in Trace C').detail, /^Round 2, cooked/);
  assert.equal(events.find((e) => e.kind === 'payment').by, admin.name);
});

test('pickup can be looked up by day and searched by name, phone, booking number or animal code', async () => {
  const b = await getBooking(db, id);
  const ids = (q) => q.collected.map((c) => c.booking.id);
  assert.ok(ids(await pickupQueue(db)).includes(id), 'today by default');
  for (const q of ['lito', 'GOMEZ', '5550123', b.number, b.animals[0].code]) {
    assert.ok(ids(await pickupQueue(db, { q })).includes(id), `found by ${q}`);
  }
  assert.ok(!ids(await pickupQueue(db, { q: 'nobody like this' })).includes(id));
  const yesterday = await pickupQueue(db, { day: addDays(today, -1) });
  assert.equal(yesterday.day, addDays(today, -1));
  assert.ok(!ids(yesterday).includes(id), 'collected today, not yesterday');

  const later = await createBooking(db, admin, {
    customer: { id: lito.id }, pickupDay: addDays(today, 3), pickupTime: '10:00',
    items: [{ productId: belly.id, service: 'ORDER', priceCentavos: 1000 }],
  });
  assert.ok(!(await pickupQueue(db)).waiting.some((w) => w.id === later.id), 'not due today');
  const that = await pickupQueue(db, { day: addDays(today, 3) });
  assert.ok(that.waiting.some((w) => w.id === later.id), 'listed on its own pickup day');
  assert.ok(!that.waiting.some((w) => w.id === id));
  assert.equal((await pickupQueue(db, { day: 'not a day' })).day, today);
});

test('payments show the photo of who collected', async () => {
  const { days } = await listPayments(db, { from: today, to: today });
  const paid = days.flatMap((d) => d.payments).find((p) => p.bookingId === id);
  assert.equal(paid.photo.id, photoId);
});
