import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { sizeOf, statusLabels } from '../../lib/animals.js';
import { formatDuration, formatTime } from '../../lib/manila.js';
import { cookingSteps } from '../../lib/trace.js';
import {
  animals, bookingItems, bookings, cookingRunItems, cookingRuns, cookingSlots, customers, products, slaughterhouseRecords, users,
} from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const starter = alias(users, 'starter');
const finisher = alias(users, 'finisher');
const mover = alias(users, 'mover');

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

/** Still in the slot: not taken out, not moved, not done. */
const inSlot = () => and(isNull(cookingRunItems.removedAt), isNull(cookingRunItems.movedAt), isNull(cookingRunItems.finishedAt));

/** The animals still in a run, locked for changing. */
const itemsOf = (tx, runId) => tx.select({ item: cookingRunItems, animal: animals }).from(cookingRunItems)
  .innerJoin(animals, eq(animals.id, cookingRunItems.animalId))
  .where(and(eq(cookingRunItems.runId, runId), inSlot()))
  .for('update', { of: animals });

/** Lock slots so two people changing them at the same moment take turns. Several are locked in id order. */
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

/** Note something in an animal's history without changing its status. */
const note = (tx, actor, animal, remarks) => setStatus(tx, actor, animal, animal.status, remarks);

/** Close a run once its last animal has left: a run that never started is voided, one that started is finished. */
async function closeIfEmpty(tx, actor, run, when = new Date()) {
  const [left] = await tx.select({ n: count() }).from(cookingRunItems).where(and(eq(cookingRunItems.runId, run.id), inSlot()));
  if (left.n) return false;
  if (run.startedAt) await tx.update(cookingRuns).set({ finishedAt: when < run.startedAt ? run.startedAt : when, finishedBy: actor.id }).where(eq(cookingRuns.id, run.id));
  else await tx.update(cookingRuns).set({ voidedAt: new Date() }).where(eq(cookingRuns.id, run.id));
  return true;
}

/** Where an animal is now, with its run and slot, locked. */
async function placeOf(tx, animalId) {
  const [found] = await tx.select({ item: cookingRunItems, run: cookingRuns, animal: animals }).from(cookingRunItems)
    .innerJoin(cookingRuns, eq(cookingRuns.id, cookingRunItems.runId))
    .innerJoin(animals, eq(animals.id, cookingRunItems.animalId))
    .where(and(eq(cookingRunItems.animalId, animalId), inSlot(), isNull(cookingRuns.voidedAt)))
    .for('update', { of: animals });
  return found ?? null;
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
    const found = await placeOf(tx, animalId);
    if (!found) throw new UserError('That animal is not in a slot.');
    const slot = await lockSlot(tx, found.run.slotId);
    const [run] = await tx.select().from(cookingRuns).where(eq(cookingRuns.id, found.run.id));
    if (run.startedAt) throw new UserError(`${found.animal.code} is already cooking. Mark it done, or move it to another slot.`);
    await tx.update(cookingRunItems).set({ removedAt: new Date() }).where(eq(cookingRunItems.id, found.item.id));
    const back = (await cookedBefore(tx, animalId)) ? 'cooked' : 'prepared';
    await setStatus(tx, actor, found.animal, back, `Taken out of ${slot.name}`);
    await closeIfEmpty(tx, actor, run);
    await audit(tx, { actor, action: 'unload', module: 'cooking', recordId: run.id, after: { animalId } });
  });
}

