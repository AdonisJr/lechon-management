import { eq } from 'drizzle-orm';
import { summarize } from '../../lib/bookings.js';
import { animals, bookingItems, bookings, paymentMethods, payments } from '../db/schema.js';
import { UserError } from '../errors.js';
import { audit } from './audit.js';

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
