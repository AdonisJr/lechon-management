import { and, asc, count, eq, gt, gte, inArray, isNull, lt, ne } from 'drizzle-orm';
import { sizeOf, statusLabels } from '../../lib/animals.js';
import { addDays, formatTime, manilaDay, manilaMoment } from '../../lib/manila.js';
import {
  animals, bookingItems, bookings, cookingSchedules, cookingSlots, customers, products, slaughterhouseRecords,
} from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const hours = (minutes) => (minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`);
const span = (start, end) => `${formatTime(start)} to ${formatTime(end)}`;

// ---- Slots (admin) ----

/** Slots in natural order, so Slot 2 comes before Slot 10. */
export const listSlots = async (db) => (await db.select().from(cookingSlots)).sort(byName);

export async function saveSlot(db, actor, { id, ...values }) {
  return uniqueOr('There is already a slot with that name.', () => db.transaction(async (tx) => {
    let before;
    if (id) {
      [before] = await tx.select().from(cookingSlots).where(eq(cookingSlots.id, id)).for('update');
      if (!before) throw new UserError('That slot no longer exists.');
    }
    const [after] = id
      ? await tx.update(cookingSlots).set(values).where(eq(cookingSlots.id, id)).returning()
      : await tx.insert(cookingSlots).values(values).returning();
    await audit(tx, { actor, action: id ? 'update' : 'create', module: 'cooking_slots', recordId: after.id, before, after });
    return after;
  }));
}

export async function setSlotActive(db, actor, id, active) {
  await db.transaction(async (tx) => {
    const [after] = await tx.update(cookingSlots).set({ active }).where(eq(cookingSlots.id, id)).returning();
    if (!after) throw new UserError('That slot no longer exists.');
    await audit(tx, { actor, action: active ? 'activate' : 'deactivate', module: 'cooking_slots', recordId: id, after });
  });
}

// ---- Capacity ----

/**
 * The most units cooking at any one moment between start and end, given schedules that overlap that period.
 * The busiest moment is always the start of the period or the start of one of the schedules.
 */
export function peakUse(schedules, start, end) {
  const moments = [start, ...schedules.map((s) => s.startAt).filter((t) => t > start && t < end)];
  let peak = 0;
  for (const t of moments) {
    const used = schedules.filter((s) => s.startAt <= t && t < s.endAt).reduce((sum, s) => sum + s.units, 0);
    peak = Math.max(peak, used);
  }
  return peak;
}

const overlapping = (db, { start, end, slotIds, exceptAnimalId }) => db.select({
  slotId: cookingSchedules.slotId, startAt: cookingSchedules.startAt, endAt: cookingSchedules.endAt, units: cookingSchedules.units,
}).from(cookingSchedules).where(and(
  isNull(cookingSchedules.voidedAt), lt(cookingSchedules.startAt, end), gt(cookingSchedules.endAt, start),
  slotIds ? inArray(cookingSchedules.slotId, slotIds) : undefined,
  exceptAnimalId ? ne(cookingSchedules.animalId, exceptAnimalId) : undefined,
));

/** Every active slot with how full it gets between start and end, and whether `units` more would fit. */
export async function slotFits(db, { start, end, units = 1, exceptAnimalId }) {
  const slots = (await listSlots(db)).filter((s) => s.active);
  const rows = await overlapping(db, { start, end, exceptAnimalId });
  return slots.map((slot) => {
    const used = peakUse(rows.filter((r) => r.slotId === slot.id), start, end);
    return { id: slot.id, name: slot.name, size: slot.size, capacity: slot.capacity, used, fits: used + units <= slot.capacity };
  });
}

// ---- Scheduling ----

/**
 * Put a prepared animal in a slot from a start time, for the product's cooking time unless another is given.
 * Refused when the slot would be over capacity at any moment. Finishing after pickup, or a large pig
 * in a small slot, asks to confirm.
 */
export async function scheduleAnimal(db, actor, { animalId, slotId, day, time, minutes, force = false }) {
  const start = manilaMoment(day, time);
  if (Number.isNaN(start.getTime())) throw new UserError('Pick the start date and time.');
  return uniqueOr('That animal was just scheduled by someone else. Refresh the page.', () => db.transaction(async (tx) => {
    // Locking the slot makes two people scheduling into it at the same moment take turns.
    const [slot] = await tx.select().from(cookingSlots).where(eq(cookingSlots.id, slotId)).for('update');
    if (!slot || !slot.active) throw new UserError('That slot is not in use. Pick another.');
    const [r] = await tx.select({
      animal: animals, bookingStatus: bookings.status, pickupAt: bookings.pickupAt, kilos: bookingItems.kilos,
      cookingMinutes: products.cookingMinutes,
    }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .innerJoin(products, eq(products.id, bookingItems.productId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!r) throw new UserError('That animal no longer exists.');
    const { animal } = r;
    if (r.bookingStatus === 'cancelled') throw new UserError(`${animal.code} is on a cancelled booking.`);
    if (animal.status !== 'prepared') {
      throw new UserError(`${animal.code} is ${statusLabels[animal.status].toLowerCase()}. Only prepared animals can be scheduled.`);
    }
    const length = minutes || r.cookingMinutes;
    const end = new Date(start.getTime() + length * 60_000);
    const units = 1;

    const used = peakUse(await overlapping(tx, { start, end, slotIds: [slot.id] }), start, end);
    if (used + units > slot.capacity) {
      throw new UserError(`${slot.name} is full at some point from ${span(start, end)} (${used} of ${slot.capacity}). Pick another slot or time.`);
    }
    const warnings = [];
    if (end > r.pickupAt) warnings.push(`${animal.code} would finish at ${formatTime(end)}, after the ${formatTime(r.pickupAt)} pickup${manilaDay(end) === manilaDay(r.pickupAt) ? '' : ' (another day)'}.`);
    if (slot.size === 'small' && sizeOf(animal.route, r.kilos) === 'Large') warnings.push(`${slot.name} is marked small and this is a large pig.`);
    if (warnings.length && !force) throw new UserError(warnings.join(' '), { confirm: 'Schedule anyway' });

    const [row] = await tx.insert(cookingSchedules).values({ animalId, slotId: slot.id, startAt: start, endAt: end, units, createdBy: actor.id }).returning();
    const note = [`${slot.name}, ${span(start, end)}`, length !== r.cookingMinutes ? `cooking time ${hours(length)} instead of ${hours(r.cookingMinutes)}` : null]
      .filter(Boolean).join('; ');
    await setStatus(tx, actor, animal, 'scheduled', note);
    await audit(tx, { actor, action: 'schedule', module: 'cooking_schedule', recordId: row.id, after: row });
    return row;
  }));
}

/** Take an animal off the schedule, such as one put in the wrong slot. It goes back to prepared. */
export async function unschedule(db, actor, animalId) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!r) throw new UserError('That animal no longer exists.');
    if (r.bookingStatus === 'cancelled') throw new UserError(`${r.animal.code} is on a cancelled booking.`);
    if (r.animal.status !== 'scheduled') throw new UserError(`${r.animal.code} is not waiting in a slot, so it cannot be taken off the schedule.`);
    const [before] = await tx.update(cookingSchedules).set({ voidedAt: new Date() })
      .where(and(eq(cookingSchedules.animalId, animalId), isNull(cookingSchedules.voidedAt))).returning();
    await setStatus(tx, actor, r.animal, 'prepared', 'Taken off the schedule');
    await audit(tx, { actor, action: 'unschedule', module: 'cooking_schedule', recordId: before?.id, before });
  });
}

/** Free the slots of animals whose booking is cancelled. Runs inside the caller's transaction. */
export async function voidSchedules(tx, animalIds) {
  if (!animalIds.length) return;
  await tx.update(cookingSchedules).set({ voidedAt: new Date() })
    .where(and(inArray(cookingSchedules.animalId, animalIds), isNull(cookingSchedules.voidedAt)));
}

// ---- Views ----

const entryColumns = {
  schedule: cookingSchedules, code: animals.code, status: animals.status, route: animals.route, unitNumber: animals.unitNumber,
  productName: products.name, kilos: bookingItems.kilos, quantity: bookingItems.quantity, service: bookingItems.service,
  bookingId: bookings.id, number: bookings.number, pickupAt: bookings.pickupAt, customerName: customers.name,
  tag: slaughterhouseRecords.tagNumber,
};
const withAnimal = (q) => q
  .innerJoin(animals, eq(animals.id, cookingSchedules.animalId))
  .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
  .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
  .innerJoin(customers, eq(customers.id, bookings.customerId))
  .innerJoin(products, eq(products.id, bookingItems.productId))
  .leftJoin(slaughterhouseRecords, and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt)));

/** One day of the schedule: every slot (active ones, plus inactive ones with work that day) and what cooks in it. */
export async function daySchedule(db, day) {
  const from = manilaMoment(day, '00:00');
  const to = manilaMoment(addDays(day, 1), '00:00');
  const [slots, rows] = await Promise.all([
    listSlots(db),
    withAnimal(db.select(entryColumns).from(cookingSchedules))
      .where(and(isNull(cookingSchedules.voidedAt), lt(cookingSchedules.startAt, to), gt(cookingSchedules.endAt, from)))
      .orderBy(asc(cookingSchedules.startAt)),
  ]);
  const entries = rows.map((r) => ({ ...r, size: sizeOf(r.route, r.kilos) }));
  return {
    from,
    to,
    slots: slots
      .map((slot) => ({ ...slot, entries: entries.filter((e) => e.schedule.slotId === slot.id) }))
      .filter((s) => s.active || s.entries.length),
  };
}

/** The open schedule of each animal, with its slot name, for the booking page. */
export async function schedulesFor(db, animalIds) {
  if (!animalIds.length) return [];
  return db.select({ schedule: cookingSchedules, slotName: cookingSlots.name }).from(cookingSchedules)
    .innerJoin(cookingSlots, eq(cookingSlots.id, cookingSchedules.slotId))
    .where(and(inArray(cookingSchedules.animalId, animalIds), isNull(cookingSchedules.voidedAt)));
}

/** How many animals start cooking today, for the Today page. */
export async function cookingToday(db) {
  const today = manilaDay();
  const [row] = await db.select({ n: count() }).from(cookingSchedules).where(and(
    isNull(cookingSchedules.voidedAt),
    gte(cookingSchedules.startAt, manilaMoment(today, '00:00')), lt(cookingSchedules.startAt, manilaMoment(addDays(today, 1), '00:00')),
  ));
  return row.n;
}