/** Start cooking everything in a slot. From now on nothing new goes in until it is finished. */
export async function startCooking(db, actor, { slotId, at }) {
  const when = checkTime(at);
  return db.transaction(async (tx) => {
    const slot = await lockSlot(tx, slotId);
    const run = await openRun(tx, slot.id);
    if (!run) throw new UserError(`${slot.name} is empty. Put animals in it first.`);
    if (run.startedAt) throw new UserError(`${slot.name} is already cooking. Refresh the page.`);
    const items = await itemsOf(tx, run.id);
    await tx.update(cookingRuns).set({ startedAt: when, startedBy: actor.id }).where(eq(cookingRuns.id, run.id));
    await tx.update(cookingRunItems).set({ startedAt: when }).where(and(eq(cookingRunItems.runId, run.id), inSlot()));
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
    const all = await tx.select().from(cookingRunItems).where(and(eq(cookingRunItems.runId, run.id), isNull(cookingRunItems.removedAt)));
    if (all.some((i) => i.finishedAt || i.movedAt || i.startedAt?.getTime() !== run.startedAt.getTime())) {
      throw new UserError(`Some animals in ${slot.name} are already done, were moved, or came in already cooking, so the start cannot be undone.`);
    }
    const items = await itemsOf(tx, run.id);
    await tx.update(cookingRuns).set({ startedAt: null, startedBy: null }).where(eq(cookingRuns.id, run.id));
    await tx.update(cookingRunItems).set({ startedAt: null }).where(and(eq(cookingRunItems.runId, run.id), inSlot()));
    for (const { animal } of items) await setStatus(tx, actor, animal, 'scheduled', 'Undo: cooking started');
    await audit(tx, { actor, action: 'undo_start', module: 'cooking', recordId: run.id, before: { startedAt: run.startedAt } });
  });
}

/** Mark animals cooked and out of their slot, and so ready for pickup. Runs inside the caller's transaction. */
async function markDone(tx, actor, slot, rows, when, notes) {
  for (const { item, animal } of rows) {
    await tx.update(cookingRunItems).set({ finishedAt: when, finishedBy: actor.id }).where(eq(cookingRunItems.id, item.id));
    const took = formatDuration(when - item.startedAt);
    await setStatus(tx, actor, animal, 'cooked', [`${slot.name}, cooked in ${took}`, notes?.trim()].filter(Boolean).join('. '));
    await setStatus(tx, actor, { ...animal, status: 'cooked' }, 'ready_for_pickup', 'Ready for pickup');
  }
}

/** Take one animal out as cooked, such as a belly done before the pig beside it. The others keep cooking. */
export async function finishAnimal(db, actor, { animalId, at, notes }) {
  return db.transaction(async (tx) => {
    const found = await placeOf(tx, animalId);
    if (!found) throw new UserError('That animal is not in a slot.');
    const slot = await lockSlot(tx, found.run.slotId);
    const [run] = await tx.select().from(cookingRuns).where(eq(cookingRuns.id, found.run.id));
    if (!run.startedAt) throw new UserError(`${slot.name} has not started cooking yet.`);
    const when = checkTime(at, { after: found.item.startedAt });
    await markDone(tx, actor, slot, [found], when, notes);
    const freed = await closeIfEmpty(tx, actor, run, when);
    await audit(tx, { actor, action: 'finish_animal', module: 'cooking', recordId: run.id, after: { animalId, finishedAt: when } });
    return { took: formatDuration(when - found.item.startedAt), freed, slot: slot.name };
  });
}

/** Finish cooking a slot. Every animal still in it is cooked, the times are kept, and the slot is free for the next ones. */
export async function finishCooking(db, actor, { slotId, at, notes }) {
  return db.transaction(async (tx) => {
    const slot = await lockSlot(tx, slotId);
    const run = await openRun(tx, slot.id);
    if (!run?.startedAt) throw new UserError(`${slot.name} is not cooking.`);
    const items = await itemsOf(tx, run.id);
    const when = checkTime(at, { after: items.reduce((latest, i) => (i.item.startedAt > latest ? i.item.startedAt : latest), run.startedAt) });
    await markDone(tx, actor, slot, items, when, notes);
    await tx.update(cookingRuns).set({ finishedAt: when, finishedBy: actor.id, notes: notes?.trim() || null }).where(eq(cookingRuns.id, run.id));
    await audit(tx, { actor, action: 'finish', module: 'cooking', recordId: run.id, after: { finishedAt: when, notes } });
    return { count: items.length, took: formatDuration(when - run.startedAt) };
  });
}

/**
 * Move an animal to another slot. One waiting to start goes to a free slot or one still loading; one cooking goes
 * to a free slot (which starts cooking from now) or one already cooking, and keeps its own cooking time.
 */
