import { and, asc, count, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { sizeOf, statusLabels } from '../../lib/animals.js';
import { formatDuration, formatTime } from '../../lib/manila.js';
import {
  animals, bookingItems, bookings, cookingRunItems, cookingRuns, cookingSlots, customers, products, slaughterhouseRecords, users,
} from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const starter = alias(users, 'starter');
const finisher = alias(users, 'finisher');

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
    const [slot] = await tx.select().from(cookingSlots).where(eq(cookingSlots.id, id)).for('update');
    if (!slot) throw new UserError('That slot no longer exists.');
    if (!active && await openRun(tx, id)) throw new UserError(`${slot.name} has animals in it. Finish or empty it first.`);
    const [after] = await tx.update(cookingSlots).set({ active }).where(eq(cookingSlots.id, id)).returning();
    await audit(tx, { actor, action: active ? 'activate' : 'deactivate', module: 'cooking_slots', recordId: id, after });
  });
}

// ---- Runs ----

const openRun = async (tx, slotId) => (await tx.select().from(cookingRuns)
  .where(and(eq(cookingRuns.slotId, slotId), isNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt))))[0] ?? null;

/** The animals still in a run, locked for changing. */
const itemsOf = (tx, runId) => tx.select({ item: cookingRunItems, animal: animals }).from(cookingRunItems)
  .innerJoin(animals, eq(animals.id, cookingRunItems.animalId))
  .where(and(eq(cookingRunItems.runId, runId), isNull(cookingRunItems.removedAt)))
  .for('update', { of: animals });

/** Lock a slot so two people changing it at the same moment take turns. */
async function lockSlot(tx, slotId) {
  const [slot] = await tx.select().from(cookingSlots).where(eq(cookingSlots.id, slotId)).for('update');
  if (!slot) throw new UserError('That slot no longer exists.');
  return slot;
}

/** A time typed by staff for something that already happened today, or now. */
function checkTime(at, { after } = {}) {
  const when = at ?? new Date();
  if (when.getTime() > Date.now() + 5 * 60_000) throw new UserError('That time is in the future.');
  if (after && when < after) throw new UserError(`That is before cooking started at ${formatTime(after)}.`);
  return when;
}

/**
 * Put prepared animals in a slot that is not cooking, up to what it holds.
 * The first animal opens a run; more can be added until cooking starts.
 */
export async function loadSlot(db, actor, { slotId, animalIds }) {
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick at least one animal.');
  return uniqueOr('One of those animals was just put in a slot by someone else. Refresh the page.', () => db.transaction(async (tx) => {
    const slot = await lockSlot(tx, slotId);
    if (!slot.active) throw new UserError(`${slot.name} is not in use. Pick another slot.`);
    let run = await openRun(tx, slot.id);
    if (run?.startedAt) throw new UserError(`${slot.name} is already cooking. Wait until it is finished, or pick a free slot.`);
    const inside = run ? (await itemsOf(tx, run.id)).length : 0;
    if (inside + ids.length > slot.capacity) {
      const room = slot.capacity - inside;
      throw new UserError(`${slot.name} holds ${slot.capacity}. ${room > 0 ? `There is room for ${room} more.` : 'It is full.'}`);
    }
    const rows = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(inArray(animals.id, ids)).for('update', { of: animals });
    if (rows.length !== ids.length) throw new UserError('One of those animals no longer exists.');
    for (const r of rows) {
      if (r.bookingStatus === 'cancelled') throw new UserError(`${r.animal.code} is on a cancelled booking.`);
      if (r.animal.status !== 'prepared') {
        throw new UserError(`${r.animal.code} is ${statusLabels[r.animal.status].toLowerCase()}. Only prepared animals can go in a slot.`);
      }
    }
    if (!run) [run] = await tx.insert(cookingRuns).values({ slotId: slot.id, createdBy: actor.id }).returning();
    for (const { animal } of rows) {
      await tx.insert(cookingRunItems).values({ runId: run.id, animalId: animal.id, addedBy: actor.id });
      await setStatus(tx, actor, animal, 'scheduled', `Put in ${slot.name}`);
    }
    await audit(tx, { actor, action: 'load', module: 'cooking', recordId: run.id, after: { slotId: slot.id, animalIds: ids } });
    return { count: rows.length, slot: slot.name };
  }));
}

