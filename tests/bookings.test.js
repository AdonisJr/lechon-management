import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { priceNote, responsibility, trail } from '../src/lib/animals.js';
import { manilaDay } from '../src/lib/manila.js';
import { animalStatusHistory, animals, packages } from '../src/server/db/schema.js';
import { seed } from '../src/server/db/seed.js';
import {
  addItem, todayCounts, cancelAnimal, cancelBooking, createBooking, getBooking, listBookings, updateItem,
} from '../src/server/services/bookings.js';
import { listProducts, savePackage, setPackageActive } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { recordPayment } from '../src/server/services/payments.js';
import { listPaymentMethods } from '../src/server/services/settings.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const products = await listProducts(db);
const product = (name) => products.find((p) => p.name === name);
const pig = product('Whole pig');
const belly = product('Pork belly');
const pigPackage = pig.packages.find((p) => p.service === 'ORDER');
const [cash, gcash] = await listPaymentMethods(db);
const juan = await saveCustomer(db, admin, { name: 'Juan Dela Cruz', phone: '09171234567' });

const book = (items, extra = {}) => createBooking(db, admin, {
  customer: { id: juan.id }, pickupDay: '2026-12-24', pickupTime: '10:30', items, ...extra,
});
const item = (p, more = {}) => ({ productId: p.id, service: 'ORDER', quantity: 1, priceCentavos: 380000, ...more });

test('one whole pig makes one animal, with the package price copied', async () => {
  const b = await getBooking(db, (await book([item(pig, { packageId: pigPackage.id, kilos: 20, priceCentavos: 900000 })])).id);
  assert.match(b.number, /^LCH-\d{4}-0001$/);
  assert.equal(b.animals.length, 1);
  assert.match(b.animals[0].code, /^A-\d{4}$/);
  assert.equal(b.items[0].listPriceCentavos, 900000);
  assert.equal(b.summary.total, 900000);
  assert.equal(b.summary.payment, 'Unpaid');
});

test('a new package price or a deactivated package leaves bookings already made alone', async () => {
  const { id } = await book([item(pig, { packageId: pigPackage.id, kilos: 20, priceCentavos: 900000 })]);
  await savePackage(db, admin, { id: pigPackage.id, service: 'ORDER', kilos: 18, priceCentavos: 950000 });
  await setPackageActive(db, admin, pigPackage.id, false);
  const b = await getBooking(db, id);
  assert.equal(b.items[0].listPriceCentavos, 900000);
  assert.equal(b.items[0].kilos, 20);
  assert.equal(b.summary.total, 900000);
  await assert.rejects(book([item(pig, { packageId: pigPackage.id, priceCentavos: 950000 })]), /not offered/);
  await setPackageActive(db, admin, pigPackage.id, true);
  await savePackage(db, admin, { id: pigPackage.id, service: 'ORDER', kilos: 20, priceCentavos: 900000 });
});

test('three pork bellies make three separately tracked animals, each on its own line', async () => {
  const b = await getBooking(db, (await book([item(belly, { quantity: 3 })])).id);
  assert.equal(b.items.length, 3, 'one line per animal, so each can have its own kilos and price');
  assert.deepEqual(b.items.map((i) => i.quantity), [1, 1, 1]);
  assert.deepEqual(new Set(b.animals.map((a) => a.bookingItemId)).size, 3);
  assert.equal(new Set(b.animals.map((a) => a.code)).size, 3);
  assert.equal(b.summary.total, 3 * 380000);
});

