import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { atSlaughterhouse, initialStatus, isUntouched, routeFor } from '../../lib/animals.js';
import { progress, summarize } from '../../lib/bookings.js';
import { addDays, manilaDay, manilaMoment } from '../../lib/manila.js';
import {
  animalStatusHistory, animals, bookingCharges, bookingCounters, bookingItems, bookings, customers, packages, paymentMethods,
  payments, products, slaughterhouseRecords, slaughterhouses, users,
} from '../db/schema.js';
import { UserError } from '../errors.js';
import { setStatus } from './animals.js';
import { leaveSlots, runsFor } from './cooking.js';
import { audit } from './audit.js';
import { chargesFor, checkDiscount, totalsOf } from './charges.js';
import { phoneKey, saveCustomer } from './customers.js';
import { addPayment } from './payments.js';
import { noticesFor, photosFor } from './pickup.js';
import { stepAhead } from './jump.js';
import { prepRecordsFor } from './preparation.js';
import { advance, closeTags } from './slaughterhouse.js';

/** Bookings per page on the list: 20 unless the person picks more. */
export const PAGE_SIZES = [20, 50, 100];

async function nextNumber(tx, year) {
  const [row] = await tx.insert(bookingCounters).values({ year, last: 1 })
    .onConflictDoUpdate({ target: bookingCounters.year, set: { last: sql`${bookingCounters.last} + 1` } })
    .returning();
  return `LCH-${year}-${String(row.last).padStart(4, '0')}`;
}

/** Check each requested item against the catalog and work out what to store. */
async function priceItems(tx, items) {
  const ids = [...new Set(items.map((i) => i.productId))];
  const found = await tx.select().from(products).where(inArray(products.id, ids));
  const offers = await tx.select().from(packages).where(inArray(packages.productId, ids));
  return items.map((item) => {
    const product = found.find((p) => p.id === item.productId);
    if (!product?.active) throw new UserError(`${product?.name ?? 'A product'} can no longer be booked.`);
    let listPriceCentavos = null;
    if (item.packageId) {
      const pkg = offers.find((p) => p.id === item.packageId);
      if (!pkg?.active || pkg.productId !== product.id || pkg.service !== item.service) {
        throw new UserError(`The package picked for ${product.name} is not offered for ${item.service}. Pick it again.`);
      }
      listPriceCentavos = pkg.priceCentavos;
    }
    return { item, product, listPriceCentavos, route: routeFor(product) };
  });
}

/**
 * Insert items, one line per animal, so each has its own kilos, price, ORDER or LABOR, and its first history entry.
 * A request for several of the same (quantity above 1) is saved as that many separate lines.
 */
async function insertItems(tx, actor, bookingId, priced) {
  const made = [];
  for (const { item, listPriceCentavos, route } of priced) {
    const status = initialStatus(route, item.service);
    for (let n = 0; n < (item.quantity ?? 1); n += 1) {
      const [row] = await tx.insert(bookingItems).values({
        bookingId, productId: item.productId, service: item.service, packageId: item.packageId ?? null,
        kilos: item.kilos ?? null, listPriceCentavos, unitPriceCentavos: item.priceCentavos,
        quantity: 1, notes: item.notes ?? null,
      }).returning();
      const [animal] = await tx.insert(animals).values({ bookingItemId: row.id, unitNumber: 1, route, status }).returning({ id: animals.id });
      await tx.insert(animalStatusHistory).values({ animalId: animal.id, toStatus: status, userId: actor.id, remarks: 'Booked' });
      made.push({ id: animal.id, route, status, item });
    }
  }
  return made;
}

const walkInNote = 'Walk-in: came already slaughtered';

/**
 * Where a new animal starts. A walk-in that came already slaughtered skips the steps before: 'slaughtered' waits for
 * preparation, 'ready' goes straight to cooking. Each skipped step is still recorded, with the tag if one was given.
 * A normal slaughterhouse animal booked with its tag is already at the slaughterhouse: it is marked delivered.
 */
async function skipAhead(tx, actor, { id, route, status, item }) {
  const slaughterhouseId = item.slaughterhouseId ?? undefined;
  if (!item.start || item.start === 'normal') {
    if (item.tag && route === 'slaughterhouse') {
      await advance(tx, actor, { animalIds: [id], to: 'delivered', slaughterhouseId, tagNumber: item.tag, remarks: 'Already at the slaughterhouse when booked' });
    }
    return;
  }
  const to = item.start === 'ready' ? 'prepared' : route === 'slaughterhouse' ? 'retrieved' : 'in_storage';
  if (to === 'in_storage' && status === 'in_storage') return; // our own stock already waits for preparation
  await stepAhead(tx, actor, id, to, { tagNumber: item.tag, slaughterhouseId, note: walkInNote });
}