export async function moveAnimal(db, actor, { animalId, toSlotId }) {
  return uniqueOr('That animal was just moved by someone else. Refresh the page.', () => db.transaction(async (tx) => {
    const found = await placeOf(tx, animalId);
    if (!found) throw new UserError('That animal is not in a slot.');
    if (found.run.slotId === toSlotId) throw new UserError('It is already in that slot.');
    const [first, second] = [found.run.slotId, toSlotId].sort((a, b) => a - b);
    const locked = [await lockSlot(tx, first), await lockSlot(tx, second)];
    const from = locked.find((s) => s.id === found.run.slotId);
    const to = locked.find((s) => s.id === toSlotId);
    if (!to.active) throw new UserError(`${to.name} is not in use. Pick another slot.`);
    const [run] = await tx.select().from(cookingRuns).where(eq(cookingRuns.id, found.run.id));
    const cooking = Boolean(run.startedAt);
    let target = await openRun(tx, to.id);
    if (target && cooking && !target.startedAt) throw new UserError(`${to.name} has animals waiting to start. Move ${found.animal.code} to a free slot or one that is cooking.`);
    if (target && !cooking && target.startedAt) throw new UserError(`${to.name} is already cooking. Move ${found.animal.code} to a free slot or one still loading.`);
    const inside = target ? (await itemsOf(tx, target.id)).length : 0;
    if (inside >= to.capacity) throw new UserError(`${to.name} is full (${to.capacity}).`);

    const when = new Date();
    if (!target) {
      [target] = await tx.insert(cookingRuns).values({
        slotId: to.id, createdBy: actor.id, ...(cooking ? { startedAt: when, startedBy: actor.id } : {}),
      }).returning();
    }
    await tx.update(cookingRunItems).set({ movedAt: when, movedToRunId: target.id, movedBy: actor.id }).where(eq(cookingRunItems.id, found.item.id));
    await tx.insert(cookingRunItems).values({ runId: target.id, animalId, addedBy: actor.id, startedAt: found.item.startedAt });
    await note(tx, actor, found.animal, `Moved from ${from.name} to ${to.name}${cooking ? ' while cooking' : ''}`);
    await closeIfEmpty(tx, actor, run, when);
    await audit(tx, { actor, action: 'move', module: 'cooking', recordId: target.id, before: { slotId: from.id }, after: { slotId: to.id, animalId } });
    return { from: from.name, to: to.name };
  }));
}

/** Statuses of an animal that has come out of a slot cooked. */
const outCooked = ['cooked', 'ready_for_pickup'];

/** Has this animal already been cooked once? Then taking it out of a slot sends it back to cooked, not prepared. */
async function cookedBefore(tx, animalId) {
  const [row] = await tx.select({ n: count() }).from(cookingRunItems)
    .where(and(eq(cookingRunItems.animalId, animalId), isNotNull(cookingRunItems.finishedAt)));
  return row.n > 0;
}

/**
 * Put a cooked animal back to cook more, when checking shows it is not done enough.
 * A free slot starts cooking it now; a slot still loading takes it to start with the others; a cooking slot takes it in now.
 */
export async function cookAgain(db, actor, { animalId, toSlotId }) {
  return uniqueOr('That animal was just put in a slot by someone else. Refresh the page.', () => db.transaction(async (tx) => {
    const slot = await lockSlot(tx, toSlotId);
    if (!slot.active) throw new UserError(`${slot.name} is not in use. Pick another slot.`);
    const [row] = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!row) throw new UserError('That animal no longer exists.');
    if (row.bookingStatus === 'cancelled') throw new UserError(`${row.animal.code} is on a cancelled booking.`);
    if (!outCooked.includes(row.animal.status)) {
      throw new UserError(`${row.animal.code} is ${statusLabels[row.animal.status].toLowerCase()}. Only cooked animals can be cooked again.`);
    }
    let run = await openRun(tx, slot.id);
    const inside = run ? (await itemsOf(tx, run.id)).length : 0;
    if (inside >= slot.capacity) throw new UserError(`${slot.name} is full (${slot.capacity}).`);
    const when = new Date();
    if (!run) [run] = await tx.insert(cookingRuns).values({ slotId: slot.id, createdBy: actor.id, startedAt: when, startedBy: actor.id }).returning();
    const now = Boolean(run.startedAt);
    await tx.insert(cookingRunItems).values({ runId: run.id, animalId, addedBy: actor.id, startedAt: now ? when : null });
    if (now) await setStatus(tx, actor, row.animal, 'cooking', `Cooking again in ${slot.name}, started ${formatTime(when)}`);
    else await setStatus(tx, actor, row.animal, 'scheduled', `Back in ${slot.name} to cook again`);
    await audit(tx, { actor, action: 'cook_again', module: 'cooking', recordId: run.id, after: { slotId: slot.id, animalId } });
    return { slot: slot.name, started: now };
  }));
}