test('two pigs on one booking each keep their own kilos, price, service and code', async () => {
  const b = await getBooking(db, (await book([
    item(pig, { service: 'ORDER', kilos: 30, priceCentavos: 900000 }),
    item(pig, { service: 'LABOR', kilos: 45, priceCentavos: 250000 }),
  ])).id);
  assert.deepEqual(b.animals.map((a) => [a.service, Number(a.kilos)]), [['ORDER', 30], ['LABOR', 45]]);
  assert.equal(new Set(b.animals.map((a) => a.code)).size, 2);
  assert.equal(b.summary.total, 900000 + 250000);
  await updateItem(db, admin, b.items[1].id, { kilos: 48, priceCentavos: 260000 });
  const after = await getBooking(db, b.id);
  assert.deepEqual(after.items.map((i) => [Number(i.kilos), i.unitPriceCentavos]), [[30, 900000], [48, 260000]], 'changing one leaves the other');
});

test('a pig and bellies go under one booking, each with its own route and history', async () => {
  const b = await getBooking(db, (await book([item(pig, { priceCentavos: 900000 }), item(belly, { quantity: 2 })])).id);
  assert.equal(b.items.length, 3);
  assert.deepEqual(b.animals.map((a) => [a.route, a.status]), [
    ['slaughterhouse', 'awaiting_delivery'], ['storage', 'in_storage'], ['storage', 'in_storage'],
  ]);
  assert.equal(trail(b.animals[1]).steps[1], 'In storage');
  const history = await db.select().from(animalStatusHistory).where(eq(animalStatusHistory.animalId, b.animals[0].id));
  assert.equal(history.length, 1);
});

test('ORDER means we deliver; LABOR means the customer does', async () => {
  const b = await getBooking(db, (await book([item(pig, { service: 'LABOR', priceCentavos: 250000 })])).id);
  assert.equal(responsibility(b.animals[0].route, b.animals[0].service), 'Customer delivers it to the slaughterhouse');
  assert.equal(responsibility('slaughterhouse', 'ORDER'), 'We deliver it to the slaughterhouse');
  const brought = await getBooking(db, (await book([item(belly, { service: 'LABOR', priceCentavos: 50000 })])).id);
  assert.equal(brought.animals[0].status, 'awaiting_delivery'); // a customer's belly is dropped off first
});

test('booking numbers count up and never repeat', async () => {
  const [a, b] = await Promise.all([book([item(belly)]), book([item(belly)])]);
  assert.notEqual(a.number, b.number);
});

test('a deposit lowers the balance, and overpaying is refused', async () => {
  const { id } = await book([item(pig, { priceCentavos: 900000 })], { deposit: { amountCentavos: 300000, methodId: gcash.id, reference: 'GC123' } });
  let b = await getBooking(db, id);
  assert.equal(b.payments[0].kind, 'deposit');
  assert.equal(b.summary.balance, 600000);
  assert.equal(b.summary.payment, 'Partially paid');
  await assert.rejects(recordPayment(db, admin, id, { amountCentavos: 600001, methodId: cash.id }), /more than/);
  await recordPayment(db, admin, id, { amountCentavos: 600000, methodId: cash.id });
  b = await getBooking(db, id);
  assert.equal(b.summary.payment, 'Fully paid');
  await assert.rejects(recordPayment(db, admin, id, { amountCentavos: 100, methodId: cash.id }), /Nothing is owed/);
});

test('a deposit larger than the total is refused, and nothing is saved', async () => {
  const before = (await listBookings(db)).total;
  await assert.rejects(book([item(belly)], { deposit: { amountCentavos: 999999, methodId: cash.id } }), /more than/);
  assert.equal((await listBookings(db)).total, before);
});

test('changing a package price later never changes an existing booking', async () => {
  const { id } = await book([item(pig, { packageId: pigPackage.id, priceCentavos: 900000 })]);
  await db.update(packages).set({ priceCentavos: 1000000 }).where(eq(packages.id, pigPackage.id));
  assert.equal((await getBooking(db, id)).summary.total, 900000);
});

test('a package for the wrong product or service is refused, and so is an inactive product', async () => {
  await assert.rejects(book([item(belly, { packageId: pigPackage.id })]), /not offered/);
  await assert.rejects(book([item(pig, { service: 'LABOR', packageId: pigPackage.id })]), /not offered/);
  const turkey = product('Turkey');
  await db.update((await import('../src/server/db/schema.js')).products).set({ active: false }).where(eq((await import('../src/server/db/schema.js')).products.id, turkey.id));
  await assert.rejects(book([item(turkey)]), /can no longer be booked/);
});