/**
 * Take a booking. customer is { id } for an existing customer or { name, phone } for a new one.
 * charges are extras such as [{ label: 'Cook the intestines', amountCentavos: 30000 }]; discountCentavos is a fixed
 * amount off the whole booking. An item's start ('normal', 'slaughtered' or 'ready', with an optional tag and
 * slaughterhouseId) lets a walk-in skip ahead (see skipAhead). Everything is saved together, or nothing is.
 */
export async function createBooking(db, actor, input, { force = false } = {}) {
  const { customer, pickupDay, pickupTime, notes, items, deposit, charges = [], discountCentavos = 0 } = input;
  if (!items.length) throw new UserError('Add at least one item.');
  return db.transaction(async (tx) => {
    let customerId = customer.id;
    if (customerId) {
      const [found] = await tx.select({ id: customers.id }).from(customers)
        .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)));
      if (!found) throw new UserError('That customer no longer exists. Pick another.');
    } else {
      customerId = (await saveCustomer(tx, actor, { name: customer.name, phone: customer.phone }, { force })).id;
    }

    const priced = await priceItems(tx, items);
    const bookedOn = manilaDay();
    const [booking] = await tx.insert(bookings).values({
      number: await nextNumber(tx, Number(bookedOn.slice(0, 4))),
      customerId, bookedOn, pickupAt: manilaMoment(pickupDay, pickupTime), notes: notes ?? null, createdBy: actor.id,
    }).returning();
    for (const animal of await insertItems(tx, actor, booking.id, priced)) await skipAhead(tx, actor, animal);
    if (charges.length) {
      await tx.insert(bookingCharges).values(charges.map((c) => ({ bookingId: booking.id, label: c.label, amountCentavos: c.amountCentavos, createdBy: actor.id })));
    }
    if (discountCentavos) {
      checkDiscount(discountCentavos, (await totalsOf(tx, booking)).subtotal);
      await tx.update(bookings).set({ discountCentavos }).where(eq(bookings.id, booking.id));
    }

    if (deposit?.amountCentavos) {
      await addPayment(tx, actor, booking.id, { ...deposit, kind: 'deposit' });
    }
    await audit(tx, {
      actor, action: 'create', module: 'bookings', recordId: booking.id,
      after: { number: booking.number, customerId, pickupAt: booking.pickupAt, items, charges, discountCentavos },
    });
    return booking;
  });
}

