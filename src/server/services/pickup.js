import { and, asc, desc, eq, exists, gte, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import { sizeOf, statusLabels } from '../../lib/animals.js';
import { progress, summarize } from '../../lib/bookings.js';
import { addDays, isDay, manilaDay, manilaMoment } from '../../lib/manila.js';
import { formatPesos } from '../../lib/money.js';
import { inTimeRange } from '../../lib/timeRange.js';
import {
  animalStatusHistory, animals, bookingItems, bookings, customers, payments, pickupNotices, pickupPhotos, products, slaughterhouseRecords, users,
} from '../db/schema.js';
import { UserError } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';
import { chargesFor, totalsOf } from './charges.js';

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

/** The largest pickup photo kept. Phones shrink photos to about 50–80 KB first, so this leaves room. */
export const MAX_PHOTO_BYTES = 400 * 1024;

/** A photo from the form, sent as a JPEG data URL: its bytes, or null when none was taken. */
export function readPhoto(dataUrl) {
  if (!dataUrl) return null;
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  const image = match ? Buffer.from(match[1], 'base64') : null;
  if (!image || image.length < 100 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    throw new UserError('That photo could not be read. Take it again.');
  }
  if (image.length > MAX_PHOTO_BYTES) throw new UserError('That photo is too big. Take it again.');
  return image;
}

async function savePhoto(tx, actor, bookingId, animalIds, image) {
  const [photo] = await tx.insert(pickupPhotos).values({ bookingId, animalIds, image, bytes: image.length, userId: actor.id })
    .returning({ id: pickupPhotos.id });
  await audit(tx, { actor, action: 'photo', module: 'pickup', recordId: bookingId, after: { photoId: photo.id, animalIds, bytes: image.length } });
  return photo.id;
}

const owedOn = async (tx, booking) => (await totalsOf(tx, booking)).balance;

/**
 * Hand animals that are ready for pickup to the customer. Each animal is released on its own; the booking becomes
 * partially completed, then completed when every animal on it is collected. Releasing while money is owed is allowed
 * (decision D5) but asks to confirm first, and the amount owed is noted in the history.
 */
export async function release(db, actor, { bookingId, animalIds, collectedBy, notes, photo }, { force = false } = {}) {
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick at least one animal to release.');
  const image = readPhoto(photo); // optional: whoever collected
  return db.transaction(async (tx) => {
    const { booking, items, herd } = await lockBooking(tx, bookingId);
    const picked = ids.map((id) => herd.find((a) => a.id === id));
    if (picked.some((a) => !a)) throw new UserError('One of those animals is not on this booking. Refresh the page.');
    for (const a of picked) {
      if (a.status !== 'ready_for_pickup') {
        throw new UserError(`${a.code} is ${statusLabels[a.status].toLowerCase()}. Only animals ready for pickup can be released.`);
      }
    }
    const owed = await owedOn(tx, booking);
    if (owed > 0 && !force) {
      throw new UserError(`${formatPesos(owed)} is still owed on ${booking.number}. Take the payment on this card first, or release anyway.`, { confirm: 'Release anyway' });
    }
    const unpriced = picked.filter((a) => !items.find((i) => i.id === a.bookingItemId)?.unitPriceCentavos);
    if (unpriced.length && !force) {
      throw new UserError(`${unpriced.map((a) => a.code).join(', ')} has no price yet. Set it on Change booking first, or release anyway.`, { confirm: 'Release anyway' });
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
    const photoId = image ? await savePhoto(tx, actor, booking.id, ids, image) : null;
    return { count: picked.length, status, owed, photoId };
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

/** A photo of whoever collected, taken after the release (forgotten at the counter, or a second one). */
export async function addPhoto(db, actor, { bookingId, animalIds, photo }) {
  const image = readPhoto(photo);
  if (!image) throw new UserError('Take a photo first.');
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick the animal the photo is for.');
  return db.transaction(async (tx) => {
    const { booking, herd } = await lockBooking(tx, bookingId);
    for (const id of ids) {
      const animal = herd.find((a) => a.id === id);
      if (!animal) throw new UserError('That animal is not on this booking. Refresh the page.');
      if (animal.status !== 'collected') throw new UserError(`${animal.code} is not collected yet. Add the photo when you release it.`);
    }
    return savePhoto(tx, actor, booking.id, ids, image);
  });
}

/** Take away a photo taken by mistake. The image is deleted; who removed it and when are kept. */
export async function removePhoto(db, actor, photoId) {
  return db.transaction(async (tx) => {
    const [photo] = await tx.select({ id: pickupPhotos.id, bookingId: pickupPhotos.bookingId, animalIds: pickupPhotos.animalIds, removedAt: pickupPhotos.removedAt })
      .from(pickupPhotos).where(eq(pickupPhotos.id, photoId)).for('update');
    if (!photo || photo.removedAt) throw new UserError('That photo is already removed.');
    await tx.update(pickupPhotos).set({ image: Buffer.alloc(0), bytes: 0, removedAt: new Date(), removedBy: actor.id }).where(eq(pickupPhotos.id, photoId));
    await audit(tx, { actor, action: 'remove_photo', module: 'pickup', recordId: photo.bookingId, before: photo });
    return photo;
  });
}

/** Pickup photos of bookings, oldest first, without the images: who took each and which animals it shows. */
export async function photosFor(db, bookingIds) {
  if (!bookingIds.length) return [];
  return (await db.select({
    id: pickupPhotos.id, bookingId: pickupPhotos.bookingId, animalIds: pickupPhotos.animalIds, bytes: pickupPhotos.bytes,
    createdAt: pickupPhotos.createdAt, by: users.name,
  }).from(pickupPhotos).innerJoin(users, eq(users.id, pickupPhotos.userId))
    .where(and(inArray(pickupPhotos.bookingId, bookingIds), isNull(pickupPhotos.removedAt))).orderBy(asc(pickupPhotos.id)))
    .map((p) => ({ ...p, animalIds: p.animalIds.map(Number) }));
}

/** The image of a photo still kept, or null. */
export async function photoImage(db, photoId) {
  const [row] = await db.select({ image: pickupPhotos.image }).from(pickupPhotos)
    .where(and(eq(pickupPhotos.id, photoId), isNull(pickupPhotos.removedAt)));
  return row?.image?.length ? row.image : null;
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

/** Does a booking match a pickup search: customer name or phone, booking number, or an animal's code, tag, product or kilos? */
function matches(book, q) {
  const text = q.trim().toLowerCase();
  if (!text) return true;
  const digits = /[a-z]/i.test(text) ? '' : text.replace(/\D/g, '');
  return [book.customerName, book.number, ...book.animals.flatMap((a) => [a.code, a.tag, a.productName, a.kilos ? `${Number(a.kilos)} kg` : null, a.kilos ? `${Number(a.kilos)}kg` : null])]
    .some((v) => v?.toLowerCase().includes(text))
    || Boolean(digits && book.customerPhone?.replace(/\D/g, '').includes(digits));
}

/**
 * The pickup queue for a day (today unless asked), narrowed by a search (see matches), a pickup time window and a product
 * (bookings with at least one animal of it; collected lists only that product's animals):
 * ready (bookings with animals ready to hand over), waiting (not ready yet, or being packed) and collected (animals
 * handed over that day, newest first). Today's queue also holds late bookings and any with animals already cooked;
 * another day's holds the open bookings due that day.
 */
export async function pickupQueue(db, { day: asked, q = '', after = '', before = '', productId } = {}) {
  const today = manilaDay();
  const day = isDay(asked) ? asked : today;
  const start = manilaMoment(day, '00:00');
  const end = manilaMoment(addDays(day, 1), '00:00');
  const now = new Date();
  const outOfSlot = db.select({ one: animals.id }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .where(and(eq(bookingItems.bookingId, bookings.id), inArray(animals.status, outCooked)));
  const due = await db.select({ id: bookings.id }).from(bookings)
    .where(and(inArray(bookings.status, ['open', 'partially_completed']),
      day === today ? or(lt(bookings.pickupAt, end), exists(outOfSlot)) : and(gte(bookings.pickupAt, start), lt(bookings.pickupAt, end))));
  const handed = await db.select({ entry: animalStatusHistory, by: users.name, bookingId: bookingItems.bookingId })
    .from(animalStatusHistory)
    .innerJoin(animals, eq(animals.id, animalStatusHistory.animalId))
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .leftJoin(users, eq(users.id, animalStatusHistory.userId))
    .where(and(eq(animalStatusHistory.toStatus, 'collected'), eq(animals.status, 'collected'),
      gte(animalStatusHistory.createdAt, start), lt(animalStatusHistory.createdAt, end)))
    .orderBy(desc(animalStatusHistory.id))
    .then((rows) => rows.filter((r, n) => rows.findIndex((o) => o.entry.animalId === r.entry.animalId) === n)); // latest release only
  const ids = [...new Set([...due.map((d) => d.id), ...handed.map((h) => h.bookingId)])];
  if (!ids.length) return { today, day, books: [], ready: [], waiting: [], collected: [] };

  const [heads, items, herd, paid, notices, photos, charges] = await Promise.all([
    db.select({ booking: bookings, customerName: customers.name, customerPhone: customers.phone }).from(bookings)
      .innerJoin(customers, eq(customers.id, bookings.customerId)).where(inArray(bookings.id, ids)),
    db.select({ item: bookingItems, productName: products.name }).from(bookingItems)
      .innerJoin(products, eq(products.id, bookingItems.productId)).where(inArray(bookingItems.bookingId, ids)),
    db.select({ animal: animals, bookingId: bookingItems.bookingId, tag: slaughterhouseRecords.tagNumber }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .leftJoin(slaughterhouseRecords, and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt)))
      .where(and(inArray(bookingItems.bookingId, ids), ne(animals.status, 'cancelled'))).orderBy(asc(animals.id)),
    db.select().from(payments).where(inArray(payments.bookingId, ids)),
    noticesFor(db, ids),
    photosFor(db, ids),
    chargesFor(db, ids),
  ]);
  const books = heads.map(({ booking, customerName, customerPhone }) => {
    const lines = items.filter((i) => i.item.bookingId === booking.id);
    const own = herd.filter((h) => h.bookingId === booking.id).map(({ animal, tag }) => {
      const { item, productName } = lines.find((l) => l.item.id === animal.bookingItemId);
      return { ...animal, tag, productId: item.productId, productName, quantity: item.quantity, size: sizeOf(animal.route, item.kilos), kilos: item.kilos, service: item.service };
    });
    const summary = summarize({
      status: booking.status, items: lines.map((l) => l.item), animals: own, payments: paid.filter((p) => p.bookingId === booking.id),
      charges: charges.filter((c) => c.bookingId === booking.id), discountCentavos: booking.discountCentavos,
    });
    const open = own.filter((a) => a.status !== 'collected');
    return {
      ...booking, customerName, customerPhone, summary,
      charges: charges.filter((c) => c.bookingId === booking.id),
      animals: own,
      readyCount: own.filter((a) => a.status === 'ready_for_pickup').length,
      openCount: open.length,
      late: open.length > 0 && booking.pickupAt < now,
      dueToday: booking.pickupAt >= start && booking.pickupAt < end,
      notices: notices.filter((n) => n.bookingId === booking.id),
    };
  }).sort((a, b) => a.pickupAt - b.pickupAt)
    .filter((b) => matches(b, q) && inTimeRange(b.pickupAt, { after, before }) && (!productId || b.animals.some((a) => a.productId === productId)));

  return {
    today,
    day,
    books, // every booking shown, soonest pickup first, for the printed list
    ready: books.filter((b) => b.readyCount > 0),
    waiting: books.filter((b) => b.readyCount === 0 && b.openCount > 0),
    collected: handed.filter((h) => books.some((b) => b.id === h.bookingId)).map((h) => {
      const book = books.find((b) => b.id === h.bookingId);
      const animal = book.animals.find((a) => a.id === h.entry.animalId);
      if (productId && animal.productId !== productId) return null;
      const photo = photos.filter((p) => p.bookingId === book.id && p.animalIds.includes(animal.id)).at(-1) ?? null; // the latest
      return { ...h.entry, by: h.by, booking: { id: book.id, number: book.number, customerName: book.customerName }, animal, photo };
    }).filter(Boolean),
  };
}

/** Numbers for the Today page: bookings with animals ready to hand over, and animals collected today. */
export async function pickupCounts(db) {
  const { ready, waiting, collected } = await pickupQueue(db);
  return { ready: ready.length, late: [...ready, ...waiting].filter((b) => b.late).length, collected: collected.length };
}