test('a new customer can be created with the booking; a duplicate phone asks first', async () => {
  const input = { customer: { name: 'Maria', phone: '+63 917 123 4567' }, pickupDay: '2026-12-24', pickupTime: '09:00', items: [item(belly)] };
  await assert.rejects(createBooking(db, admin, input), (e) => e.confirm === 'Save anyway');
  const b = await getBooking(db, (await createBooking(db, admin, input, { force: true })).id);
  assert.equal(b.customer.name, 'Maria');
});

test('removing one animal lowers the total; the last one needs a full cancel', async () => {
  const { id } = await book([item(belly, { quantity: 2 })]);
  let b = await getBooking(db, id);
  await cancelAnimal(db, admin, b.animals[0].id, 'Customer wants one');
  b = await getBooking(db, id);
  assert.equal(b.summary.total, 380000);
  assert.equal(b.animals[0].status, 'cancelled');
  const row = (await listBookings(db, { q: b.number })).rows[0];
  assert.equal(row.total, 380000);
  assert.match(row.what, /^1 × Pork belly/);
  await assert.rejects(cancelAnimal(db, admin, b.animals[1].id, 'x'), /Cancel the booking instead/);
});

test('an animal that has moved on cannot be removed', async () => {
  const { id } = await book([item(pig, { quantity: 2, priceCentavos: 900000 })]);
  const b = await getBooking(db, id);
  await db.update(animals).set({ status: 'delivered' }).where(eq(animals.id, b.animals[0].id));
  await assert.rejects(cancelAnimal(db, admin, b.animals[0].id, 'x'), /Work has started/);
});

test('a cancelled booking keeps its records, takes no payments and cannot be changed', async () => {
  const { id } = await book([item(belly, { quantity: 2 })], { deposit: { amountCentavos: 100000, methodId: cash.id } });
  await cancelBooking(db, admin, id, 'Customer called off the party');
  const b = await getBooking(db, id);
  assert.equal(b.status, 'cancelled');
  assert.equal(b.animals.length, 2);
  assert.match((await listBookings(db, { q: b.number })).rows[0].what, /^2 × Pork belly/);
  assert.ok(b.animals.every((a) => a.status === 'cancelled'));
  assert.equal(b.summary.payment, 'Refund due');
  await assert.rejects(recordPayment(db, admin, id, { amountCentavos: 100, methodId: cash.id }), /cancelled/);
  await assert.rejects(updateItem(db, admin, b.items[0].id, { priceCentavos: 1 }), /cancelled/);
  await assert.rejects(cancelBooking(db, admin, id, 'again'), /cancelled/);
});

test('items can be added and repriced while open', async () => {
  const { id } = await book([item(belly)]);
  await addItem(db, admin, id, item(pig, { priceCentavos: 900000 }));
  let b = await getBooking(db, id);
  await updateItem(db, admin, b.items[0].id, { priceCentavos: 350000, kilos: 1.5 });
  b = await getBooking(db, id);
  assert.equal(b.summary.total, 350000 + 900000);
  assert.equal(b.animals.length, 2);
});

