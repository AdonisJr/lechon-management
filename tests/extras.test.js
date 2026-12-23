import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seed } from '../src/server/db/seed.js';
import { laborPrice, laborRule } from '../src/lib/labor.js';
import { formatPesos } from '../src/lib/money.js';
import { read } from '../src/server/forms.js';
import { createBooking, getBooking, listBookings } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { addCharge, removeCharge, setDiscount } from '../src/server/services/charges.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { recordPayment } from '../src/server/services/payments.js';
import { getSettings, listPaymentMethods, saveSettings } from '../src/server/services/settings.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const products = await listProducts(db);
const pig = products.find((p) => p.name === 'Whole pig');
const belly = products.find((p) => p.name === 'Pork belly');
const [cash] = await listPaymentMethods(db);
const c = await saveCustomer(db, admin, { name: 'Extra Tester', phone: '09171112233' });
const day = '2099-02-01';
const form = (values) => { const fd = new FormData(); for (const [k, v] of Object.entries(values)) fd.set(k, v); return fd; };

test('LABOR by weight: ₱900 up to 25 kg, then ₱35 per kilo', () => {
  assert.equal(laborPrice(10), 90000);
  assert.equal(laborPrice(25), 90000);
  assert.equal(laborPrice(26), 91000, '26 × ₱35');
  assert.equal(laborPrice(25.5), 90000, 'never below the minimum');
  assert.equal(laborPrice(40.5), 141750);
  assert.equal(laborPrice(''), null);
  assert.equal(laborPrice(30, { laborMinimumCentavos: 100000, laborMinimumKilos: 20, laborPerKiloCentavos: 4000 }), 120000, 'rates from Settings');
  assert.equal(laborRule({}, formatPesos), '₱900 up to 25 kg, then ₱35 per kilo');
});

test('only the whole pig is priced by weight; the rates are kept in Settings', async () => {
  assert.equal(pig.laborByWeight, true);
  assert.ok(products.filter((p) => p !== pig).every((p) => !p.laborByWeight));
  const s = await getSettings(db);
  assert.deepEqual([s.laborMinimumCentavos, s.laborMinimumKilos, s.laborPerKiloCentavos], [90000, 25, 3500]);
  const v = read(form({ businessName: 'Lechon House', slaughterDaysBefore: '1', laborMinimum: '1000', laborMinimumKilos: '20', laborPerKilo: '40' }), 'settings');
  await saveSettings(db, admin, v);
  const after = await getSettings(db);
  assert.deepEqual([after.laborMinimumCentavos, after.laborMinimumKilos, after.laborPerKiloCentavos], [100000, 20, 4000]);
  await saveSettings(db, admin, { ...v, laborMinimumCentavos: 90000, laborMinimumKilos: 25, laborPerKiloCentavos: 3500 });
});

test('a booking with extras and a discount: totals, list and payments agree', async () => {
  const v = read(form({
    pickupDay: day, pickupTime: '18:00', customerId: String(c.id),
    items: JSON.stringify([
      { productId: pig.id, service: 'LABOR', packageId: '', kilos: '26', price: '910', notes: '' },
      { productId: belly.id, service: 'ORDER', packageId: '', kilos: '', price: '3000', notes: '' },
    ]),
    charges: JSON.stringify([{ label: 'Cook the intestines', amount: '300' }]),
    discount: '200', deposit: '',
  }), 'booking');
  assert.deepEqual(v.charges, [{ label: 'Cook the intestines', amountCentavos: 30000 }]);
  assert.equal(v.discount, 20000);
  const { id } = await createBooking(db, admin, { customer: { id: c.id }, pickupDay: day, pickupTime: '18:00', items: v.items, charges: v.charges, discountCentavos: v.discount });
  const b = await getBooking(db, id);
  assert.deepEqual(
    [b.summary.itemsTotal, b.summary.extras, b.summary.subtotal, b.summary.discount, b.summary.total],
    [391000, 30000, 421000, 20000, 401000],
  );
  assert.equal(b.charges[0].by, admin.name);
  const row = (await listBookings(db, { pickupDay: day })).rows.find((r) => r.id === id);
  assert.equal(row.total, 401000, 'the list works the total out the same way');
  assert.deepEqual(row.extras, [{ label: 'Cook the intestines', amountCentavos: 30000 }]);
  assert.equal(row.discountCentavos, 20000);

  await assert.rejects(recordPayment(db, admin, id, { amountCentavos: 401001, methodId: cash.id }), /more than/);
  await recordPayment(db, admin, id, { amountCentavos: 401000, methodId: cash.id });
  assert.equal((await getBooking(db, id)).summary.payment, 'Fully paid');

  // Adding an extra afterwards is owed; raising the discount past it is a refund.
  await addCharge(db, admin, id, { label: 'Extra sauce', amountCentavos: 5000 });
  assert.equal((await getBooking(db, id)).summary.balance, 5000);
  await setDiscount(db, admin, id, 30000);
  assert.equal((await getBooking(db, id)).summary.balance, -5000);
  const sauce = (await getBooking(db, id)).charges.find((x) => x.label === 'Extra sauce');
  await removeCharge(db, admin, sauce.id);
  const after = await getBooking(db, id);
  assert.equal(after.summary.extras, 30000, 'a removed charge is not charged');
  assert.ok(after.charges.find((x) => x.id === sauce.id).removedAt, 'but stays on record');
  assert.ok(after.summary.balance < 0);
});

test('the discount can never be more than the booking costs', async () => {
  const items = [{ productId: belly.id, service: 'ORDER', priceCentavos: 50000 }];
  await assert.rejects(createBooking(db, admin, { customer: { id: c.id }, pickupDay: day, pickupTime: '10:00', items, discountCentavos: 60000 }), /more than the booking costs/);
  const { id } = await createBooking(db, admin, { customer: { id: c.id }, pickupDay: day, pickupTime: '10:00', items, charges: [{ label: 'Intestines', amountCentavos: 20000 }] });
  await assert.rejects(setDiscount(db, admin, id, 70001), /more than/);
  await setDiscount(db, admin, id, 70000);
  assert.equal((await getBooking(db, id)).summary.total, 0);
  const [charge] = (await getBooking(db, id)).charges;
  await assert.rejects(removeCharge(db, admin, charge.id), /Lower the discount first/);
  assert.equal((await getBooking(db, id)).charges[0].removedAt, null, 'nothing changed');
  assert.throws(() => read(form({ discount: 'abc' }), 'discount'), /discount in pesos/);
  assert.throws(() => read(form({ label: 'Intestines', amount: '0' }), 'charge'), /more than zero/);
});
