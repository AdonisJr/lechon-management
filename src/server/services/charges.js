import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { summarize } from '../../lib/bookings.js';
import { formatPesos } from '../../lib/money.js';
import { animals, bookingCharges, bookingItems, bookings, payments, users } from '../db/schema.js';
import { UserError } from '../errors.js';
import { audit } from './audit.js';

// Extra charges on a booking (such as cooking the intestines) and its fixed discount. Both count in every total.

/** Extra charges of bookings, oldest first, with who added them; removed ones only when asked. */
export async function chargesFor(db, bookingIds, { removed = false } = {}) {
  if (!bookingIds.length) return [];
  const adder = alias(users, 'adder');
  return (await db.select({ charge: bookingCharges, by: adder.name }).from(bookingCharges)
    .innerJoin(adder, eq(adder.id, bookingCharges.createdBy))
    .where(and(inArray(bookingCharges.bookingId, bookingIds), removed ? undefined : isNull(bookingCharges.removedAt)))
    .orderBy(asc(bookingCharges.id)))
    .map((r) => ({ ...r.charge, by: r.by }));
}

/** Everything that makes up a booking's total, locked inside the caller's transaction. */
export async function totalsOf(tx, booking) {
  const items = await tx.select().from(bookingItems).where(eq(bookingItems.bookingId, booking.id));
  const herd = await tx.select({ bookingItemId: animals.bookingItemId, status: animals.status }).from(animals)
    .where(inArray(animals.bookingItemId, items.map((i) => i.id).concat(0)));
  const paid = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
  const charges = await tx.select().from(bookingCharges).where(eq(bookingCharges.bookingId, booking.id));
  return summarize({ status: booking.status, items, animals: herd, payments: paid, charges, discountCentavos: booking.discountCentavos });
}

async function openBooking(tx, id) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for('update');
  if (!booking) throw new UserError('That booking no longer exists.');
  if (booking.status === 'cancelled') throw new UserError('This booking is cancelled and cannot be changed.');
  return booking;
}

/** The discount can never be more than what the booking costs before it. */
export function checkDiscount(discountCentavos, subtotal) {
  if (discountCentavos > subtotal) {
    throw new UserError(`The discount (${formatPesos(discountCentavos)}) is more than the booking costs (${formatPesos(subtotal)}).`);
  }
}

/** Set the fixed discount off a booking; 0 takes it away. */
export async function setDiscount(db, actor, bookingId, discountCentavos) {
  return db.transaction(async (tx) => {
    const booking = await openBooking(tx, bookingId);
    checkDiscount(discountCentavos, (await totalsOf(tx, booking)).subtotal);
    await tx.update(bookings).set({ discountCentavos }).where(eq(bookings.id, bookingId));
    await audit(tx, { actor, action: 'discount', module: 'bookings', recordId: bookingId, before: { discountCentavos: booking.discountCentavos }, after: { discountCentavos } });
  });
}

/** Add an extra charge, such as "Cook the intestines" ₱300. */
export async function addCharge(db, actor, bookingId, { label, amountCentavos }) {
  return db.transaction(async (tx) => {
    await openBooking(tx, bookingId);
    const [charge] = await tx.insert(bookingCharges).values({ bookingId, label, amountCentavos, createdBy: actor.id }).returning();
    await audit(tx, { actor, action: 'add_charge', module: 'bookings', recordId: bookingId, after: charge });
    return charge;
  });
}

/** Take an extra charge off. It stays on record, marked removed, and is no longer charged. */
export async function removeCharge(db, actor, chargeId) {
  return db.transaction(async (tx) => {
    const [charge] = await tx.select().from(bookingCharges).where(eq(bookingCharges.id, chargeId)).for('update');
    if (!charge || charge.removedAt) throw new UserError('That charge is already removed.');
    const booking = await openBooking(tx, charge.bookingId);
    await tx.update(bookingCharges).set({ removedAt: new Date(), removedBy: actor.id }).where(eq(bookingCharges.id, chargeId));
    // Taking a charge off must not leave the discount bigger than what is left.
    const { subtotal } = await totalsOf(tx, booking);
    if (booking.discountCentavos > subtotal) throw new UserError(`Lower the discount first: without this charge the booking costs ${formatPesos(subtotal)}.`);
    await audit(tx, { actor, action: 'remove_charge', module: 'bookings', recordId: charge.bookingId, before: charge });
  });
}
