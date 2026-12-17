import { and, asc, count, eq, gte, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { awaitingPrep, prepActions, prepStages, statusLabels } from '../../lib/animals.js';
import { addDays, manilaDay, manilaMoment } from '../../lib/manila.js';
import {
  animals, bookingItems, bookings, customers, preparationRecords, products, slaughterhouseRecords, slaughterhouses, users,
} from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';
import { phoneKey } from './customers.js';

const startOf = (day) => manilaMoment(day, '00:00');
const lower = (status) => statusLabels[status].toLowerCase();
const live = () => ne(bookings.status, 'cancelled');
const openRecord = () => and(eq(preparationRecords.animalId, animals.id), isNull(preparationRecords.voidedAt));
const openTrip = () => and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt));
/** When cooking must start for the animal to be ready at pickup. */
const cookBySql = () => sql`${bookings.pickupAt} - (${products.cookingMinutes} * interval '1 minute')`;
/** Where an animal goes back to when its preparation is undone. */
const waitingStatus = (animal) => (animal.route === 'slaughterhouse' ? 'retrieved' : 'in_storage');
const staffUser = alias(users, 'staff');

/** Pickup windows for the board's date filter. */
export const prepWindows = { today: 'Pickup today', tomorrow: 'Pickup tomorrow', week: 'Next 7 days', late: 'Late to cook' };

/**
 * Animals in one tab of the Preparation board, the one that must cook soonest first.
 * Filters: productId, service (ORDER or LABOR), when (a key of prepWindows) and q (animal code, customer, phone, tag or booking number).
 */
export async function prepBoard(db, { stage = 'waiting', productId, service, when, q } = {}) {
  const tab = prepStages[stage] ? stage : 'waiting';
  const today = manilaDay();
  const now = new Date();
  const where = [live(), inArray(animals.status, prepStages[tab].statuses)];
  if (productId) where.push(eq(bookingItems.productId, productId));
  if (service === 'ORDER' || service === 'LABOR') where.push(eq(bookingItems.service, service));
  if (when === 'today') where.push(gte(bookings.pickupAt, startOf(today)), lt(bookings.pickupAt, startOf(addDays(today, 1))));
  if (when === 'tomorrow') where.push(gte(bookings.pickupAt, startOf(addDays(today, 1))), lt(bookings.pickupAt, startOf(addDays(today, 2))));
  if (when === 'week') where.push(gte(bookings.pickupAt, startOf(today)), lt(bookings.pickupAt, startOf(addDays(today, 7))));
  if (when === 'late') where.push(ne(animals.status, 'prepared'), sql`${cookBySql()} < ${now}`);
  const text = (q ?? '').trim();
  if (text) {
    const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = /[a-z]/i.test(text) ? null : phoneKey(text);
    where.push(or(
      ilike(animals.code, like), ilike(customers.name, like), ilike(bookings.number, like),
      ilike(slaughterhouseRecords.tagNumber, like), digits ? ilike(customers.phoneKey, `%${digits}%`) : undefined,
    ));
  }
  const rows = await db.select({
    animal: animals, service: bookingItems.service, quantity: bookingItems.quantity, kilos: bookingItems.kilos,
    productName: products.name, cookingMinutes: products.cookingMinutes,
    bookingId: bookings.id, number: bookings.number, pickupAt: bookings.pickupAt,
    customerName: customers.name, customerPhone: customers.phone,
    tag: slaughterhouseRecords.tagNumber, slaughterhouseName: slaughterhouses.name, retrievedAt: slaughterhouseRecords.retrievedAt,
    record: preparationRecords, staffName: staffUser.name,
  }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .leftJoin(slaughterhouseRecords, openTrip())
    .leftJoin(slaughterhouses, eq(slaughterhouses.id, slaughterhouseRecords.slaughterhouseId))
    .leftJoin(preparationRecords, openRecord())
    .leftJoin(staffUser, eq(staffUser.id, preparationRecords.staffId))
    .where(and(...where))
    .orderBy(asc(cookBySql()), asc(animals.id));

  return {
    tab,
    today,
    rows: rows.map((r) => {
      const cookBy = new Date(new Date(r.pickupAt).getTime() - r.cookingMinutes * 60_000);
      const open = r.animal.status !== 'prepared';
      const late = open && cookBy < now;
      return {
        ...r,
        cookBy,
        late,
        dueToday: open && !late && manilaDay(cookBy) === today,
        actions: prepActions(r.animal.status),
      };
    }),
  };
}

/** How many animals are at each stage, for the tabs and the Today page. */
export async function prepCounts(db) {
  const base = (extra) => db.select({ n: count() }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .where(and(live(), ...extra));
  const [[waiting], [preparing], [prepared], [late]] = await Promise.all([
    base([inArray(animals.status, awaitingPrep)]),
    base([eq(animals.status, 'preparing')]),
    base([eq(animals.status, 'prepared')]),
    base([inArray(animals.status, [...awaitingPrep, 'preparing']), sql`${cookBySql()} < ${new Date()}`]),
  ]);
  return { waiting: waiting.n, preparing: preparing.n, prepared: prepared.n, late: late.n };
}

/** People who can be named as preparing an animal: everyone with an active account. */
export const prepStaff = (db) => db.select({ id: users.id, name: users.name }).from(users)
  .where(eq(users.active, true)).orderBy(asc(users.name));

/**
 * Start or finish preparing animals, such as 4 bellies started together.
 * Finishing an animal that was never started records the start and finish at the same time.
 */
export async function prepStep(db, actor, { animalIds, to, staffId, notes, at }) {
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick at least one animal.');
  if (to !== 'preparing' && to !== 'prepared') throw new UserError('Refresh the page and try again.');
  const when = at ?? new Date();
  if (when.getTime() > Date.now() + 5 * 60_000) throw new UserError('That time is in the future.');
  const note = notes?.trim() || null;

  return uniqueOr('Someone else just started one of those. Refresh the page.', () => db.transaction(async (tx) => {
    let staff = { id: actor.id, name: actor.name };
    if (staffId && staffId !== actor.id) {
      [staff] = await tx.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.id, staffId), eq(users.active, true)));
      if (!staff) throw new UserError('That person no longer has an active account. Pick someone else.');
    }
    const rows = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(inArray(animals.id, ids)).for('update', { of: animals });
    if (rows.length !== ids.length) throw new UserError('One of those animals no longer exists.');
    for (const r of rows) {
      if (r.bookingStatus === 'cancelled') throw new UserError(`${r.animal.code} is on a cancelled booking.`);
      if (!prepActions(r.animal.status).some((a) => a.to === to)) {
        throw new UserError(`${r.animal.code} is ${lower(r.animal.status)}, so it cannot be marked ${lower(to)} now. Refresh the page.`);
      }
    }

    for (const { animal } of rows) {
      if (animal.status === 'preparing') {
        const [record] = await tx.select().from(preparationRecords)
          .where(and(eq(preparationRecords.animalId, animal.id), isNull(preparationRecords.voidedAt))).for('update');
        if (!record) throw new UserError(`${animal.code} has no preparation record. Undo and start it again.`);
        await tx.update(preparationRecords).set({
          finishedAt: when, finishedBy: actor.id, notes: [record.notes, note].filter(Boolean).join('. ') || null,
        }).where(eq(preparationRecords.id, record.id));
        await setStatus(tx, actor, animal, 'prepared', note);
        continue;
      }
      const quick = to === 'prepared';
      await tx.insert(preparationRecords).values({
        animalId: animal.id, staffId: staff.id, startedAt: when, startedBy: actor.id, notes: note,
        ...(quick ? { finishedAt: when, finishedBy: actor.id } : {}),
      });
      const by = `Prepared by ${staff.name}`;
      await setStatus(tx, actor, animal, 'preparing', quick ? `${by}. Started and finished together` : [by, note].filter(Boolean).join('. '));
      if (quick) await setStatus(tx, actor, { ...animal, status: 'preparing' }, 'prepared', note);
    }
    await audit(tx, { actor, action: 'step', module: 'preparation', after: { animalIds: ids, to, staffId: staff.id, notes: note, at: when } });
    return { count: rows.length };
  }));
}