/** Cooked animals that are packed and ready for the customer. */
export async function markReady(db, actor, animalIds) {
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick at least one animal.');
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(animals).where(inArray(animals.id, ids)).for('update');
    if (rows.length !== ids.length) throw new UserError('One of those animals no longer exists.');
    for (const animal of rows) {
      if (animal.status !== 'cooked') throw new UserError(`${animal.code} is ${statusLabels[animal.status].toLowerCase()}. Only cooked animals can be made ready.`);
    }
    for (const animal of rows) await setStatus(tx, actor, animal, 'ready_for_pickup', 'Ready for pickup');
    await audit(tx, { actor, action: 'ready', module: 'cooking', recordId: ids[0], after: { animalIds: ids } });
    return { count: rows.length };
  });
}

/** Take back "ready for pickup" tapped by mistake. */
export async function undoReady(db, actor, animalId) {
  await db.transaction(async (tx) => {
    const [animal] = await tx.select().from(animals).where(eq(animals.id, animalId)).for('update');
    if (!animal) throw new UserError('That animal no longer exists.');
    if (animal.status !== 'ready_for_pickup') throw new UserError(`${animal.code} is not marked ready for pickup.`);
    await setStatus(tx, actor, animal, 'cooked', 'Undo: ready for pickup');
    await audit(tx, { actor, action: 'undo_ready', module: 'cooking', recordId: animalId });
  });
}

/** Take animals out of slots when their booking is cancelled. Runs inside the caller's transaction. */
export async function leaveSlots(tx, actor, animalIds) {
  if (!animalIds.length) return;
  const items = await tx.select({ id: cookingRunItems.id, runId: cookingRunItems.runId }).from(cookingRunItems)
    .innerJoin(cookingRuns, eq(cookingRuns.id, cookingRunItems.runId))
    .where(and(inArray(cookingRunItems.animalId, animalIds), inSlot(), isNull(cookingRuns.voidedAt)));
  if (!items.length) return;
  await tx.update(cookingRunItems).set({ removedAt: new Date() }).where(inArray(cookingRunItems.id, items.map((i) => i.id)));
  for (const runId of new Set(items.map((i) => i.runId))) {
    const [run] = await tx.select().from(cookingRuns).where(eq(cookingRuns.id, runId));
    await closeIfEmpty(tx, actor, run);
  }
}

// ---- Views ----

const fromRun = alias(cookingRuns, 'from_run');
const fromSlot = alias(cookingSlots, 'from_slot');
const toRun = alias(cookingRuns, 'to_run');
const toSlot = alias(cookingSlots, 'to_slot');

