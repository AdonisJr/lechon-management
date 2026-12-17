import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { addDays, manilaDay } from '../src/lib/manila.js';
import { seed } from '../src/server/db/seed.js';
import { payments } from '../src/server/db/schema.js';
import { createBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { listPayments, recordPayment } from '../src/server/services/payments.js';
import { listPaymentMethods } from '../src/server/services/settings.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const belly = (await listProducts(db)).find((p) => p.name === 'Pork belly');
const [cash, second] = await listPaymentMethods(db);
const today = manilaDay();

async function booking(name, price = 500000) {
  const customer = await saveCustomer(db, admin, { name, phone: `0917${String(Math.random()).slice(2, 9)}` });
  return createBooking(db, admin, {
    customer: { id: customer.id }, pickupDay: addDays(today, 3), pickupTime: '12:00',
    items: [{ productId: belly.id, service: 'ORDER', quantity: 1, priceCentavos: price }],
  });
}

const pedro = await booking('Pedro Penduko');
const nena = await booking('Nena Cruz');
await recordPayment(db, admin, pedro.id, { amountCentavos: 100000, methodId: cash.id });
await recordPayment(db, admin, pedro.id, { amountCentavos: 50000, methodId: second.id, reference: 'REF-778' });
const wrong = await recordPayment(db, admin, nena.id, { amountCentavos: 200000, methodId: cash.id });
// Yesterday's payment, and a voided one (voiding itself comes with LCH-29).
const old = await recordPayment(db, admin, nena.id, { amountCentavos: 70000, methodId: cash.id });
await db.update(payments).set({ paidAt: new Date(Date.now() - 86_400_000 - 60_000) }).where(eq(payments.id, old.id));
await db.update(payments).set({ voidedAt: new Date(), voidedBy: admin.id, voidReason: 'Typed twice' }).where(eq(payments.id, wrong.id));

test('today: totals by method leave out voided payments, which are still listed', async () => {
  const r = await listPayments(db, { from: today, to: today });
  assert.equal(r.total, 150000);
  assert.equal(r.count, 2);
  assert.deepEqual(r.byMethod.map((m) => [m.name, m.centavos, m.n]), [[cash.name, 100000, 1], [second.name, 50000, 1]]);
  assert.equal(r.days.length, 1);
  assert.equal(r.days[0].payments.length, 3);
  const voided = r.days[0].payments.find((p) => p.id === wrong.id);
  assert.equal(voided.voidReason, 'Typed twice');
  assert.equal(voided.voidedByName, 'Ana');
  assert.equal(r.days[0].centavos, 150000);
});

test('a range groups payments by day, newest first', async () => {
  const r = await listPayments(db, { from: addDays(today, -1), to: today });
  assert.deepEqual(r.days.map((d) => [d.day, d.centavos]), [[today, 150000], [addDays(today, -1), 70000]]);
  assert.equal(r.total, 220000);
});

test('filters: method, kind and search by booking, customer or reference', async () => {
  const range = { from: addDays(today, -1), to: today };
  assert.equal((await listPayments(db, { ...range, methodId: second.id })).total, 50000);
  assert.equal((await listPayments(db, { ...range, kind: 'deposit' })).count, 0);
  assert.equal((await listPayments(db, { ...range, q: 'penduko' })).total, 150000);
  assert.equal((await listPayments(db, { ...range, q: 'ref-778' })).total, 50000);
  assert.equal((await listPayments(db, { ...range, q: pedro.number })).count, 2);
  assert.equal((await listPayments(db, { from: addDays(today, -9), to: addDays(today, -8) })).days.length, 0);
});