/** Everything about one booking, with its totals. */
export async function getBooking(db, id) {
  const [row] = await db.select({ booking: bookings, customer: customers, createdByName: users.name })
    .from(bookings).innerJoin(customers, eq(customers.id, bookings.customerId))
    .innerJoin(users, eq(users.id, bookings.createdBy)).where(eq(bookings.id, id));
  if (!row) return null;
  const items = await db.select({ item: bookingItems, productName: products.name }).from(bookingItems)
    .innerJoin(products, eq(products.id, bookingItems.productId))
    .where(eq(bookingItems.bookingId, id)).orderBy(asc(bookingItems.id));
  const itemIds = items.map((i) => i.item.id);
  const herd = itemIds.length
    ? await db.select().from(animals).where(inArray(animals.bookingItemId, itemIds)).orderBy(asc(animals.id))
    : [];
  const herdIds = herd.map((a) => a.id);
  const trips = herdIds.length
    ? await db.select({ trip: slaughterhouseRecords, house: slaughterhouses.name }).from(slaughterhouseRecords)
      .innerJoin(slaughterhouses, eq(slaughterhouses.id, slaughterhouseRecords.slaughterhouseId))
      .where(and(inArray(slaughterhouseRecords.animalId, herdIds), isNull(slaughterhouseRecords.voidedAt)))
    : [];
  const [preps, runs, notices, photos, charges] = await Promise.all([
    prepRecordsFor(db, herdIds), runsFor(db, herdIds), noticesFor(db, [id]), photosFor(db, [id]), chargesFor(db, [id], { removed: true }),
  ]);
  const history = herdIds.length
    ? await db.select({ entry: animalStatusHistory, by: users.name }).from(animalStatusHistory)
      .leftJoin(users, eq(users.id, animalStatusHistory.userId))
      .where(inArray(animalStatusHistory.animalId, herdIds)).orderBy(asc(animalStatusHistory.id))
    : [];
  const paid = await db.select({ payment: payments, method: paymentMethods.name, receivedByName: users.name })
    .from(payments).innerJoin(paymentMethods, eq(paymentMethods.id, payments.methodId))
    .innerJoin(users, eq(users.id, payments.receivedBy))
    .where(eq(payments.bookingId, id)).orderBy(asc(payments.paidAt), asc(payments.id));

  const result = {
    ...row.booking,
    customer: row.customer,
    createdByName: row.createdByName,
    items: items.map(({ item, productName }) => ({ ...item, productName })),
    animals: herd.map((a) => {
      const { item, productName } = items.find((i) => i.item.id === a.bookingItemId);
      const trip = trips.find((t) => t.trip.animalId === a.id);
      const prep = preps.find((p) => p.record.animalId === a.id);
      return {
        ...a, productName, service: item.service, kilos: item.kilos, quantity: item.quantity,
        trip: trip ? { ...trip.trip, slaughterhouse: trip.house } : null,
        prep: prep ? { ...prep.record, staffName: prep.staffName, finishedByName: prep.finishedByName } : null,
        cooking: runs.filter((r) => r.animalId === a.id), // every slot it has been in, oldest first
        photos: photos.filter((p) => p.animalIds.includes(a.id)), // of whoever collected it
        history: history.filter((h) => h.entry.animalId === a.id).map((h) => ({ ...h.entry, by: h.by })),
      };
    }),
    payments: paid.map(({ payment, method, receivedByName }) => ({ ...payment, method, receivedByName })),
    notices, // times the customer was told the order is ready
    photos, // of whoever collected, for the timeline
    charges, // extras such as cooking the intestines; removed ones are marked and not charged
  };
  return { ...result, summary: summarize(result) };
}

// What a booking costs and what was paid (payments not voided), for use inside queries on bookings. The same rule as
// summarize in lib/bookings.js: animals not removed, plus extra charges (not on a cancelled booking), less the discount.
const totalSql = () => sql`greatest(0, coalesce((select sum(${bookingItems.unitPriceCentavos} * (select count(*) from ${animals}
      where ${animals.bookingItemId} = ${bookingItems.id} and ${animals.status} <> 'cancelled'))
    from ${bookingItems} where ${bookingItems.bookingId} = ${bookings.id}), 0)
  + case when ${bookings.status} = 'cancelled' then 0 else coalesce((select sum(${bookingCharges.amountCentavos}) from ${bookingCharges}
      where ${bookingCharges.bookingId} = ${bookings.id} and ${bookingCharges.removedAt} is null), 0) end
  - ${bookings.discountCentavos})`.mapWith(Number);
const paidSql = () => sql`coalesce((select sum(${payments.amountCentavos}) from ${payments}
    where ${payments.bookingId} = ${bookings.id} and ${payments.voidedAt} is null), 0)`.mapWith(Number);

/** A pickup time window (see lib/timeRange.js) as a condition on bookings, or undefined when there is none. */
export function pickupTimeSql({ after, before } = {}) {
  if (!after && !before) return undefined;
  const t = sql`to_char(${bookings.pickupAt} at time zone 'Asia/Manila', 'HH24:MI')`;
  if (after && before && after > before) return or(sql`${t} >= ${after}`, sql`${t} <= ${before}`); // past midnight
  return and(after ? sql`${t} >= ${after}` : undefined, before ? sql`${t} <= ${before}` : undefined);
}

/** What is still owed on each booking (negative when overpaid), by booking id, for the printed lists. */
export async function balancesFor(db, bookingIds) {
  const ids = [...new Set(bookingIds)];
  if (!ids.length) return new Map();
  // The join keeps table names on every column; with one table Drizzle leaves them off and the subqueries match themselves.
  const rows = await db.select({ id: bookings.id, total: totalSql(), paid: paidSql() }).from(bookings)
    .innerJoin(customers, eq(customers.id, bookings.customerId)).where(inArray(bookings.id, ids));
  return new Map(rows.map((r) => [r.id, r.total - r.paid]));
}