/** Take an animal back out of a slot before cooking starts. An emptied slot is free again. */
export async function unload(db, actor, animalId) {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ item: cookingRunItems, run: cookingRuns }).from(cookingRunItems)
      .innerJoin(cookingRuns, eq(cookingRuns.id, cookingRunItems.runId))
      .where(and(eq(cookingRunItems.animalId, animalId), isNull(cookingRunItems.removedAt), isNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt)));
    if (!found) throw new UserError('That animal is not waiting in a slot.');
    const slot = await lockSlot(tx, found.run.slotId);
    const items = await itemsOf(tx, found.run.id);
    const mine = items.find((i) => i.animal.id === animalId);
    const [run] = await tx.select().from(cookingRuns).where(eq(cookingRuns.id, found.run.id));
    if (run.startedAt) throw new UserError(`${slot.name} is already cooking, so ${mine.animal.code} cannot be taken out. Undo the start first.`);
    await tx.update(cookingRunItems).set({ removedAt: new Date() }).where(eq(cookingRunItems.id, mine.item.id));
    await setStatus(tx, actor, mine.animal, 'prepared', `Taken out of ${slot.name}`);
    if (items.length === 1) await tx.update(cookingRuns).set({ voidedAt: new Date() }).where(eq(cookingRuns.id, run.id));
    await audit(tx, { actor, action: 'unload', module: 'cooking', recordId: run.id, after: { animalId } });
  });
}

/** Start cooking everything in a slot. From now on nothing more can be put in until it is finished. */
export async function startCooking(db, actor, { slotId, at }) {
  const when = checkTime(at);
  return db.transaction(async (tx) => {
    const slot = await lockSlot(tx, slotId);
    const run = await openRun(tx, slot.id);
    if (!run) throw new UserError(`${slot.name} is empty. Put animals in it first.`);
    if (run.startedAt) throw new UserError(`${slot.name} is already cooking. Refresh the page.`);
    const items = await itemsOf(tx, run.id);
    await tx.update(cookingRuns).set({ startedAt: when, startedBy: actor.id }).where(eq(cookingRuns.id, run.id));
    for (const { animal } of items) await setStatus(tx, actor, animal, 'cooking', `${slot.name}, started ${formatTime(when)}`);
    await audit(tx, { actor, action: 'start', module: 'cooking', recordId: run.id, after: { startedAt: when } });
    return { count: items.length };
  });
}

/** Take back a start tapped by mistake. The animals wait in the slot again. */
export async function undoStart(db, actor, slotId) {
  await db.transaction(async (tx) => {
    const slot = await lockSlot(tx, slotId);
    const run = await openRun(tx, slot.id);
    if (!run?.startedAt) throw new UserError(`${slot.name} is not cooking.`);
    const items = await itemsOf(tx, run.id);
    await tx.update(cookingRuns).set({ startedAt: null, startedBy: null }).where(eq(cookingRuns.id, run.id));
    for (const { animal } of items) await setStatus(tx, actor, animal, 'scheduled', 'Undo: cooking started');
    await audit(tx, { actor, action: 'undo_start', module: 'cooking', recordId: run.id, before: { startedAt: run.startedAt } });
  });
}

/** Finish cooking a slot. Its animals are cooked, the time is kept, and the slot is free for the next ones. */
export async function finishCooking(db, actor, { slotId, at, notes }) {
  return db.transaction(async (tx) => {
    const slot = await lockSlot(tx, slotId);
    const run = await openRun(tx, slot.id);
    if (!run?.startedAt) throw new UserError(`${slot.name} is not cooking.`);
    const when = checkTime(at, { after: run.startedAt });
    const items = await itemsOf(tx, run.id);
    await tx.update(cookingRuns).set({ finishedAt: when, finishedBy: actor.id, notes: notes?.trim() || null }).where(eq(cookingRuns.id, run.id));
    const took = formatDuration(when - run.startedAt);
    for (const { animal } of items) await setStatus(tx, actor, animal, 'cooked', [`${slot.name}, cooked in ${took}`, notes?.trim()].filter(Boolean).join('. '));
    await audit(tx, { actor, action: 'finish', module: 'cooking', recordId: run.id, after: { finishedAt: when, notes } });
    return { count: items.length, took };
  });
}

/** Take animals out of slots when their booking is cancelled. Runs inside the caller's transaction. */
export async function leaveSlots(tx, animalIds) {
  if (!animalIds.length) return;
  const items = await tx.select({ id: cookingRunItems.id, runId: cookingRunItems.runId }).from(cookingRunItems)
    .innerJoin(cookingRuns, eq(cookingRuns.id, cookingRunItems.runId))
    .where(and(inArray(cookingRunItems.animalId, animalIds), isNull(cookingRunItems.removedAt), isNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt)));
  if (!items.length) return;
  await tx.update(cookingRunItems).set({ removedAt: new Date() }).where(inArray(cookingRunItems.id, items.map((i) => i.id)));
  for (const runId of new Set(items.map((i) => i.runId))) {
    const [left] = await tx.select({ n: count() }).from(cookingRunItems).where(and(eq(cookingRunItems.runId, runId), isNull(cookingRunItems.removedAt)));
    if (!left.n) await tx.update(cookingRuns).set({ voidedAt: new Date() }).where(eq(cookingRuns.id, runId));
  }
}

