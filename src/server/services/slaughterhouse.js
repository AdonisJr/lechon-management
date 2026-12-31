import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import { atSlaughterhouse, nextStep, slaughterSteps, stages, statusLabels } from '../../lib/animals.js';
import { addDays, manilaDay, manilaMoment } from '../../lib/manila.js';
import {
  animalStatusHistory, animals, bookingItems, bookings, customers, products, slaughterhouseRecords, slaughterhouses,
} from '../db/schema.js';
import { UserError, uniqueOr } from '../errors.js';
import { setStatus } from './animals.js';
import { audit } from './audit.js';
import { phoneKey } from './customers.js';
import { getSettings } from './settings.js';

const startOf = (day) => manilaMoment(day, '00:00');
const lower = (status) => statusLabels[status].toLowerCase();

// ---- The list of slaughterhouses (admin) ----

export const listSlaughterhouses = (db) => db.select().from(slaughterhouses).orderBy(asc(slaughterhouses.name));

export async function saveSlaughterhouse(db, actor, { id, ...values }) {
  return uniqueOr('There is already a slaughterhouse with that name.', () => db.transaction(async (tx) => {
    let before;
    if (id) {
      [before] = await tx.select().from(slaughterhouses).where(eq(slaughterhouses.id, id)).for('update');
      if (!before) throw new UserError('That slaughterhouse no longer exists.');
    }
    const [after] = id
      ? await tx.update(slaughterhouses).set(values).where(eq(slaughterhouses.id, id)).returning()
      : await tx.insert(slaughterhouses).values(values).returning();
    await audit(tx, { actor, action: id ? 'update' : 'create', module: 'slaughterhouses', recordId: after.id, before, after });
    return after;
  }));
}

export async function setSlaughterhouseActive(db, actor, id, active) {
  await db.transaction(async (tx) => {
    const [after] = await tx.update(slaughterhouses).set({ active }).where(eq(slaughterhouses.id, id)).returning();
    if (!after) throw new UserError('That slaughterhouse no longer exists.');
    await audit(tx, { actor, action: active ? 'activate' : 'deactivate', module: 'slaughterhouses', recordId: id, after });
  });
}

// ---- The board ----

const live = () => ne(bookings.status, 'cancelled');
const openTrip = () => and(eq(slaughterhouseRecords.animalId, animals.id), isNull(slaughterhouseRecords.voidedAt));

/** Pickup windows for the board's date filter. */
export const pickupWindows = { today: 'Pickup today', tomorrow: 'Pickup tomorrow', week: 'Next 7 days', late: 'Late to deliver' };

/**
 * Animals in one tab of the board, soonest pickup first, with flags for what is late or urgent.
 * Filters: slaughterhouseId, productId, status (one of the tab's statuses, or 'dropoff' for freezer drop-offs),
 * service (ORDER or LABOR), when (a key of pickupWindows) and q (animal code, customer, phone, tag or booking number).
 */
export async function board(db, { stage = 'deliver', slaughterhouseId, productId, status, service, when, q } = {}) {
  const tab = stages[stage] ? stage : 'deliver';
  const today = manilaDay();
  const { slaughterDaysBefore } = await getSettings(db);
  const where = [live(), inArray(animals.status, stages[tab].statuses)];
  if (tab === 'retrieved') where.push(gte(slaughterhouseRecords.retrievedAt, startOf(today)));
  if (slaughterhouseId) where.push(eq(slaughterhouseRecords.slaughterhouseId, slaughterhouseId));
  if (status === 'dropoff') where.push(eq(animals.route, 'storage'));
  else if (status === 'slaughter') where.push(eq(animals.route, 'slaughterhouse'));
  else if (stages[tab].statuses.includes(status)) where.push(eq(animals.status, status));
  if (service === 'ORDER' || service === 'LABOR') where.push(eq(bookingItems.service, service));
  if (productId) where.push(eq(bookingItems.productId, productId));
  if (when === 'today') where.push(gte(bookings.pickupAt, startOf(today)), lt(bookings.pickupAt, startOf(addDays(today, 1))));
  if (when === 'tomorrow') where.push(gte(bookings.pickupAt, startOf(addDays(today, 1))), lt(bookings.pickupAt, startOf(addDays(today, 2))));
  if (when === 'week') where.push(gte(bookings.pickupAt, startOf(today)), lt(bookings.pickupAt, startOf(addDays(today, 7))));
  if (when === 'late') {
    where.push(eq(animals.status, 'awaiting_delivery'), eq(animals.route, 'slaughterhouse'),
      lt(bookings.pickupAt, startOf(addDays(today, slaughterDaysBefore))));
  }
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
    animal: animals, service: bookingItems.service, kilos: bookingItems.kilos, quantity: bookingItems.quantity, productName: products.name,
    bookingId: bookings.id, number: bookings.number, pickupAt: bookings.pickupAt,
    customerName: customers.name, customerPhone: customers.phone,
    record: slaughterhouseRecords, slaughterhouseName: slaughterhouses.name,
  }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .leftJoin(slaughterhouseRecords, openTrip())
    .leftJoin(slaughterhouses, eq(slaughterhouses.id, slaughterhouseRecords.slaughterhouseId))
    .where(and(...where))
    .orderBy(asc(bookings.pickupAt), asc(animals.id));

  return {
    tab,
    today,
    rows: rows.map((r) => {
      const pickupDay = manilaDay(new Date(r.pickupAt));
      const deliverBy = r.animal.route === 'slaughterhouse' ? addDays(pickupDay, -slaughterDaysBefore) : null;
      const waiting = r.animal.status === 'awaiting_delivery';
      return {
        ...r,
        pickupDay,
        deliverBy,
        late: waiting && deliverBy !== null && deliverBy < today,
        dueToday: waiting && deliverBy === today,
        urgent: r.animal.status !== 'retrieved' && pickupDay <= addDays(today, 1),
        next: nextStep(r.animal),
      };
    }),
  };
}

