import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, manilaDay } from '../src/lib/manila.js';
import { seed } from '../src/server/db/seed.js';
import { createBooking, listBookings } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const belly = (await listProducts(db)).find((p) => p.name === 'Pork belly');
const lito = await saveCustomer(db, admin, { name: 'Lito Lapid', phone: '09175550000' });
const today = manilaDay();
const made = [];
for (let i = 0; i < 45; i += 1) {
  made.push(await createBooking(db, admin, {
    customer: { id: lito.id }, pickupDay: addDays(today, 1 + (i % 9)), pickupTime: '10:00',
    items: [{ productId: belly.id, service: 'ORDER', quantity: 1, priceCentavos: 100000 }],
  }));
}

test('the list shows 20 a page unless asked for 50 or 100', async () => {
  const first = await listBookings(db);
  assert.equal(first.rows.length, 20);
  assert.deepEqual([first.total, first.pages, first.page, first.perPage, first.from, first.to], [45, 3, 1, 20, 1, 20]);
  const last = await listBookings(db, { page: 3 });
  assert.deepEqual([last.rows.length, last.from, last.to], [5, 41, 45]);
  const fifty = await listBookings(db, { perPage: 50 });
  assert.deepEqual([fifty.rows.length, fifty.pages], [45, 1]);
  assert.equal((await listBookings(db, { perPage: 7 })).perPage, 20, 'only 20, 50 or 100');
  assert.equal((await listBookings(db, { page: 99 })).page, 3, 'a page past the end shows the last one');
});

test('each animal on the list says ORDER or LABOR and its kilos', async () => {
  const b = await createBooking(db, admin, {
    customer: { id: lito.id }, pickupDay: addDays(today, 1), pickupTime: '08:00',
    items: [{ productId: belly.id, service: 'LABOR', quantity: 1, kilos: 12.5, priceCentavos: 50000 }],
  });
  const row = (await listBookings(db, { q: b.number })).rows[0];
  assert.deepEqual(row.herd.map((a) => [a.service, Number(a.kilos)]), [['LABOR', 12.5]]);
  assert.equal(row.what, '1 × Pork belly LABOR · 12.5 kg', 'the summary on Today and the customer page');
  const plain = (await listBookings(db, { q: made[0].number })).rows[0];
  assert.deepEqual(plain.herd.map((a) => [a.service, a.kilos]), [['ORDER', null]]);
  made.push(b);
});

test('pages do not repeat or skip bookings', async () => {
  const seen = [];
  for (let page = 1; page <= 3; page += 1) seen.push(...(await listBookings(db, { page, perPage: 20 })).rows.map((r) => r.id));
  assert.equal(new Set(seen).size, made.length);
  assert.deepEqual([...seen].sort((a, b) => a - b), made.map((b) => b.id).sort((a, b) => a - b));
});