/** Bookings for the list page, newest pickup last unless asked. Totals are worked out in the database. */
export async function listBookings(db, { q = '', customerId, status, service, productId, pickupDay, bookedOn, after, before, upcoming = false, page = 1, perPage = PAGE_SIZES[0] } = {}) {
  const size = PAGE_SIZES.includes(perPage) ? perPage : PAGE_SIZES[0];
  const text = q.trim();
  const digits = /[a-z]/i.test(text) ? null : phoneKey(text);
  const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  const itemFilter = (where) => sql`exists (select 1 from ${bookingItems} where ${bookingItems.bookingId} = ${bookings.id} and ${where})`;
  const nextDay = (day) => manilaMoment(new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), '00:00');
  const where = and(
    text ? or(
      ilike(bookings.number, like), ilike(customers.name, like), digits ? ilike(customers.phoneKey, `%${digits}%`) : undefined,
      // an animal code such as A-0007, or the slaughterhouse's tag on it
      sql`exists (select 1 from ${animals} join ${bookingItems} on ${bookingItems.id} = ${animals.bookingItemId}
        left join ${slaughterhouseRecords} on ${slaughterhouseRecords.animalId} = ${animals.id} and ${slaughterhouseRecords.voidedAt} is null
        where ${bookingItems.bookingId} = ${bookings.id} and (${animals.code} ilike ${like} or ${slaughterhouseRecords.tagNumber} ilike ${like}))`,
    ) : undefined,
    customerId ? eq(bookings.customerId, customerId) : undefined,
    status ? eq(bookings.status, status) : undefined,
    service ? itemFilter(sql`${bookingItems.service} = ${service}`) : undefined,
    productId ? itemFilter(sql`${bookingItems.productId} = ${productId}`) : undefined,
    pickupDay ? and(gte(bookings.pickupAt, manilaMoment(pickupDay, '00:00')), lt(bookings.pickupAt, nextDay(pickupDay))) : undefined,
    bookedOn ? eq(bookings.bookedOn, bookedOn) : undefined,
    pickupTimeSql({ after, before }),
    upcoming ? gte(bookings.pickupAt, manilaMoment(manilaDay(), '00:00')) : undefined,
  );
  const total = totalSql();
  const paid = paidSql();
  // Counts what is still booked; a cancelled booking shows what it was. Lines alike (product, service, kilos) are counted together.
  const what = sql`(select string_agg(g.n || ' × ' || g.name || ' ' || g.service || coalesce(' · ' || trim_scale(g.kilos)::text || ' kg', ''), ', ' order by g.first) from (
      select min(x.id) as first, x.name, x.service, x.kilos, sum(x.n) as n from (
      select ${bookingItems.id} as id, ${products.name} as name, ${bookingItems.service} as service, ${bookingItems.kilos} as kilos,
        case when ${bookings.status} = 'cancelled' then ${bookingItems.quantity}
          else (select count(*) from ${animals} where ${animals.bookingItemId} = ${bookingItems.id} and ${animals.status} <> 'cancelled') end as n
      from ${bookingItems} join ${products} on ${products.id} = ${bookingItems.productId} where ${bookingItems.bookingId} = ${bookings.id}
      ) x where x.n > 0 group by x.name, x.service, x.kilos
    ) g)`;

  // Each animal with its code, where it is, and the slaughterhouse tag on it.
  const herd = sql`(select coalesce(json_agg(json_build_object(
        'code', ${animals.code}, 'status', ${animals.status}, 'route', ${animals.route}, 'product', ${products.name},
        'service', ${bookingItems.service}, 'kilos', ${bookingItems.kilos},
        'tag', ${slaughterhouseRecords.tagNumber}, 'house', ${slaughterhouses.name}) order by ${animals.id}), '[]'::json)
      from ${animals} join ${bookingItems} on ${bookingItems.id} = ${animals.bookingItemId}
      join ${products} on ${products.id} = ${bookingItems.productId}
      left join ${slaughterhouseRecords} on ${slaughterhouseRecords.animalId} = ${animals.id} and ${slaughterhouseRecords.voidedAt} is null
      left join ${slaughterhouses} on ${slaughterhouses.id} = ${slaughterhouseRecords.slaughterhouseId}
      where ${bookingItems.bookingId} = ${bookings.id})`;

  // Extra charges still on the booking, such as cooking the intestines.
  const extras = sql`(select coalesce(json_agg(json_build_object('label', ${bookingCharges.label}, 'amountCentavos', ${bookingCharges.amountCentavos}) order by ${bookingCharges.id}), '[]'::json)
      from ${bookingCharges} where ${bookingCharges.bookingId} = ${bookings.id} and ${bookingCharges.removedAt} is null)`;

  const base = () => db.select({ n: count() }).from(bookings).innerJoin(customers, eq(customers.id, bookings.customerId)).where(where);
  const [{ n }] = await base();
  const pages = Math.max(1, Math.ceil(n / size));
  const current = Math.min(Math.max(1, page), pages);
  const rows = await db.select({
    id: bookings.id, number: bookings.number, status: bookings.status, pickupAt: bookings.pickupAt, bookedOn: bookings.bookedOn,
    customerId: customers.id, customerName: customers.name, customerPhone: customers.phone, total, paid, what, herd,
    extras, discountCentavos: bookings.discountCentavos,
    unpriced: sql`(${bookings.status} <> 'cancelled' and exists (select 1 from ${bookingItems} join ${animals} on ${animals.bookingItemId} = ${bookingItems.id}
      where ${bookingItems.bookingId} = ${bookings.id} and ${bookingItems.unitPriceCentavos} = 0 and ${animals.status} <> 'cancelled'))`.mapWith(Boolean),
  }).from(bookings).innerJoin(customers, eq(customers.id, bookings.customerId)).where(where)
    .orderBy(upcoming ? asc(bookings.pickupAt) : desc(bookings.pickupAt), desc(bookings.id))
    .limit(size).offset((current - 1) * size);
  return {
    rows: rows.map((r) => ({
      ...r, balance: r.total - r.paid,
      herd: typeof r.herd === 'string' ? JSON.parse(r.herd) : r.herd ?? [],
      extras: typeof r.extras === 'string' ? JSON.parse(r.extras) : r.extras ?? [],
    })),
    total: n, page: current, pages, perPage: size,
    from: n ? (current - 1) * size + 1 : 0, to: Math.min(current * size, n),
  };
}

