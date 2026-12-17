import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, manilaDay } from '../src/lib/manila.js';
import { can } from '../src/lib/permissions.js';
import { seed } from '../src/server/db/seed.js';
import { read } from '../src/server/forms.js';
import { cancelBooking, createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { prepBoard, prepCounts, prepStaff, prepStep, undoPrep } from '../src/server/services/preparation.js';
import { advance, saveSlaughterhouse, undoStep } from '../src/server/services/slaughterhouse.js';
import { createUser, updateUser } from '../src/server/services/users.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const products = await listProducts(db);
const pig = products.find((p) => p.name === 'Whole pig');
const belly = products.find((p) => p.name === 'Pork belly');
const juan = await saveCustomer(db, admin, { name: 'Juan Dela Cruz', phone: '09171234567' });
const maria = await saveCustomer(db, admin, { name: 'Maria Santos', phone: '09181234567' });
const ben = await createUser(db, admin, { name: 'Ben Cruz', email: 'ben@test.com', role: 'staff', password: 'password-1' });
await saveSlaughterhouse(db, admin, { name: 'Bunawan Slaughterhouse' });

const later = addDays(manilaDay(), 5);
const book = async (customer, items, pickupDay = later, pickupTime = '10:00') => getBooking(db, (await createBooking(db, admin, {
  customer: { id: customer.id }, pickupDay, pickupTime, items,
})).id);
const line = (p, more = {}) => ({ productId: p.id, service: 'ORDER', quantity: 1, priceCentavos: 900000, ...more });
const step = (animals, to, more = {}) => prepStep(db, admin, { animalIds: animals.map((a) => a.id), to, ...more });
const animalOf = async (bookingId, i = 0) => (await getBooking(db, bookingId)).animals[i];
const codes = async (filters) => (await prepBoard(db, filters)).rows.map((r) => r.animal.code);
/** Take a pig through the slaughterhouse until it is retrieved. */
async function retrieve(animal, tagNumber) {
  for (const to of ['delivered', 'received', 'slaughtered', 'ready_for_retrieval', 'retrieved']) {
    await advance(db, admin, { animalIds: [animal.id], to, ...(to === 'received' ? { tagNumber } : {}) });
  }
}

test('staff can use the Preparation board', () => {
  assert.equal(can({ role: 'staff' }, 'preparation.manage'), true);
});

test('freezer bellies and retrieved pigs wait for preparation; pigs still at the slaughterhouse do not', async () => {
  const b = await book(juan, [line(belly), line(pig, { quantity: 2 })]);
  const [bellyA, pig1, pig2] = b.animals;
  await retrieve(pig1, 'P-1');
  await advance(db, admin, { animalIds: [pig2.id], to: 'delivered' });
  const waiting = await codes({ stage: 'waiting' });
  assert.ok(waiting.includes(bellyA.code));
  assert.ok(waiting.includes(pig1.code));
  assert.ok(!waiting.includes(pig2.code));
  // the card carries the tag from the slaughterhouse, and what can be done next
  const card = (await prepBoard(db, { stage: 'waiting', q: 'p-1' })).rows;
  assert.equal(card.length, 1);
  assert.equal(card[0].tag, 'P-1');
  assert.deepEqual(card[0].actions.map((a) => a.to), ['preparing', 'prepared']);
});

test('start and finish save who, when and notes, and show on the booking', async () => {
  const b = await book(maria, [line(pig)]);
  const [a] = b.animals;
  await assert.rejects(step([a], 'preparing'), /awaiting delivery, so it cannot be marked preparing/);
  await retrieve(a, 'P-2');
  await step([a], 'preparing', { staffId: ben.id, notes: 'Stuffed with lemongrass' });
  let now = await animalOf(b.id);
  assert.equal(now.status, 'preparing');
  assert.equal(now.prep.staffName, 'Ben Cruz');
  assert.equal(now.prep.startedBy, admin.id);
  assert.equal(now.prep.finishedAt, null);
  assert.equal(now.history.at(-1).remarks, 'Prepared by Ben Cruz. Stuffed with lemongrass');
  await assert.rejects(step([a], 'preparing'), /is preparing, so it cannot be marked preparing/);

  await step([a], 'prepared', { notes: 'Sewn up' });
  now = await animalOf(b.id);
  assert.equal(now.status, 'prepared');
  assert.ok(now.prep.finishedAt);
  assert.equal(now.prep.finishedByName, admin.name);
  assert.equal(now.prep.notes, 'Stuffed with lemongrass. Sewn up');
  assert.deepEqual(now.history.slice(-3).map((h) => h.toStatus), ['retrieved', 'preparing', 'prepared']);
  assert.ok((await codes({ stage: 'prepared' })).includes(a.code));
});

test('several bellies can be started together, and preparing defaults to the person recording it', async () => {
  const b = await book(juan, [line(belly, { quantity: 3 })]);
  const { count } = await step(b.animals, 'preparing');
  assert.equal(count, 3);
  const after = (await getBooking(db, b.id)).animals;
  assert.deepEqual(after.map((x) => x.status), ['preparing', 'preparing', 'preparing']);
  assert.ok(after.every((x) => x.prep.staffName === admin.name));
});

test('mark prepared records start and finish together; undo takes it straight back to waiting', async () => {
  const b = await book(juan, [line(belly)]);
  const [a] = b.animals;
  await step([a], 'prepared', { staffId: ben.id });
  let now = await animalOf(b.id);
  assert.equal(now.status, 'prepared');
  assert.equal(now.prep.startedAt.getTime(), now.prep.finishedAt.getTime());
  assert.equal(now.prep.staffName, 'Ben Cruz');
  await undoPrep(db, admin, a.id);
  now = await animalOf(b.id);
  assert.equal(now.status, 'in_storage');
  assert.equal(now.prep, null); // the record is voided, kept for history
  await step([a], 'preparing'); // and it can start again
});

test('undo goes back one step at a time, and the slaughterhouse cannot undo retrieval once preparing', async () => {
  const b = await book(maria, [line(pig)]);
  const [a] = b.animals;
  await retrieve(a, 'P-3');
  await step([a], 'preparing');
  await assert.rejects(undoStep(db, admin, a.id), /no slaughterhouse step to undo/);
  await step([a], 'prepared');
  await undoPrep(db, admin, a.id);
  assert.equal((await animalOf(b.id)).status, 'preparing');
  await undoPrep(db, admin, a.id);
  assert.equal((await animalOf(b.id)).status, 'retrieved');
  await assert.rejects(undoPrep(db, admin, a.id), /no preparation step to undo/);
  await undoStep(db, admin, a.id); // now the slaughterhouse can take back the retrieval
  assert.equal((await animalOf(b.id)).status, 'ready_for_retrieval');
});

test('cancelled bookings and inactive people are refused', async () => {
  const b = await book(juan, [line(belly)]);
  await assert.rejects(step(b.animals, 'preparing', { staffId: 99999 }), /no longer has an active account/);
  const gone = await createUser(db, admin, { name: 'Gone Away', email: 'gone@test.com', role: 'staff', password: 'password-1' });
  await updateUser(db, admin, gone.id, { name: gone.name, email: gone.email, role: 'staff', active: false });
  await assert.rejects(step(b.animals, 'preparing', { staffId: gone.id }), /no longer has an active account/);
  assert.ok(!(await prepStaff(db)).some((u) => u.id === gone.id));
  await cancelBooking(db, admin, b.id, 'Changed plans');
  await assert.rejects(step(b.animals, 'preparing'), /cancelled booking/);
  assert.ok(!(await codes({ stage: 'waiting' })).includes(b.animals[0].code));
});

test('cook-by time flags what is late, and counts match the tabs', async () => {
  // Pickup in an hour: a 4-hour pig should already be cooking.
  const soon = new Date(Date.now() + 60 * 60_000);
  const day = manilaDay(soon);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(soon);
  const b = await book(maria, [line(belly)], day, time);
  const [a] = b.animals;
  const row = (await prepBoard(db, { stage: 'waiting', q: a.code })).rows[0];
  assert.equal(row.cookBy.getTime(), new Date(row.pickupAt).getTime() - belly.cookingMinutes * 60_000);
  assert.equal(row.late, belly.cookingMinutes > 60);
  if (belly.cookingMinutes > 60) assert.ok((await codes({ stage: 'waiting', when: 'late' })).includes(a.code));
  const counts = await prepCounts(db);
  for (const stage of ['waiting', 'preparing', 'prepared']) {
    assert.equal(counts[stage], (await prepBoard(db, { stage })).rows.length, stage);
  }
  assert.equal(counts.late, (await codes({ stage: 'waiting', when: 'late' })).length + (await codes({ stage: 'preparing', when: 'late' })).length);
});

test('filters by product and service, and search by customer', async () => {
  const pigs = await codes({ stage: 'waiting', productId: pig.id });
  const all = (await prepBoard(db, { stage: 'waiting', productId: pig.id })).rows;
  assert.ok(pigs.length > 0 && all.every((r) => r.productName === 'Whole pig'));
  assert.equal((await codes({ stage: 'waiting', service: 'LABOR' })).length, 0);
  assert.ok((await prepBoard(db, { stage: 'preparing', q: 'juan' })).rows.every((r) => r.customerName === 'Juan Dela Cruz'));
});

test('the step form works without picking a person', () => {
  const fd = new FormData();
  fd.set('to', 'preparing');
  fd.set('animalIds', '[1,2]');
  assert.deepEqual(read(fd, 'prepStep'), { to: 'preparing', animalIds: [1, 2], staffId: null, notes: null });
});