// ---- Views ----

const itemColumns = {
  runId: cookingRunItems.runId, animalId: animals.id, code: animals.code, status: animals.status, route: animals.route,
  unitNumber: animals.unitNumber, productName: products.name, cookingMinutes: products.cookingMinutes,
  kilos: bookingItems.kilos, quantity: bookingItems.quantity, service: bookingItems.service,
  bookingId: bookings.id, number: bookings.number, pickupAt: bookings.pickupAt, customerName: customers.name,
  tag: slaughterhouseRecords.tagNumber,
};
async function itemsFor(db, runIds) {
  if (!runIds.length) return [];
  const rows = await db.select(itemColumns).from(cookingRunItems)
    .innerJoin(animals, eq(animals.id, cookingRunItems.animalId))
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .leftJoin(slaughterhouseRecords, and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt)))
    .where(and(inArray(cookingRunItems.runId, runIds), isNull(cookingRunItems.removedAt)))
    .orderBy(asc(cookingRunItems.id));
  return rows.map((r) => ({ ...r, size: sizeOf(r.route, r.kilos) }));
}

/**
 * Every slot in use (and inactive ones still holding animals) with what is in it now:
 * free, loading (animals in, not started) or cooking (with when it started and the longest usual cooking time).
 */
export async function slotBoard(db) {
  const slots = await listSlots(db);
  const runs = await db.select({ run: cookingRuns, startedByName: starter.name }).from(cookingRuns)
    .leftJoin(starter, eq(starter.id, cookingRuns.startedBy))
    .where(and(isNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt)));
  const lastDone = await db.select({ slotId: cookingRuns.slotId, finishedAt: cookingRuns.finishedAt }).from(cookingRuns)
    .where(and(isNotNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt))).orderBy(desc(cookingRuns.finishedAt));
  const items = await itemsFor(db, runs.map((r) => r.run.id));
  return slots
    .map((slot) => {
      const open = runs.find((r) => r.run.slotId === slot.id);
      const inside = open ? items.filter((i) => i.runId === open.run.id) : [];
      const state = !open ? 'free' : open.run.startedAt ? 'cooking' : 'loading';
      return {
        ...slot,
        state,
        run: open ? { ...open.run, startedByName: open.startedByName } : null,
        items: inside,
        usualMinutes: inside.length ? Math.max(...inside.map((i) => i.cookingMinutes)) : null,
        lastFinishedAt: lastDone.find((d) => d.slotId === slot.id)?.finishedAt ?? null,
      };
    })
    .filter((s) => s.active || s.state !== 'free');
}

/** Finished runs, newest first, with their animals: for a slot's history, or every slot's. */
export async function cookingHistory(db, { slotId, limit = 30 } = {}) {
  const runs = await db.select({ run: cookingRuns, slotName: cookingSlots.name, startedByName: starter.name, finishedByName: finisher.name })
    .from(cookingRuns)
    .innerJoin(cookingSlots, eq(cookingSlots.id, cookingRuns.slotId))
    .leftJoin(starter, eq(starter.id, cookingRuns.startedBy))
    .leftJoin(finisher, eq(finisher.id, cookingRuns.finishedBy))
    .where(and(isNotNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt), slotId ? eq(cookingRuns.slotId, slotId) : undefined))
    .orderBy(desc(cookingRuns.finishedAt)).limit(limit);
  const items = await itemsFor(db, runs.map((r) => r.run.id));
  return runs.map((r) => ({
    ...r.run, slotName: r.slotName, startedByName: r.startedByName, finishedByName: r.finishedByName,
    took: formatDuration(r.run.finishedAt - r.run.startedAt),
    items: items.filter((i) => i.runId === r.run.id),
  }));
}

/** The cooking run of each animal (waiting, cooking or done), with its slot, for the booking page. */
export async function runsFor(db, animalIds) {
  if (!animalIds.length) return [];
  return db.select({ animalId: cookingRunItems.animalId, run: cookingRuns, slotName: cookingSlots.name }).from(cookingRunItems)
    .innerJoin(cookingRuns, eq(cookingRuns.id, cookingRunItems.runId))
    .innerJoin(cookingSlots, eq(cookingSlots.id, cookingRuns.slotId))
    .where(and(inArray(cookingRunItems.animalId, animalIds), isNull(cookingRunItems.removedAt), isNull(cookingRuns.voidedAt)));
}

/** Slots cooking, loading and free, for the tabs and the Today page. */
export async function cookingCounts(db) {
  const board = await slotBoard(db);
  const of = (state) => board.filter((s) => s.state === state && s.active).length;
  return { cooking: of('cooking'), loading: of('loading'), free: of('free') };
}