const itemColumns = {
  item: cookingRunItems, animalId: animals.id, code: animals.code, status: animals.status, route: animals.route,
  unitNumber: animals.unitNumber, productName: products.name, cookingMinutes: products.cookingMinutes,
  kilos: bookingItems.kilos, quantity: bookingItems.quantity, service: bookingItems.service,
  bookingId: bookings.id, number: bookings.number, pickupAt: bookings.pickupAt, customerName: customers.name,
  tag: slaughterhouseRecords.tagNumber, movedTo: toSlot.name,
};
/** The animals of runs (in the slot now, done, or moved on), with where a moved one went and where one came from. */
async function itemsFor(db, runIds) {
  if (!runIds.length) return [];
  const rows = await db.select(itemColumns).from(cookingRunItems)
    .innerJoin(animals, eq(animals.id, cookingRunItems.animalId))
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .leftJoin(slaughterhouseRecords, and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt)))
    .leftJoin(toRun, eq(toRun.id, cookingRunItems.movedToRunId))
    .leftJoin(toSlot, eq(toSlot.id, toRun.slotId))
    .where(and(inArray(cookingRunItems.runId, runIds), isNull(cookingRunItems.removedAt)))
    .orderBy(asc(cookingRunItems.id));
  const arrivals = await db.select({ runId: cookingRunItems.movedToRunId, animalId: cookingRunItems.animalId, slot: fromSlot.name })
    .from(cookingRunItems)
    .innerJoin(fromRun, eq(fromRun.id, cookingRunItems.runId))
    .innerJoin(fromSlot, eq(fromSlot.id, fromRun.slotId))
    .where(inArray(cookingRunItems.movedToRunId, runIds));
  const cookedOnce = await db.select({ id: cookingRunItems.id, animalId: cookingRunItems.animalId }).from(cookingRunItems)
    .where(and(inArray(cookingRunItems.animalId, [...new Set(rows.map((r) => r.animalId))].concat(0)), isNotNull(cookingRunItems.finishedAt)));
  return rows.map((r) => ({
    ...r,
    size: sizeOf(r.route, r.kilos),
    again: cookedOnce.some((c) => c.animalId === r.animalId && c.id < r.item.id), // cooked before, back for more
    movedFrom: arrivals.find((a) => a.runId === r.item.runId && a.animalId === r.animalId)?.slot ?? null,
    state: r.item.finishedAt ? 'done' : r.item.movedAt ? 'moved' : 'in',
  }));
}

/**
 * Every slot in use (and inactive ones still holding animals) with what is in it now:
 * free, loading (animals in, not started) or cooking (with when it started and the longest usual cooking time).
 */
export async function slotBoard(db) {
  // In the order the slots were added, so a slot keeps its place when it starts or finishes.
  const slots = (await db.select().from(cookingSlots)).sort((a, b) => a.id - b.id);
  const runs = await db.select({ run: cookingRuns, startedByName: starter.name }).from(cookingRuns)
    .leftJoin(starter, eq(starter.id, cookingRuns.startedBy))
    .where(and(isNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt)));
  const lastDone = await db.select({ slotId: cookingRuns.slotId, finishedAt: cookingRuns.finishedAt }).from(cookingRuns)
    .where(and(isNotNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt))).orderBy(desc(cookingRuns.finishedAt));
  const items = await itemsFor(db, runs.map((r) => r.run.id));
  return slots
    .map((slot) => {
      const open = runs.find((r) => r.run.slotId === slot.id);
      const all = open ? items.filter((i) => i.item.runId === open.run.id) : [];
      const inside = all.filter((i) => i.state === 'in');
      const state = !open ? 'free' : open.run.startedAt ? 'cooking' : 'loading';
      return {
        ...slot,
        state,
        run: open ? { ...open.run, startedByName: open.startedByName } : null,
        items: inside,
        left: all.filter((i) => i.state !== 'in'), // done early or moved out of this run
        usualMinutes: inside.length ? Math.max(...inside.map((i) => i.cookingMinutes)) : null,
        lastFinishedAt: lastDone.find((d) => d.slotId === slot.id)?.finishedAt ?? null,
      };
    })
    .filter((s) => s.active || s.state !== 'free');
}

