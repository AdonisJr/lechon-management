import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seed } from '../src/server/db/seed.js';
import { manilaMoment } from '../src/lib/manila.js';
import { byBooking } from '../src/lib/print.js';
import { inTimeRange, readTimeRange, timeRangeLabel } from '../src/lib/timeRange.js';
import { balancesFor, createBooking, listBookings } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { recordPayment } from '../src/server/services/payments.js';
import { pickupQueue } from '../src/server/services/pickup.js';
import { printGroups } from '../src/server/services/print.js';
import { listPaymentMethods } from '../src/server/services/settings.js';
import { testDb } from './helpers.js';

const at = (hhmm) => manilaMoment('2099-01-02', hhmm);

test('a pickup time window: onwards, until, between, and past midnight', () => {
  assert.ok(inTimeRange(at('10:00'), {}), 'no window lets everything in');
  assert.ok(inTimeRange(at('18:00'), { after: '18:00' }), 'both ends are included');
  assert.ok(!inTimeRange(at('17:59'), { after: '18:00' }));
  assert.ok(inTimeRange(at('20:00'), { after: '18:00', before: '20:00' }));
  assert.ok(!inTimeRange(at('20:01'), { after: '18:00', before: '20:00' }));
  assert.ok(inTimeRange(at('09:00'), { before: '12:00' }) && !inTimeRange(at('13:00'), { before: '12:00' }));
  assert.ok(inTimeRange(at('23:30'), { after: '22:00', before: '02:00' }) && inTimeRange(at('01:00'), { after: '22:00', before: '02:00' }));
  assert.ok(!inTimeRange(at('12:00'), { after: '22:00', before: '02:00' }));
  assert.deepEqual(readTimeRange((k) => ({ after: '18:00', before: '8pm' })[k] ?? ''), { after: '18:00', before: '' }, 'bad times are ignored');
  assert.equal(timeRangeLabel({ after: '18:00' }), '6:00 PM onwards');
  assert.equal(timeRangeLabel({ after: '18:00', before: '20:30' }), '6:00 PM to 8:30 PM');
  assert.equal(timeRangeLabel({ before: '00:15' }), 'until 12:15 AM');
  assert.equal(timeRangeLabel({}), '');
});

test('printed lists group animals by booking, soonest pickup first', () => {
  const line = (bookingId, hhmm, code) => ({ bookingId, number: `B-${bookingId}`, customer: `C${bookingId}`, pickupAt: at(hhmm), balance: 5, code, product: 'Pig', service: 'ORDER', status: 'cooking' });
  const groups = byBooking([line(2, '19:00', 'A-3'), line(1, '18:00', 'A-1'), line(2, '19:00', 'A-4')]);
  assert.deepEqual(groups.map((g) => [g.number, g.animals.map((a) => a.code)]), [['B-1', ['A-1']], ['B-2', ['A-3', 'A-4']]]);
});

test('bookings and pickup are narrowed by pickup time; balances are worked out for printing', async () => {
  const { db, admin } = await testDb();
  await seed(db);
  const belly = (await listProducts(db)).find((p) => p.name === 'Pork belly');
  const [cash] = await listPaymentMethods(db);
  const c = await saveCustomer(db, admin, { name: 'Time Tester', phone: '09170001111' });
  const make = async (pickupDay, pickupTime) => (await createBooking(db, admin, {
    customer: { id: c.id }, pickupDay, pickupTime, items: [{ productId: belly.id, service: 'ORDER', priceCentavos: 100000 }],
  })).id;
  const [morning, six, late] = [await make('2099-01-02', '10:00'), await make('2099-01-02', '18:30'), await make('2099-01-02', '21:00')];
  const ids = async (f) => (await listBookings(db, { pickupDay: '2099-01-02', ...f })).rows.map((r) => r.id).sort();
  assert.deepEqual(await ids({}), [morning, six, late]);
  assert.deepEqual(await ids({ after: '18:00' }), [six, late], '6 PM onwards');
  assert.deepEqual(await ids({ after: '18:00', before: '20:00' }), [six], '6 to 8 PM');
  assert.deepEqual(await ids({ before: '12:00' }), [morning]);
  assert.deepEqual(await ids({ after: '20:00', before: '11:00' }), [morning, late], 'past midnight');

  const day = await pickupQueue(db, { day: '2099-01-02', after: '18:00' });
  assert.deepEqual(day.waiting.map((b) => b.id).sort(), [six, late]);
  assert.deepEqual(day.books.map((b) => b.id), [six, late], 'every booking shown, for printing');

  await recordPayment(db, admin, six, { amountCentavos: 40000, methodId: cash.id });
  const balances = await balancesFor(db, [six, late]);
  assert.equal(balances.get(six), 60000);
  assert.equal(balances.get(late), 100000);
  const [g] = await printGroups(db, [{ bookingId: six, number: 'x', customer: 'Time Tester', pickupAt: at('18:30'), code: 'A-1', product: 'Pork belly', service: 'ORDER', status: 'in_storage' }]);
  assert.equal(g.balance, 60000);
});