/**
 * Take back the last preparation step on an animal. Prepared goes back to preparing,
 * unless start and finish were recorded together; preparing goes back to waiting.
 */
export async function undoPrep(db, actor, animalId) {
  await uniqueOr('That animal was just started again. Refresh the page.', () => db.transaction(async (tx) => {
    const [r] = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!r) throw new UserError('That animal no longer exists.');
    if (r.bookingStatus === 'cancelled') throw new UserError(`${r.animal.code} is on a cancelled booking.`);
    const { animal } = r;
    if (animal.status !== 'preparing' && animal.status !== 'prepared') throw new UserError(`${animal.code} has no preparation step to undo.`);
    const [record] = await tx.select().from(preparationRecords)
      .where(and(eq(preparationRecords.animalId, animalId), isNull(preparationRecords.voidedAt))).for('update');
    if (!record) throw new UserError(`${animal.code} has no preparation record.`);

    const together = record.finishedAt && record.finishedAt.getTime() === record.startedAt.getTime();
    let to;
    if (animal.status === 'prepared' && !together) {
      await tx.update(preparationRecords).set({ finishedAt: null, finishedBy: null }).where(eq(preparationRecords.id, record.id));
      to = 'preparing';
    } else {
      await tx.update(preparationRecords).set({ voidedAt: new Date() }).where(eq(preparationRecords.id, record.id));
      to = waitingStatus(animal);
    }
    await setStatus(tx, actor, animal, to, `Undo: ${statusLabels[animal.status]}`);
    await audit(tx, { actor, action: 'undo_step', module: 'preparation', recordId: animalId, before: { status: animal.status }, after: { status: to } });
  }));
}

/** The open preparation record of each animal, with names, for the booking page. */
export async function prepRecordsFor(db, animalIds) {
  if (!animalIds.length) return [];
  const finisher = alias(users, 'finisher');
  return db.select({ record: preparationRecords, staffName: staffUser.name, finishedByName: finisher.name })
    .from(preparationRecords)
    .innerJoin(staffUser, eq(staffUser.id, preparationRecords.staffId))
    .leftJoin(finisher, eq(finisher.id, preparationRecords.finishedBy))
    .where(and(inArray(preparationRecords.animalId, animalIds), isNull(preparationRecords.voidedAt)));
}