/** How many animals are at each stage, for the tabs and the Today page. */
export async function slaughterCounts(db) {
  const today = manilaDay();
  const { slaughterDaysBefore } = await getSettings(db);
  const base = (extra) => db.select({ n: count() }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .where(and(live(), ...extra));
  const [[deliver], [due], [at], [retrieved]] = await Promise.all([
    base([inArray(animals.status, stages.deliver.statuses)]),
    // Due: should be at the slaughterhouse by today (deliver-by day is today or earlier)
    base([eq(animals.status, 'awaiting_delivery'), eq(animals.route, 'slaughterhouse'),
      lt(bookings.pickupAt, startOf(addDays(today, slaughterDaysBefore + 1)))]),
    base([inArray(animals.status, stages.at.statuses)]),
    db.select({ n: count() }).from(slaughterhouseRecords)
      .innerJoin(animals, eq(animals.id, slaughterhouseRecords.animalId))
      .where(and(isNull(slaughterhouseRecords.voidedAt), eq(animals.status, 'retrieved'), gte(slaughterhouseRecords.retrievedAt, startOf(today)))),
  ]);
  return { deliver: deliver.n, due: due.n, at: at.n, retrieved: retrieved.n };
}

// ---- Steps ----


const tripOf = async (tx, animalId) => (await tx.select().from(slaughterhouseRecords)
  .where(and(eq(slaughterhouseRecords.animalId, animalId), isNull(slaughterhouseRecords.voidedAt))).for('update'))[0];

/** Refuse a tag the slaughterhouse has already put on another animal that is still in progress. */
async function checkTag(tx, slaughterhouseId, tag, animalId) {
  const [taken] = await tx.select({ code: animals.code, number: bookings.number, customer: customers.name })
    .from(slaughterhouseRecords)
    .innerJoin(animals, eq(animals.id, slaughterhouseRecords.animalId))
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(customers, eq(customers.id, bookings.customerId))
    .where(and(
      eq(slaughterhouseRecords.slaughterhouseId, slaughterhouseId), eq(slaughterhouseRecords.tagNumber, tag),
      isNull(slaughterhouseRecords.tagClosedAt), isNull(slaughterhouseRecords.voidedAt), ne(slaughterhouseRecords.animalId, animalId),
    ));
  if (taken) throw new UserError(`Tag ${tag} is already on ${taken.code}, ${taken.customer}, ${taken.number}. Check the number on the animal.`);
}

export const normalizeTag = (tag) => (tag ?? '').trim().toUpperCase().replace(/\s+/g, ' ') || null;

/**
 * Move animals one step forward, such as several pigs delivered together.
 * Marking one animal delivered with a tag number also records it as received. Retrieving one animal
 * with a tag number records the tag when none was typed at delivery.
 */
export async function advance(db, actor, { animalIds, to, slaughterhouseId, deliveredByName, tagNumber, remarks, at }) {
  const ids = [...new Set(animalIds)];
  if (!ids.length) throw new UserError('Pick at least one animal.');
  const tag = normalizeTag(tagNumber);
  if (tag && ids.length > 1) throw new UserError('Each animal has its own tag. Record tags one at a time.');
  if (to === 'received' && !tag) throw new UserError('Type the tag number the slaughterhouse put on the animal.');
  const when = at ?? new Date();
  if (when.getTime() > Date.now() + 5 * 60_000) throw new UserError('That time is in the future.');

  return uniqueOr('That tag was just given to another animal. Check the number.', () => db.transaction(async (tx) => {
    const rows = await tx.select({ animal: animals, service: bookingItems.service, bookingStatus: bookings.status, customerName: customers.name })
      .from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .innerJoin(customers, eq(customers.id, bookings.customerId))
      .where(inArray(animals.id, ids)).for('update', { of: animals });
    if (rows.length !== ids.length) throw new UserError('One of those animals no longer exists.');
    for (const r of rows) {
      if (r.bookingStatus === 'cancelled') throw new UserError(`${r.animal.code} is on a cancelled booking.`);
      if (nextStep(r.animal)?.to !== to) {
        throw new UserError(`${r.animal.code} is ${lower(r.animal.status)}, so it cannot be marked ${lower(to)} now. Refresh the page.`);
      }
    }

    let house = null;
    if (to === 'delivered') {
      const open = (await listSlaughterhouses(tx)).filter((s) => s.active);
      house = slaughterhouseId ? open.find((s) => s.id === slaughterhouseId) : open.length === 1 ? open[0] : null;
      if (!house) throw new UserError(open.length ? 'Pick the slaughterhouse.' : 'Add a slaughterhouse in Settings first.');
    }

    for (const r of rows) {
      const { animal } = r;
      if (to === 'delivered') {
        await tx.insert(slaughterhouseRecords).values({
          animalId: animal.id, slaughterhouseId: house.id,
          deliveredByType: r.service === 'ORDER' ? 'business' : 'customer',
          deliveredByName: deliveredByName?.trim() || (r.service === 'ORDER' ? actor.name : r.customerName),
          deliveredAt: when, notes: remarks || null, createdBy: actor.id,
        });
        await setStatus(tx, actor, animal, 'delivered', remarks);
        if (tag) {
          await checkTag(tx, house.id, tag, animal.id);
          await tx.update(slaughterhouseRecords).set({ tagNumber: tag, receivedAt: when, receivedBy: actor.id })
            .where(and(eq(slaughterhouseRecords.animalId, animal.id), isNull(slaughterhouseRecords.voidedAt)));
          await setStatus(tx, actor, { ...animal, status: 'delivered' }, 'received', `Tag ${tag}`);
        }
      } else if (to === 'in_storage') {
        await setStatus(tx, actor, animal, 'in_storage', remarks || 'Received from customer');
      } else {
        const trip = await tripOf(tx, animal.id);
        if (!trip) throw new UserError(`${animal.code} has no slaughterhouse record. Undo and mark it delivered again.`);
        const stamp = slaughterSteps.find((s) => s.to === to).stamp;
        const change = { [stamp]: when };
        if (to === 'received') {
          await checkTag(tx, trip.slaughterhouseId, tag, animal.id);
          Object.assign(change, { tagNumber: tag, receivedBy: actor.id });
        }
        if (to === 'retrieved') {
          change.tagClosedAt = when; // the slaughterhouse may now reuse the tag
          if (tag && !trip.tagNumber) {
            await checkTag(tx, trip.slaughterhouseId, tag, animal.id);
            Object.assign(change, { tagNumber: tag, receivedAt: trip.receivedAt ?? when, receivedBy: actor.id });
          }
        }
        await tx.update(slaughterhouseRecords).set(change).where(eq(slaughterhouseRecords.id, trip.id));
        const tagged = tag && (to === 'received' || (to === 'retrieved' && !trip.tagNumber));
        await setStatus(tx, actor, animal, to, tagged ? [`Tag ${tag}`, remarks].filter(Boolean).join('. ') : remarks);
      }
    }
    await audit(tx, { actor, action: 'step', module: 'slaughterhouse', after: { animalIds: ids, to, slaughterhouseId: house?.id, tag, at: when } });
    return { count: rows.length };
  }));
}

/**
 * Add or fix the tag on an animal after the slaughterhouse step, such as a mark forgotten until it was already cooking.
 * The status does not change. While the animal is still at the slaughterhouse, the tag must not be on another animal there.
 */
export async function setTag(db, actor, { animalId, tagNumber }) {
  const tag = normalizeTag(tagNumber);
  if (!tag) throw new UserError('Type the tag number, the mark on the animal.');
  return uniqueOr('That tag was just given to another animal. Check the number.', () => db.transaction(async (tx) => {
    const [r] = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!r) throw new UserError('That animal no longer exists.');
    if (r.bookingStatus === 'cancelled' || r.animal.status === 'cancelled') throw new UserError(`${r.animal.code} is cancelled.`);
    const trip = await tripOf(tx, animalId);
    if (!trip) throw new UserError(`${r.animal.code} has not been delivered to a slaughterhouse yet. Mark it delivered on the Slaughterhouse page.`);
    if (trip.tagNumber === tag) return { code: r.animal.code, tag };
    if (!trip.tagClosedAt) await checkTag(tx, trip.slaughterhouseId, tag, animalId);
    await tx.update(slaughterhouseRecords).set({ tagNumber: tag }).where(eq(slaughterhouseRecords.id, trip.id));
    await audit(tx, { actor, action: 'set_tag', module: 'slaughterhouse', recordId: animalId, before: { tag: trip.tagNumber }, after: { tag } });
    return { code: r.animal.code, tag };
  }));
}