test('search and filters find bookings', async () => {
  const all = await listBookings(db);
  assert.ok(all.total > 10);
  assert.ok((await listBookings(db, { q: 'dela cruz' })).rows.every((r) => r.customerName === 'Juan Dela Cruz'));
  assert.equal((await listBookings(db, { q: all.rows.at(-1).number })).total, 1);
  assert.equal((await listBookings(db, { q: '0917 123' })).total, all.total);
  const labor = await listBookings(db, { service: 'LABOR' });
  assert.equal(labor.total, 3); // includes the two-pigs booking (one ORDER, one LABOR)
  assert.ok(labor.rows.every((r) => r.what.includes('LABOR')));
  assert.equal((await listBookings(db, { pickupDay: '2026-12-24' })).total, all.total);
  assert.equal((await listBookings(db, { pickupDay: '2026-12-25' })).total, 0);
  assert.equal((await listBookings(db, { status: 'cancelled' })).total, 1);
  assert.equal((await listBookings(db, { productId: pig.id })).rows.every((r) => r.what.includes('Whole pig')), true);
  const paidOne = all.rows.find((r) => r.paid > 0 && r.balance === 0);
  assert.ok(paidOne);
});

test('the booking form reads an existing customer without the new-customer fields', async () => {
  const { read } = await import('../src/server/forms.js');
  const fd = new FormData();
  for (const [k, v] of Object.entries({ customerId: '7', pickupDay: '2026-12-24', pickupTime: '10:00', deposit: '', depositMethodId: '', notes: '',
    items: JSON.stringify([{ productId: '1', service: 'ORDER', packageId: '', kilos: '', price: '9000', quantity: 1, notes: '' }]) })) fd.set(k, v);
  const v = read(fd, 'booking');
  assert.equal(v.customerId, 7);
  assert.equal(v.customerName, null);
  assert.equal(v.customerPhone, null);
});

test('kilos and price can be left blank, and the booking notes they are not known yet', async () => {
  const { read } = await import('../src/server/forms.js');
  const fd = new FormData();
  for (const [k, v] of Object.entries({ customerId: '7', pickupDay: '2026-12-24', pickupTime: '10:00', deposit: '', depositMethodId: '', notes: '',
    items: JSON.stringify([{ productId: String(pig.id), service: 'LABOR', packageId: '', kilos: '', price: '', notes: '' }]) })) fd.set(k, v);
  const v = read(fd, 'booking');
  assert.equal(v.items[0].kilos, null);
  assert.equal(v.items[0].priceCentavos, 0);
  const b = await getBooking(db, (await book([{ ...v.items[0], quantity: 1 }])).id);
  assert.equal(priceNote(b.items[0]), 'No kilos and price yet');
  assert.equal(b.summary.payment, 'No price yet');
  assert.equal((await listBookings(db, { q: b.number })).rows[0].unpriced, true);
  await updateItem(db, admin, b.items[0].id, { kilos: 30, priceCentavos: 0 });
  assert.equal(priceNote((await getBooking(db, b.id)).items[0]), 'No price yet');
  await updateItem(db, admin, b.items[0].id, { kilos: 30, priceCentavos: 105000 });
  assert.equal(priceNote((await getBooking(db, b.id)).items[0]), null);
  assert.equal((await listBookings(db, { q: b.number })).rows[0].unpriced, false);
  const edit = new FormData();
  for (const [k, val] of Object.entries({ kilos: '', price: '', notes: '' })) edit.set(k, val);
  assert.equal(read(edit, 'itemEdit').price, 0);
});

test('the Today numbers count a booking picked up today and what it still owes', async () => {
  const before = await todayCounts(db);
  const { id } = await book([item(belly, { quantity: 2 })], { pickupDay: manilaDay(), deposit: { amountCentavos: 100000, methodId: cash.id } });
  const after = await todayCounts(db);
  assert.equal(after.taken.n, before.taken.n + 1);
  assert.equal(after.taken.order, before.taken.order + 1);
  assert.equal(after.pickups, before.pickups + 1);
  assert.equal(after.animalsThisWeek, before.animalsThisWeek + 2);
  assert.equal(after.owed.centavos, before.owed.centavos + 660000);
  assert.equal(after.owed.bookings, before.owed.bookings + 1);
  await cancelBooking(db, admin, id, 'Test over');
  const cancelled = await todayCounts(db);
  assert.equal(cancelled.pickups, before.pickups);
  assert.equal(cancelled.owed.centavos, before.owed.centavos);
});
