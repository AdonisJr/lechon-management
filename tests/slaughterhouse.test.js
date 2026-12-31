import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { nextStep } from '../src/lib/animals.js';
import { manilaDay } from '../src/lib/manila.js';
import { slaughterhouseRecords } from '../src/server/db/schema.js';
import { seed } from '../src/server/db/seed.js';
import { cancelAnimal, cancelBooking, createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import {
  advance, board, listSlaughterhouses, saveSlaughterhouse, setSlaughterhouseActive, setTag, slaughterCounts, undoStep,
} from '../src/server/services/slaughterhouse.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const products = await listProducts(db);
const pig = products.find((p) => p.name === 'Whole pig');
const belly = products.find((p) => p.name === 'Pork belly');
const juan = await saveCustomer(db, admin, { name: 'Juan Dela Cruz', phone: '09171234567' });
const maria = await saveCustomer(db, admin, { name: 'Maria Santos', phone: '09181234567' });

const book = async (customer, items, pickupDay = '2026-12-24') => getBooking(db, (await createBooking(db, admin, {
  customer: { id: customer.id }, pickupDay, pickupTime: '10:00', items,
})).id);
const line = (p, more = {}) => ({ productId: p.id, service: 'ORDER', quantity: 1, priceCentavos: 900000, ...more });
const status = async (bookingId) => (await getBooking(db, bookingId)).animals.map((a) => a.status);
const step = (animals, to, more = {}) => advance(db, admin, { animalIds: animals.map((a) => a.id), to, ...more });

test('without a slaughterhouse, delivery asks for one to be added', async () => {
  const b = await book(juan, [line(pig)]);
  await assert.rejects(step(b.animals, 'delivered'), /Add a slaughterhouse in Settings/);
  await saveSlaughterhouse(db, admin, { name: 'Bunawan Slaughterhouse', address: 'Bunawan, Davao City' });
});

test('a pig is delivered, then retrieved, with who and when', async () => {
  const b = await book(juan, [line(pig)]);
  const [a] = b.animals;
  await assert.rejects(step([a], 'retrieved'), /cannot be marked retrieved/); // not delivered yet
  await step([a], 'delivered'); // only one active slaughterhouse: picked automatically
  const trip = (await getBooking(db, b.id)).animals[0].trip;
  assert.equal(trip.slaughterhouse, 'Bunawan Slaughterhouse');
  assert.equal(trip.deliveredByType, 'business'); // ORDER: we deliver
  assert.equal(trip.deliveredByName, admin.name);

  // the old in-between steps are no longer offered
  await assert.rejects(step([a], 'received', { tagNumber: 'T-0' }), /cannot be marked/);
  await assert.rejects(step([a], 'slaughtered'), /cannot be marked slaughtered/);
  // no tag at delivery: it can be typed when retrieving
  await step([a], 'retrieved', { tagNumber: ' t-1001 ', remarks: 'Picked up by Kuya Jun' });
  const done = (await getBooking(db, b.id)).animals[0];
  assert.equal(done.status, 'retrieved');
  assert.equal(done.trip.tagNumber, 'T-1001');
  assert.ok(done.trip.receivedAt && done.trip.retrievedAt && done.trip.tagClosedAt);
  assert.deepEqual(done.history.map((h) => h.toStatus), ['awaiting_delivery', 'delivered', 'retrieved']);
  assert.equal(done.history.at(-1).remarks, 'Tag T-1001. Picked up by Kuya Jun');
  assert.equal(done.history.at(-1).by, admin.name);
});

test('animals left on the old steps go straight to retrieved', () => {
  for (const status of ['delivered', 'received', 'slaughtered', 'ready_for_retrieval']) {
    assert.deepEqual([nextStep({ status, route: 'slaughterhouse' })?.to, nextStep({ status, route: 'slaughterhouse' })?.action], ['retrieved', 'Mark retrieved']);
  }
});

test('LABOR: the customer delivers, and a tag at delivery records it as received too', async () => {
  const b = await book(maria, [line(pig, { service: 'LABOR', priceCentavos: 250000 })]);
  await step(b.animals, 'delivered', { tagNumber: 'L-77' });
  const [a] = (await getBooking(db, b.id)).animals;
  assert.equal(a.status, 'received');
  assert.equal(a.trip.deliveredByType, 'customer');
  assert.equal(a.trip.deliveredByName, 'Maria Santos');
});

test('an open tag is refused and names whose it is; a closed tag can be reused', async () => {
  const [bunawan] = (await listSlaughterhouses(db)).filter((h) => h.active);
  const first = await book(juan, [line(pig)]);
  await step(first.animals, 'delivered', { tagNumber: '555' });
  const second = await book(maria, [line(pig)]);
  await step(second.animals, 'delivered');
  await assert.rejects(step(second.animals, 'retrieved', { tagNumber: '555' }),
    new RegExp(`Tag 555 is already on ${first.animals[0].code}, Juan Dela Cruz, ${first.number}`));
  // another slaughterhouse may use the same number
  const toril = await saveSlaughterhouse(db, admin, { name: 'Toril Slaughterhouse' });
  const third = await book(maria, [line(pig)]);
  await step(third.animals, 'delivered', { slaughterhouseId: toril.id, tagNumber: '555' });
  // once the first is retrieved, Bunawan may reuse 555
  await step(first.animals, 'retrieved');
  const fourth = await book(maria, [line(pig)]);
  await step(fourth.animals, 'delivered', { slaughterhouseId: bunawan.id, tagNumber: '555' });
  assert.equal((await getBooking(db, fourth.id)).animals[0].trip.tagNumber, '555');
  // undoing the first's retrieval would reopen 555 twice
  await assert.rejects(undoStep(db, admin, first.animals[0].id), /Tag 555 is already on/);
  // a tag typed at delivery is kept when retrieving
  await step(second.animals, 'retrieved', { tagNumber: 'S-2' });
  assert.equal((await getBooking(db, second.id)).animals[0].trip.tagNumber, 'S-2');
  await setSlaughterhouseActive(db, admin, toril.id, false);
});

test('several animals can be moved together, but only if all are at the same step', async () => {
  const b = await book(juan, [line(pig, { quantity: 3 })]);
  await step(b.animals, 'delivered');
  assert.deepEqual(await status(b.id), ['delivered', 'delivered', 'delivered']);
  await assert.rejects(step(b.animals, 'retrieved', { tagNumber: 'X' }), /Record tags one at a time/);
  await step([b.animals[0]], 'retrieved', { tagNumber: 'B1' });
  await assert.rejects(step(b.animals, 'retrieved'), /is retrieved, so it cannot be marked retrieved/);
  assert.deepEqual(await status(b.id), ['retrieved', 'delivered', 'delivered']); // nothing changed
  await step(b.animals.slice(1), 'retrieved');
  assert.deepEqual(await status(b.id), ['retrieved', 'retrieved', 'retrieved']);
});

test('undo takes back one step at a time and is recorded', async () => {
  const b = await book(juan, [line(pig)]);
  const [a] = b.animals;
  await step([a], 'delivered', { tagNumber: 'U-1' });
  await step([a], 'retrieved');
  await undoStep(db, admin, a.id); // undoes "retrieved": tagged again, the tag reopened
  let now = (await getBooking(db, b.id)).animals[0];
  assert.equal(now.status, 'received');
  assert.equal(now.trip.tagClosedAt, null);
  await undoStep(db, admin, a.id); // undoes "received": tag cleared
  now = (await getBooking(db, b.id)).animals[0];
  assert.equal(now.status, 'delivered');
  assert.equal(now.trip.tagNumber, null);
  await undoStep(db, admin, a.id); // undoes "delivered": trip voided, not deleted
  now = (await getBooking(db, b.id)).animals[0];
  assert.equal(now.status, 'awaiting_delivery');
  assert.equal(now.trip, null);
  assert.equal((await db.select().from(slaughterhouseRecords).where(eq(slaughterhouseRecords.animalId, a.id))).length, 1);
  assert.equal(now.history.at(-1).remarks, 'Undo: Delivered to slaughterhouse');
  await assert.rejects(undoStep(db, admin, a.id), /no slaughterhouse step to undo/);
});

test('freezer items skip the slaughterhouse; a customer drop-off is received into storage', async () => {
  const b = await book(maria, [line(belly, { priceCentavos: 380000 }), line(belly, { service: 'LABOR', priceCentavos: 50000 })]);
  const [ours, theirs] = b.animals;
  assert.equal(ours.status, 'in_storage');
  await assert.rejects(step([ours], 'delivered'), /cannot be marked/);
  await assert.rejects(step([theirs], 'delivered'), /cannot be marked/);
  await step([theirs], 'in_storage');
  assert.deepEqual(await status(b.id), ['in_storage', 'in_storage']);
});

test('an animal at the slaughterhouse cannot be removed; cancelling the booking warns and closes the tag', async () => {
  const b = await book(juan, [line(pig, { quantity: 2 })]);
  await step([b.animals[0]], 'delivered', { tagNumber: 'C-9' });
  await assert.rejects(cancelAnimal(db, admin, b.animals[0].id, 'x'), /Work has started/);
  await assert.rejects(cancelBooking(db, admin, b.id, 'Party called off'), /already at the slaughterhouse/);
  await cancelBooking(db, admin, b.id, 'Party called off', { force: true });
  const after = await getBooking(db, b.id);
  assert.ok(after.animals[0].trip.tagClosedAt);
  await assert.rejects(step([after.animals[0]], 'slaughtered'), /cancelled booking/);
  // the tag is free again
  const next = await book(maria, [line(pig)]);
  await step(next.animals, 'delivered', { tagNumber: 'C-9' });
});

test('the board sorts by pickup and flags late deliveries; counts match', async () => {
  const today = manilaDay();
  const late = await book(juan, [line(pig)], today); // slaughter was due yesterday
  const tabs = await board(db, { stage: 'deliver' });
  const row = tabs.rows.find((r) => r.animal.id === late.animals[0].id);
  assert.ok(row.late && row.urgent);
  assert.equal(row.next.action, 'Mark delivered');
  const days = tabs.rows.map((r) => r.pickupAt.getTime());
  assert.deepEqual(days, [...days].sort((x, y) => x - y));
  const counts = await slaughterCounts(db);
  assert.equal(counts.deliver, tabs.rows.length);
  assert.ok(counts.due >= 1);
  assert.equal(counts.at, (await board(db, { stage: 'at' })).rows.length);
  assert.equal(counts.retrieved, (await board(db, { stage: 'retrieved' })).rows.length);
});

test('the step form reads a tag form that has no slaughterhouse field', async () => {
  const { read } = await import('../src/server/forms.js');
  const fd = new FormData();
  fd.set('to', 'received');
  fd.set('animalIds', '[3]');
  fd.set('tagNumber', '1001');
  const v = read(fd, 'step');
  assert.deepEqual([v.to, v.animalIds, v.slaughterhouseId, v.tagNumber, v.remarks], ['received', [3], null, '1001', null]);
});

test('the board filters by slaughterhouse, status, service, pickup date and search', async () => {
  const today = manilaDay();
  const east = await saveSlaughterhouse(db, admin, { name: 'East Slaughterhouse' });
  const west = await saveSlaughterhouse(db, admin, { name: 'West Slaughterhouse' });
  const a = await book(juan, [line(pig)], today);
  const c = await book(maria, [line(pig, { service: 'LABOR', priceCentavos: 250000 })], today);
  await step(a.animals, 'delivered', { slaughterhouseId: east.id, tagNumber: 'F-1' });
  await step(c.animals, 'delivered', { slaughterhouseId: west.id });
  const ids = async (filters) => (await board(db, { stage: 'at', ...filters })).rows.map((r) => r.animal.id);
  const [ae, cw] = [a.animals[0].id, c.animals[0].id];

  assert.deepEqual(await ids({ slaughterhouseId: east.id }), [ae]);
  assert.deepEqual(await ids({ slaughterhouseId: west.id }), [cw]);
  assert.ok((await ids({ status: 'received' })).includes(ae));
  assert.ok(!(await ids({ status: 'received' })).includes(cw));
  assert.ok((await ids({ service: 'LABOR' })).includes(cw));
  assert.ok(!(await ids({ service: 'LABOR' })).includes(ae));
  assert.deepEqual(await ids({ q: 'f-1' }), [ae]); // tag, any case
  assert.ok((await ids({ q: a.animals[0].code })).includes(ae));
  assert.ok((await ids({ q: '0918 123' })).includes(cw)); // phone digits
  assert.ok((await ids({ when: 'today', slaughterhouseId: west.id })).includes(cw));
  assert.deepEqual(await ids({ when: 'tomorrow', slaughterhouseId: west.id }), []);
  assert.deepEqual(await ids({ q: '100%_' }), []); // wildcards are taken literally
});

test('the bookings list shows each animal with its code, status and tag, and finds bookings by tag', async () => {
  const { listBookings } = await import('../src/server/services/bookings.js');
  const b = await book(juan, [line(pig, { quantity: 2 })]);
  const [house] = (await listSlaughterhouses(db)).filter((h) => h.active);
  await step([b.animals[0]], 'delivered', { slaughterhouseId: house.id, tagNumber: 'LIST-7' });
  const [row] = (await listBookings(db, { q: 'list-7' })).rows;
  assert.equal(row.id, b.id);
  assert.equal(row.herd.length, 2);
  assert.deepEqual(row.herd.map((a) => [a.code, a.status, a.tag]), [
    [b.animals[0].code, 'received', 'LIST-7'],
    [b.animals[1].code, 'awaiting_delivery', null],
  ]);
  assert.equal((await listBookings(db, { q: b.animals[1].code })).rows[0].id, b.id);
});

test('the board can show one product only', async () => {
  await book(maria, [line(pig), line(belly)]);
  const names = async (productId) => (await board(db, { stage: 'deliver', productId })).rows.map((r) => r.productName);
  const all = await names();
  const pigs = await names(pig.id);
  assert.ok(pigs.length > 0 && pigs.every((n) => n === 'Whole pig'));
  assert.equal(pigs.length, all.filter((n) => n === 'Whole pig').length);
  assert.ok((await names(belly.id)).every((n) => n === 'Pork belly'));
});

test('a walk-in that came already slaughtered starts further along, with its tag', async () => {
  const house = (await listSlaughterhouses(db)).find((h) => h.active);
  const b = await book(juan, [
    line(pig, { service: 'LABOR', start: 'slaughtered', tag: 'W-77', slaughterhouseId: house.id }),
    line(pig, { start: 'ready', slaughterhouseId: house.id }),
    line(belly, { service: 'LABOR', start: 'ready' }),
    line(belly, { start: 'normal' }),
  ]);
  assert.deepEqual(b.animals.map((a) => a.status), ['retrieved', 'prepared', 'prepared', 'in_storage']);
  assert.equal(b.animals[0].trip.tagNumber, 'W-77');
  assert.equal(b.animals[0].trip.slaughterhouse, house.name);
  assert.ok(b.animals[0].history.at(-1).remarks.includes('Walk-in'));
  // nothing waits on the slaughterhouse board
  const waiting = (await board(db, { stage: 'deliver' })).rows.map((r) => r.bookingId);
  assert.ok(!waiting.includes(b.id));
});

test('a pig booked with its tag is already at the slaughterhouse', async () => {
  const house = (await listSlaughterhouses(db)).find((h) => h.active);
  const b = await book(maria, [line(pig, { service: 'LABOR', tag: 'M-5', slaughterhouseId: house.id })]);
  assert.equal(b.animals[0].status, 'received');
  assert.equal(b.animals[0].trip.tagNumber, 'M-5');
  assert.equal(b.animals[0].trip.deliveredByType, 'customer');
});

test('from the booking, an animal can be moved ahead to any later step', async () => {
  const { moveAhead } = await import('../src/server/services/jump.js');
  const house = (await listSlaughterhouses(db)).find((h) => h.active);
  const b = await book(juan, [line(pig), line(pig), line(belly, { service: 'LABOR' })]);
  const [p1, p2, bl] = b.animals;
  await moveAhead(db, admin, { animalId: p1.id, to: 'retrieved', tagNumber: 'J-1', slaughterhouseId: house.id });
  await moveAhead(db, admin, { animalId: p2.id, to: 'ready_for_pickup', slaughterhouseId: house.id, notes: 'Cooked at home' });
  await moveAhead(db, admin, { animalId: bl.id, to: 'prepared' });
  const after = await getBooking(db, b.id);
  assert.deepEqual(after.animals.map((a) => a.status), ['retrieved', 'ready_for_pickup', 'prepared']);
  assert.equal(after.animals[0].trip.tagNumber, 'J-1');
  assert.ok(after.animals[1].history.some((h) => h.toStatus === 'cooked' && h.remarks.startsWith('No cooking recorded')));
  assert.ok(after.animals[1].history.at(-1).remarks.includes('Cooked at home'));
  // only ahead, never back
  await assert.rejects(moveAhead(db, admin, { animalId: p2.id, to: 'prepared' }), /cannot be moved/);
  await moveAhead(db, admin, { animalId: p1.id, to: 'prepared' });
  assert.equal((await getBooking(db, b.id)).animals[0].status, 'prepared');
});

test('a tag forgotten until the animal was cooking can be added, and fixed, from the booking', async () => {
  const house = (await listSlaughterhouses(db)).find((h) => h.active);
  const b = await book(maria, [line(pig, { service: 'LABOR', start: 'ready', slaughterhouseId: house.id })]);
  const [a] = b.animals;
  assert.equal(a.status, 'prepared');
  assert.equal(a.trip.tagNumber, null);
  await setTag(db, admin, { animalId: a.id, tagNumber: ' orange  035 ' });
  let after = (await getBooking(db, b.id)).animals[0];
  assert.equal(after.trip.tagNumber, 'ORANGE 035');
  assert.equal(after.status, 'prepared', 'its step stays the same');
  await setTag(db, admin, { animalId: a.id, tagNumber: 'ORANGE 036' });
  assert.equal((await getBooking(db, b.id)).animals[0].trip.tagNumber, 'ORANGE 036');
  await assert.rejects(setTag(db, admin, { animalId: a.id, tagNumber: '  ' }), /Type the tag number/);
  const waiting = await book(maria, [line(pig)]);
  await assert.rejects(setTag(db, admin, { animalId: waiting.animals[0].id, tagNumber: 'X-1' }), /not been delivered/);
  const there = await book(juan, [line(pig, { service: 'LABOR', tag: 'T-500', slaughterhouseId: house.id })]);
  await assert.rejects(setTag(db, admin, { animalId: waiting.animals[0].id, tagNumber: 'X-1' }), /not been delivered/);
  const other = await book(juan, [line(pig, { service: 'LABOR' })]);
  await step(other.animals, 'delivered', { slaughterhouseId: house.id });
  await assert.rejects(setTag(db, admin, { animalId: other.animals[0].id, tagNumber: 'T-500' }), /already on/);
  assert.equal(there.animals[0].status, 'received');
});