/** Finished runs, newest first, with every animal that was in them: for a slot's history, or every slot's. */
export async function cookingHistory(db, { slotId, limit = 30 } = {}) {
  const runs = await db.select({ run: cookingRuns, slotName: cookingSlots.name, startedByName: starter.name, finishedByName: finisher.name })
    .from(cookingRuns)
    .innerJoin(cookingSlots, eq(cookingSlots.id, cookingRuns.slotId))
    .leftJoin(starter, eq(starter.id, cookingRuns.startedBy))
    .leftJoin(finisher, eq(finisher.id, cookingRuns.finishedBy))
    .where(and(isNotNull(cookingRuns.finishedAt), isNull(cookingRuns.voidedAt), slotId ? eq(cookingRuns.slotId, slotId) : undefined))
    .orderBy(desc(cookingRuns.finishedAt)).limit(limit);
  const items = await itemsFor(db, runs.map((r) => r.run.id));
  const stints = await runsFor(db, [...new Set(items.map((i) => i.animalId))]);
  return runs.map((r) => ({
    ...r.run, slotName: r.slotName, startedByName: r.startedByName, finishedByName: r.finishedByName,
    took: formatDuration(r.run.finishedAt - r.run.startedAt),
    // each animal with its whole cooking, every slot and round, so a move or a second round can be traced
    items: items.filter((i) => i.item.runId === r.run.id).map((i) => ({ ...i, steps: cookingSteps(stints.filter((s) => s.animalId === i.animalId)) })),
  }));
}

/** Every slot an animal has been in (waiting, cooking, done or moved on), oldest first, with who started, finished or moved it. */
export async function runsFor(db, animalIds) {
  if (!animalIds.length) return [];
  return db.select({
    animalId: cookingRunItems.animalId, item: cookingRunItems, run: cookingRuns, slotName: cookingSlots.name, movedTo: toSlot.name,
    startedByName: starter.name, finishedByName: finisher.name, movedByName: mover.name,
  })
    .from(cookingRunItems)
    .innerJoin(cookingRuns, eq(cookingRuns.id, cookingRunItems.runId))
    .innerJoin(cookingSlots, eq(cookingSlots.id, cookingRuns.slotId))
    .leftJoin(toRun, eq(toRun.id, cookingRunItems.movedToRunId))
    .leftJoin(toSlot, eq(toSlot.id, toRun.slotId))
    .leftJoin(starter, eq(starter.id, cookingRuns.startedBy))
    .leftJoin(finisher, eq(finisher.id, cookingRunItems.finishedBy))
    .leftJoin(mover, eq(mover.id, cookingRunItems.movedBy))
    .where(and(inArray(cookingRunItems.animalId, animalIds), isNull(cookingRunItems.removedAt), isNull(cookingRuns.voidedAt)))
    .orderBy(asc(cookingRunItems.id));
}

/**
 * Animals out of the slots cooked: being packed for pickup ("cooked") or ready for the customer, soonest pickup first.
 * Optionally only one product (productId). Each has its cooking: the slots it was cooked in, the last finish and the total time over every round.
 */
export async function pickupBoard(db, { productId } = {}) {
  const rows = await db.select({
    animalId: animals.id, code: animals.code, status: animals.status, route: animals.route, unitNumber: animals.unitNumber,
    productId: bookingItems.productId, productName: products.name, kilos: bookingItems.kilos, quantity: bookingItems.quantity, service: bookingItems.service,
    bookingId: bookings.id, number: bookings.number, pickupAt: bookings.pickupAt, customerName: customers.name,
    tag: slaughterhouseRecords.tagNumber,
  }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .leftJoin(slaughterhouseRecords, and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt)))
    .where(and(inArray(animals.status, outCooked), ne(bookings.status, 'cancelled'), productId ? eq(bookingItems.productId, productId) : undefined))
    .orderBy(asc(bookings.pickupAt), asc(animals.id));
  const stints = await runsFor(db, rows.map((r) => r.animalId));
  return rows.map((r) => {
    const done = stints.filter((s) => s.animalId === r.animalId && s.item.finishedAt);
    return {
      ...r,
      size: sizeOf(r.route, r.kilos),
      slots: [...new Set(done.map((s) => s.slotName))],
      rounds: done.length,
      finishedAt: done.at(-1)?.item.finishedAt ?? null,
      took: formatDuration(done.reduce((sum, s) => sum + (s.item.finishedAt - s.item.startedAt), 0)),
    };
  });
}

/** Slots cooking, loading and free, for the tabs and the Today page. */
export async function cookingCounts(db) {
  const board = await slotBoard(db);
  const of = (state) => board.filter((s) => s.state === state && s.active).length;
  return { cooking: of('cooking'), loading: of('loading'), free: of('free') };
}
