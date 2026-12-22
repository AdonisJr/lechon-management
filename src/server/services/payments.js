import { and, count, desc, eq, gte, ilike, isNull, lt, or, sum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { summarize } from '../../lib/bookings.js';
import { addDays, manilaDay, manilaMoment } from '../../lib/manila.js';
import { animals, bookingItems, bookings, customers, paymentMethods, payments, users } from '../db/schema.js';
import { UserError } from '../errors.js';
import { audit } from './audit.js';
import { photosFor } from './pickup.js';

/**
 * Record money received. Must run inside a transaction: the booking row is locked
 * so two people cannot both take the last of the balance.
 */
export async function addPayment(tx, actor, bookingId, { amountCentavos, methodId, reference, kind = 'payment' }) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('update');
  if (!booking) throw new UserError('That booking no longer exists.');
  if (booking.status === 'cancelled') throw new UserError('This booking is cancelled. It cannot take payments.');
  const [method] = await tx.select().from(paymentMethods).where(eq(paymentMethods.id, methodId));
  if (!method?.active) throw new UserError('Pick a payment method that is offered.');

  const items = await tx.select().from(bookingItems).where(eq(bookingItems.bookingId, bookingId));
  const herd = await tx.select({ bookingItemId: animals.bookingItemId, status: animals.status }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId)).where(eq(bookingItems.bookingId, bookingId));
  const paid = await tx.select().from(payments).where(eq(payments.bookingId, bookingId));
  const { balance } = summarize({ status: booking.status, items, animals: herd, payments: paid });
  if (amountCentavos > balance) {
    throw new UserError(balance > 0 ? `That is more than the ${(balance / 100).toLocaleString('en-PH')} pesos still owed.` : 'Nothing is owed on this booking.');
  }

  const [payment] = await tx.insert(payments).values({
    bookingId, methodId, kind, amountCentavos, reference: reference || null, receivedBy: actor.id,
  }).returning();
  await audit(tx, { actor, action: 'create', module: 'payments', recordId: payment.id, after: payment });
  return payment;
}

export const recordPayment = (db, actor, bookingId, input) =>
  db.transaction((tx) => addPayment(tx, actor, bookingId, input));

const LIST_LIMIT = 300;

/**
 * Payments received between two Manila days (both included), newest first, with totals.
 * Filters: methodId, kind (deposit or payment) and q (booking number, customer name or reference).
 * Voided payments are listed, marked, but never counted in the totals. Each has the latest photo of whoever
 * collected its booking's order, when one was taken at pickup.
 */
export async function listPayments(db, { from, to, methodId, kind, q } = {}) {
  const receiver = alias(users, 'receiver');
  const voider = alias(users, 'voider');
  const where = [gte(payments.paidAt, manilaMoment(from, '00:00')), lt(payments.paidAt, manilaMoment(addDays(to, 1), '00:00'))];
  if (methodId) where.push(eq(payments.methodId, methodId));
  if (kind === 'deposit' || kind === 'payment') where.push(eq(payments.kind, kind));
  const text = (q ?? '').trim();
  if (text) {
    const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    where.push(or(ilike(bookings.number, like), ilike(customers.name, like), ilike(payments.reference, like)));
  }
  const [rows, byMethod] = await Promise.all([
    db.select({
      payment: payments, method: paymentMethods.name, bookingId: bookings.id, number: bookings.number,
      customerName: customers.name, receivedByName: receiver.name, voidedByName: voider.name,
    }).from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(customers, eq(customers.id, bookings.customerId))
      .innerJoin(paymentMethods, eq(paymentMethods.id, payments.methodId))
      .innerJoin(receiver, eq(receiver.id, payments.receivedBy))
      .leftJoin(voider, eq(voider.id, payments.voidedBy))
      .where(and(...where))
      .orderBy(desc(payments.paidAt), desc(payments.id))
      .limit(LIST_LIMIT + 1),
    db.select({ methodId: payments.methodId, name: paymentMethods.name, centavos: sum(payments.amountCentavos).mapWith(Number), n: count() })
      .from(payments)
      .innerJoin(bookings, eq(bookings.id, payments.bookingId))
      .innerJoin(customers, eq(customers.id, bookings.customerId))
      .innerJoin(paymentMethods, eq(paymentMethods.id, payments.methodId))
      .where(and(...where, isNull(payments.voidedAt)))
      .groupBy(payments.methodId, paymentMethods.name)
      .orderBy(desc(sum(payments.amountCentavos))),
  ]);
  const shown = rows.slice(0, LIST_LIMIT);
  const photos = await photosFor(db, [...new Set(shown.map((r) => r.bookingId))]);
  const list = shown.map((r) => ({ ...r.payment, method: r.method, bookingId: r.bookingId, number: r.number,
    customerName: r.customerName, receivedByName: r.receivedByName, voidedByName: r.voidedByName, day: manilaDay(r.payment.paidAt),
    photo: photos.filter((p) => p.bookingId === r.bookingId).at(-1) ?? null }));
  // Day subtotals for the shown rows (the totals above count every match, even past the list limit).
  const days = [];
  for (const p of list) {
    let d = days.at(-1);
    if (!d || d.day !== p.day) days.push(d = { day: p.day, centavos: 0, count: 0, payments: [] });
    d.payments.push(p);
    if (!p.voidedAt) { d.centavos += p.amountCentavos; d.count += 1; }
  }
  return {
    days,
    more: rows.length > LIST_LIMIT,
    total: byMethod.reduce((s, m) => s + m.centavos, 0),
    count: byMethod.reduce((s, m) => s + m.n, 0),
    byMethod,
  };
}