/** Lock a booking for changes and refuse if it is cancelled. */
async function openBooking(tx, id) {
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for('update');
  if (!booking) throw new UserError('That booking no longer exists.');
  if (booking.status === 'cancelled') throw new UserError('This booking is cancelled and cannot be changed.');
  return booking;
}

export async function updateBookingDetails(db, actor, id, { pickupDay, pickupTime, notes }) {
  await db.transaction(async (tx) => {
    const before = await openBooking(tx, id);
    const [after] = await tx.update(bookings).set({ pickupAt: manilaMoment(pickupDay, pickupTime), notes: notes ?? null })
      .where(eq(bookings.id, id)).returning();
    await audit(tx, { actor, action: 'update', module: 'bookings', recordId: id, before, after });
  });
}

export async function updateItem(db, actor, itemId, { kilos, priceCentavos, notes }) {
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(bookingItems).where(eq(bookingItems.id, itemId));
    if (!before) throw new UserError('That item no longer exists.');
    await openBooking(tx, before.bookingId);
    const [after] = await tx.update(bookingItems).set({ kilos: kilos ?? null, unitPriceCentavos: priceCentavos, notes: notes ?? null })
      .where(eq(bookingItems.id, itemId)).returning();
    await audit(tx, { actor, action: 'update', module: 'booking_items', recordId: itemId, before, after });
  });
}

export async function addItem(db, actor, bookingId, item) {
  await db.transaction(async (tx) => {
    await openBooking(tx, bookingId);
    await insertItems(tx, actor, bookingId, await priceItems(tx, [item]));
    await audit(tx, { actor, action: 'add_item', module: 'bookings', recordId: bookingId, after: item });
  });
}

async function herdOf(tx, bookingId) {
  return tx.select({ animal: animals, service: bookingItems.service }).from(animals)
    .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
    .where(eq(bookingItems.bookingId, bookingId)).for('update', { of: animals });
}