/** Take back the last slaughterhouse step on an animal, such as a wrong tap. The undo is recorded too. */
export async function undoStep(db, actor, animalId) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select({ animal: animals, bookingStatus: bookings.status }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(eq(animals.id, animalId)).for('update', { of: animals });
    if (!r) throw new UserError('That animal no longer exists.');
    if (r.bookingStatus === 'cancelled') throw new UserError(`${r.animal.code} is on a cancelled booking.`);
    // Walk back through the history: each earlier undo cancels the forward step before it.
    const entries = await tx.select().from(animalStatusHistory).where(eq(animalStatusHistory.animalId, animalId))
      .orderBy(desc(animalStatusHistory.id));
    const forward = (e) => slaughterSteps.find((s) => s.from === e.fromStatus && s.to === e.toStatus && s.route === r.animal.route);
    const backward = (e) => slaughterSteps.some((s) => s.from === e.toStatus && s.to === e.fromStatus && s.route === r.animal.route);
    let pending = 0;
    let step = null;
    // Preparation steps and their undos sit between them once preparation was started and taken back.
    const prep = (e) => ['preparing', 'prepared'].includes(e.toStatus) || ['preparing', 'prepared'].includes(e.fromStatus);
    for (const e of entries) {
      if (prep(e)) continue;
      if (backward(e)) pending += 1;
      else if (forward(e) && pending) pending -= 1;
      else { step = forward(e) ?? null; break; }
    }
    if (step && step.to !== r.animal.status) step = null;
    if (!step) throw new UserError(`${r.animal.code} has no slaughterhouse step to undo.`);

    if (step.stamp) {
      const trip = await tripOf(tx, animalId);
      if (step.to === 'delivered') {
        await tx.update(slaughterhouseRecords).set({ voidedAt: new Date() }).where(eq(slaughterhouseRecords.id, trip.id));
      } else if (step.to === 'received') {
        await tx.update(slaughterhouseRecords).set({ tagNumber: null, receivedAt: null, receivedBy: null }).where(eq(slaughterhouseRecords.id, trip.id));
      } else {
        const change = { [step.stamp]: null };
        if (step.to === 'retrieved') {
          await checkTag(tx, trip.slaughterhouseId, trip.tagNumber, animalId); // reopening the tag
          change.tagClosedAt = null;
        }
        await tx.update(slaughterhouseRecords).set(change).where(eq(slaughterhouseRecords.id, trip.id));
      }
    }
    await setStatus(tx, actor, r.animal, step.from, `Undo: ${statusLabels[step.to]}`);
    await audit(tx, { actor, action: 'undo_step', module: 'slaughterhouse', recordId: animalId, before: { status: step.to }, after: { status: step.from } });
  });
}

/** Close the open tags of animals, such as when their booking is cancelled. Runs inside the caller's transaction. */
export async function closeTags(tx, animalIds) {
  if (!animalIds.length) return;
  await tx.update(slaughterhouseRecords).set({ tagClosedAt: new Date() })
    .where(and(inArray(slaughterhouseRecords.animalId, animalIds), isNull(slaughterhouseRecords.tagClosedAt), isNull(slaughterhouseRecords.voidedAt)));
}

export { atSlaughterhouse };
