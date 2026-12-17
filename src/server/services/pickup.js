import { and, asc, desc, eq, exists, gte, inArray, lt, ne, or } from 'drizzle-orm';
import { sizeOf, statusLabels } from '../../lib/animals.js';
import { progress, summarize } from '../../lib/bookings.js';
import { addDays, manilaDay, manilaMoment } from '../../lib/manila.js';
import { formatPesos } from '../../lib/money.js';
import {
  animalStatusHistory, animals, bookingItems, bookings, customers, payments, pickupNotices, products, users,
} from '../db/schema.js';
import { UserError } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';

// Pickup (LCH-26): hand cooked animals to the customer one by one, and keep the booking's status in step.

export const noticeMethods = { call: 'Called', text: 'Texted', chat: 'Messaged', in_person: 'Told in person' };
const outCooked = ['cooked', 'ready_for_pickup'];

/** A booking and its animals, locked for changing. */
async function lockBooking(tx, bookingId) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('update');
  if (!booking) throw new UserError('That booking no longer exists.');
  if (booking.status === 'cancelled') throw new UserError('This booking is cancelled.');
  const items = await tx.select().from(bookingItems).where(eq(bookingItems.bookingId, bookingId));
  const herd = await tx.select().from(animals)
    .where(inArray(animals.bookingItemId, items.map((i) => i.id).concat(0))).for('update');
  return { booking, items, herd };
}

const owedOn = async (tx, booking, items, herd) => {
  const paid = await tx.select().from(payments).where(eq(payments.bookingId, booking.id));
  return summarize({ status: booking.status, items, animals: herd, payments: paid }).balance;
};

/**
 * Hand animals that are ready for pickup to the customer. Each animal is released on its own; the booking becomes
 * partially completed, then completed when every animal on it is collected. Releasing while money is owed is allowed
 * (decision D5) but asks to confirm first, and the amount owed is noted in the history.
 */
export async function release(db, actor, { bookingId, animalIds, collectedBy, notes }, { force = false } = {}) {
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick at least one animal to release.');
  return db.transaction(async (tx) => {
    const { booking, items, herd } = await lockBooking(tx, bookingId);
    const picked = ids.map((id) => herd.find((a) => a.id === id));
    if (picked.some((a) => !a)) throw new UserError('One of those animals is not on this booking. Refresh the page.');
    for (const a of picked) {
      if (a.status !== 'ready_for_pickup') {
        throw new UserError(`${a.code} is ${statusLabels[a.status].toLowerCase()}. Only animals ready for pickup can be released.`);
      }
    }
    const owed = await owedOn(tx, booking, items, herd);
    if (owed > 0 && !force) {
      throw new UserError(`${formatPesos(owed)} is still owed on ${booking.number}. Take the payment on this card first, or release anyway.`, { confirm: 'Release anyway' });
    }
    const remarks = [
      `Collected${collectedBy?.trim() ? ` by ${collectedBy.trim()}` : ''}${owed > 0 ? `, with ${formatPesos(owed)} still owed` : ''}`,
      notes?.trim(),
    ].filter(Boolean).join('. ');
    for (const a of picked) await setStatus(tx, actor, a, 'collected', remarks);
    const after = herd.map((a) => (ids.includes(a.id) ? { ...a, status: 'collected' } : a));
    const status = progress(after);
    await tx.update(bookings).set({ status }).where(eq(bookings.id, booking.id));
    await audit(tx, { actor, action: 'release', module: 'pickup', recordId: booking.id, after: { animalIds: ids, collectedBy, owed, status } });
    return { count: picked.length, status, owed };
  });
}

/** Take back a release tapped by mistake: the animal is ready for pickup again and the booking reopens. */
export async function undoRelease(db, actor, animalId) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ bookingId: bookingItems.bookingId }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId)).where(eq(animals.id, animalId));
    if (!row) throw new UserError('That animal no longer exists.');
    const { booking, herd } = await lockBooking(tx, row.bookingId);
    const animal = herd.find((a) => a.id === animalId);
    if (animal.status !== 'collected') throw new UserError(`${animal.code} is not collected.`);
    await setStatus(tx, actor, animal, 'ready_for_pickup', 'Undo: collected');
    const status = progress(herd.map((a) => (a.id === animalId ? { ...a, status: 'ready_for_pickup' } : a)));
    await tx.update(bookings).set({ status }).where(eq(bookings.id, booking.id));
    await audit(tx, { actor, action: 'undo_release', module: 'pickup', recordId: booking.id, after: { animalId, status } });
    return { status };
  });
}

/** Record that the customer was told their order is ready (a call, text, chat or in person). */
export async function addNotice(db, actor, { bookingId, method, notes }) {
  if (!noticeMethods[method]) throw new UserError('Pick how the customer was told.');
  return db.transaction(async (tx) => {
    const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
    if (!booking) throw new UserError('That booking no longer exists.');
    if (booking.status === 'cancelled') throw new UserError('This booking is cancelled.');
    const [notice] = await tx.insert(pickupNotices).values({ bookingId, method, notes: notes?.trim() || null, userId: actor.id }).returning();
    await audit(tx, { actor, action: 'notify', module: 'pickup', recordId: bookingId, after: notice });
    return notice;
  });
}