/** Remove one animal from a booking, such as when a customer wants one fewer. Only before work starts on it. */
export async function cancelAnimal(db, actor, animalId, reason) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ bookingId: bookingItems.bookingId }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId)).where(eq(animals.id, animalId));
    if (!row) throw new UserError('That animal no longer exists.');
    await openBooking(tx, row.bookingId);
    const herd = await herdOf(tx, row.bookingId);
    const target = herd.find((h) => h.animal.id === animalId);
    if (target.animal.status === 'cancelled') throw new UserError('That animal is already removed.');
    if (!isUntouched(target.animal, target.service)) throw new UserError('Work has started on this animal, so it cannot be removed.');
    if (herd.filter((h) => h.animal.status !== 'cancelled').length === 1) {
      throw new UserError('This is the last animal on the booking. Cancel the booking instead.');
    }
    await setStatus(tx, actor, target.animal, 'cancelled', reason);
    const after = herd.map((h) => (h.animal.id === animalId ? { ...h.animal, status: 'cancelled' } : h.animal));
    await tx.update(bookings).set({ status: progress(after) }).where(eq(bookings.id, row.bookingId));
    await audit(tx, { actor, action: 'cancel_animal', module: 'bookings', recordId: row.bookingId, after: { animalId, reason } });
  });
}

/** Cancel a booking. Its records stay for history; animals not yet collected are marked cancelled. */
export async function cancelBooking(db, actor, id, reason, { force = false } = {}) {
  await db.transaction(async (tx) => {
    const before = await openBooking(tx, id);
    const herd = await herdOf(tx, id);
    if (herd.some((h) => h.animal.status === 'collected')) {
      throw new UserError('Some animals were already collected, so the booking cannot be cancelled. Remove the others one by one.');
    }
    const started = herd.filter((h) => [...atSlaughterhouse, 'retrieved'].includes(h.animal.status));
    const inSlot = herd.filter((h) => ['scheduled', 'cooking'].includes(h.animal.status));
    if ((started.length || inSlot.length) && !force) {
      const codes = (list) => `${list.map((h) => h.animal.code).join(', ')} ${list.length === 1 ? 'is' : 'are'}`;
      throw new UserError([
        started.length ? `${codes(started)} already at the slaughterhouse or retrieved. Cancelling closes ${started.length === 1 ? 'its tag' : 'their tags'}.` : null,
        inSlot.length ? `${codes(inSlot)} in a cooking slot. Cancelling takes ${inSlot.length === 1 ? 'it' : 'them'} out.` : null,
      ].filter(Boolean).join(' '), { confirm: 'Cancel anyway' });
    }
    await closeTags(tx, herd.map((h) => h.animal.id));
    await leaveSlots(tx, actor, herd.map((h) => h.animal.id));
    for (const { animal } of herd.filter((h) => h.animal.status !== 'cancelled')) {
      await setStatus(tx, actor, animal, 'cancelled', `Booking cancelled: ${reason}`);
    }
    const [after] = await tx.update(bookings)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: actor.id, cancelReason: reason })
      .where(eq(bookings.id, id)).returning();
    await audit(tx, { actor, action: 'cancel', module: 'bookings', recordId: id, before, after });
  });
}

/** Today's bookings and pickups, for the dashboard. */

/** Numbers for the Today page. */
export async function todayCounts(db) {
  const today = manilaDay();
  const hasService = (service) => sql`count(*) filter (where exists (select 1 from ${bookingItems} where ${bookingItems.bookingId} = ${bookings.id} and ${bookingItems.service} = ${service}))`.mapWith(Number);
  const live = ne(bookings.status, 'cancelled');
  const between = (from, to) => and(gte(bookings.pickupAt, manilaMoment(from, '00:00')), lt(bookings.pickupAt, manilaMoment(to, '00:00')));
  const [[taken], [lastWeek], [pickups], [due], [owed]] = await Promise.all([
    db.select({ n: count(), order: hasService('ORDER'), labor: hasService('LABOR') }).from(bookings).where(eq(bookings.bookedOn, today)),
    db.select({ n: count() }).from(bookings).where(eq(bookings.bookedOn, addDays(today, -7))),
    db.select({ n: count() }).from(bookings).where(and(live, between(today, addDays(today, 1)))),
    db.select({ n: count() }).from(animals)
      .innerJoin(bookingItems, eq(bookingItems.id, animals.bookingItemId))
      .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
      .where(and(live, ne(animals.status, 'cancelled'), between(today, addDays(today, 7)))),
    db.select({
      centavos: sql`coalesce(sum(greatest(${totalSql()} - ${paidSql()}, 0)), 0)`.mapWith(Number),
      bookings: sql`count(*) filter (where ${totalSql()} > ${paidSql()})`.mapWith(Number),
    }).from(bookings).where(live),
  ]);
  return { today, taken, lastWeek: lastWeek.n, pickups: pickups.n, animalsThisWeek: due.n, owed };
}
