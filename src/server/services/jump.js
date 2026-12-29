import { eq } from 'drizzle-orm';
import { atSlaughterhouse, jumpTargets, statusLabels } from '../../lib/animals.js';
import { animals, bookingItems, bookings } from '../db/schema.js';
import { UserError } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';
import { prepStep } from './preparation.js';
import { advance } from './slaughterhouse.js';

const rank = { retrieved: 1, in_storage: 1, prepared: 2, ready_for_pickup: 3 };
const lower = (status) => statusLabels[status].toLowerCase();

/**
 * Inside the caller's transaction: move one animal ahead to `to` (see jumpTargets), through every step before it,
 * each recorded with `note`. A slaughterhouse animal not delivered yet is delivered (with the tag, if given, at
 * slaughterhouseId or the only active one) and retrieved; preparation is marked done; ready for pickup without
 * cooking records it as cooked first.
 */
export async function stepAhead(tx, actor, animalId, to, { tagNumber, slaughterhouseId, note } = {}) {
  const current = async () => (await tx.select().from(animals).where(eq(animals.id, animalId)))[0];
  let animal = await current();
  if (!animal) throw new UserError('That animal no longer exists.');
  if (!jumpTargets(animal).some((t) => t.to === to)) {
    throw new UserError(`${animal.code} is ${lower(animal.status)}, so it cannot be moved to ${lower(to)}. Refresh the page.`);
  }
  if (animal.status === 'awaiting_delivery' && animal.route === 'slaughterhouse') {
    await advance(tx, actor, { animalIds: [animal.id], to: 'delivered', slaughterhouseId, tagNumber, remarks: note });
    await advance(tx, actor, { animalIds: [animal.id], to: 'retrieved', remarks: note });
  } else if (atSlaughterhouse.includes(animal.status)) {
    await advance(tx, actor, { animalIds: [animal.id], to: 'retrieved', tagNumber, remarks: note });
  } else if (animal.status === 'awaiting_delivery') {
    await advance(tx, actor, { animalIds: [animal.id], to: 'in_storage', remarks: note });
  }
  if (rank[to] >= 2) {
    animal = await current();
    if (animal.status !== 'prepared' && animal.status !== 'cooked') await prepStep(tx, actor, { animalIds: [animal.id], to: 'prepared', notes: note });
  }
  if (to === 'ready_for_pickup') {
    animal = await current();
    if (animal.status === 'prepared') {
      await setStatus(tx, actor, animal, 'cooked', ['No cooking recorded', note].filter(Boolean).join('. '));
      animal = { ...animal, status: 'cooked' };
    }
    await setStatus(tx, actor, animal, 'ready_for_pickup', note);
  }
}

/** From the booking page: move one animal ahead by hand, such as one already prepared before anyone recorded it. */
export async function moveAhead(db, actor, { animalId, to, tagNumber, slaughterhouseId, notes }) {
  const note = ['Moved ahead from the booking', notes?.trim()].filter(Boolean).join('. ');
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ code: animals.code, from: animals.status, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!row) throw new UserError('That animal no longer exists.');
    if (row.bookingStatus === 'cancelled') throw new UserError(`${row.code} is on a cancelled booking.`);
    await stepAhead(tx, actor, animalId, to, { tagNumber, slaughterhouseId, note });
    await audit(tx, { actor, action: 'move_ahead', module: 'bookings', recordId: animalId, before: { status: row.from }, after: { status: to, tagNumber } });
    return { code: row.code, to };
  });
}