/** Notices for bookings, oldest first, with who recorded them. */
export async function noticesFor(db, bookingIds) {
  if (!bookingIds.length) return [];
  return (await db.select({ notice: pickupNotices, by: users.name }).from(pickupNotices)
    .innerJoin(users, eq(users.id, pickupNotices.userId))
    .where(inArray(pickupNotices.bookingId, bookingIds)).orderBy(asc(pickupNotices.id)))
    .map((r) => ({ ...r.notice, by: r.by, label: noticeMethods[r.notice.method] }));
}

/**
 * The pickup queue:
 * ready (bookings with animals ready to hand over), waiting (due today or late, not ready yet, or being packed)
 * and collected (animals handed over today, newest first).
 */
export async function pickupQueue(db) {
  const today = manilaDay();
  const start = manilaMoment(today, '00:00');
  const end = manilaMoment(addDays(today, 1), '00:00');
  const now = new Date();
  const outOfSlot = db.select({ one: animals.id }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .where(and(eq(bookingItems.bookingId, bookings.id), inArray(animals.status, outCooked)));
  const due = await db.select({ id: bookings.id }).from(bookings)
    .where(and(inArray(bookings.status, ['open', 'partially_completed']), or(lt(bookings.pickupAt, end), exists(outOfSlot))));
  const handed = await db.select({ entry: animalStatusHistory, by: users.name, bookingId: bookingItems.bookingId })
    .from(animalStatusHistory)
    .innerJoin(animals, eq(animals.id, animalStatusHistory.animalId))
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .leftJoin(users, eq(users.id, animalStatusHistory.userId))
    .where(and(eq(animalStatusHistory.toStatus, 'collected'), eq(animals.status, 'collected'), gte(animalStatusHistory.createdAt, start)))
    .orderBy(desc(animalStatusHistory.id))
    .then((rows) => rows.filter((r, n) => rows.findIndex((o) => o.entry.animalId === r.entry.animalId) === n)); // latest release only
  const ids = [...new Set([...due.map((d) => d.id), ...handed.map((h) => h.bookingId)])];
  if (!ids.length) return { today, ready: [], waiting: [], collected: [] };

  const [heads, items, herd, paid, notices] = await Promise.all([
    db.select({ booking: bookings, customerName: customers.name, customerPhone: customers.phone }).from(bookings)
      .innerJoin(customers, eq(customers.id, bookings.customerId)).where(inArray(bookings.id, ids)),
    db.select({ item: bookingItems, productName: products.name }).from(bookingItems)
      .innerJoin(products, eq(products.id, bookingItems.productId)).where(inArray(bookingItems.bookingId, ids)),
    db.select({ animal: animals, bookingId: bookingItems.bookingId }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .where(and(inArray(bookingItems.bookingId, ids), ne(animals.status, 'cancelled'))).orderBy(asc(animals.id)),
    db.select().from(payments).where(inArray(payments.bookingId, ids)),
    noticesFor(db, ids),
  ]);
  const books = heads.map(({ booking, customerName, customerPhone }) => {
    const lines = items.filter((i) => i.item.bookingId === booking.id);
    const own = herd.filter((h) => h.bookingId === booking.id).map(({ animal }) => {
      const { item, productName } = lines.find((l) => l.item.id === animal.bookingItemId);
      return { ...animal, productName, quantity: item.quantity, size: sizeOf(animal.route, item.kilos), kilos: item.kilos, service: item.service };
    });
    const summary = summarize({
      status: booking.status, items: lines.map((l) => l.item), animals: own, payments: paid.filter((p) => p.bookingId === booking.id),
    });
    const open = own.filter((a) => a.status !== 'collected');
    return {
      ...booking, customerName, customerPhone, summary,
      animals: own,
      readyCount: own.filter((a) => a.status === 'ready_for_pickup').length,
      openCount: open.length,
      late: open.length > 0 && booking.pickupAt < now,
      dueToday: booking.pickupAt >= start && booking.pickupAt < end,
      notices: notices.filter((n) => n.bookingId === booking.id),
    };
  }).sort((a, b) => a.pickupAt - b.pickupAt);

  return {
    today,
    ready: books.filter((b) => b.readyCount > 0),
    waiting: books.filter((b) => b.readyCount === 0 && b.openCount > 0),
    collected: handed.map((h) => {
      const book = books.find((b) => b.id === h.bookingId);
      const animal = book.animals.find((a) => a.id === h.entry.animalId);
      return { ...h.entry, by: h.by, booking: { id: book.id, number: book.number, customerName: book.customerName }, animal };
    }),
  };
}

/** Numbers for the Today page: bookings with animals ready to hand over, and animals collected today. */
export async function pickupCounts(db) {
  const { ready, waiting, collected } = await pickupQueue(db);
  return { ready: ready.length, late: [...ready, ...waiting].filter((b) => b.late).length, collected: collected.length };
}
