import { sql } from 'drizzle-orm';
import {
  boolean, check, customType, date, index, integer, jsonb, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';

// Conventions: money is whole centavos, times are timestamptz, calendar days are
// 'YYYY-MM-DD' dates in Manila.
const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const time = () => timestamp({ withTimezone: true });
const createdAt = () => time().notNull().defaultNow();
const updatedAt = () => time().notNull().defaultNow().$onUpdate(() => new Date());

export const roleEnum = pgEnum('role', ['admin', 'staff', 'front_desk']); // front_desk: bookings, customers, payments and the slaughterhouse
export const serviceEnum = pgEnum('service_type', ['ORDER', 'LABOR']);
export const bookingStatusEnum = pgEnum('booking_status', ['open', 'partially_completed', 'completed', 'cancelled']);
export const animalRouteEnum = pgEnum('animal_route', ['slaughterhouse', 'storage']);
export const animalStatusEnum = pgEnum('animal_status', [
  'awaiting_delivery', 'delivered', 'received', 'slaughtered', 'ready_for_retrieval', 'retrieved', 'in_storage',
  'preparing', 'prepared', 'scheduled', 'cooking', 'cooked', 'ready_for_pickup', 'collected', 'cancelled',
]);
export const paymentKindEnum = pgEnum('payment_kind', ['deposit', 'payment']);

export const users = pgTable('users', {
  id: id(),
  name: text().notNull(),
  email: text().notNull(), // always stored in lower case
  passwordHash: text().notNull(),
  role: roleEnum().notNull().default('staff'),
  active: boolean().notNull().default(true),
  failedLogins: integer().notNull().default(0),
  lockedUntil: time(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('users_email_key').on(t.email)]);

export const sessions = pgTable('sessions', {
  id: text().primaryKey(), // SHA-256 of the cookie, so a database leak cannot be used to log in
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: time().notNull(),
  createdAt: createdAt(),
}, (t) => [index('sessions_user_idx').on(t.userId)]);

export const activityLogs = pgTable('activity_logs', {
  id: id(),
  userId: integer().references(() => users.id),
  action: text().notNull(),
  module: text().notNull(),
  recordId: text(),
  oldValues: jsonb(),
  newValues: jsonb(),
  createdAt: createdAt(),
}, (t) => [index('activity_record_idx').on(t.module, t.recordId), index('activity_created_idx').on(t.createdAt)]);

export const customers = pgTable('customers', {
  id: id(),
  name: text().notNull(),
  phone: text(),
  phoneKey: text(), // digits only, used for search and duplicate checks
  address: text(),
  notes: text(),
  deletedAt: time(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('customers_name_idx').on(t.name), index('customers_phone_idx').on(t.phoneKey)]);

export const products = pgTable('products', {
  id: id(),
  name: text().notNull(),
  description: text(),
  needsSlaughterhouse: boolean().notNull().default(true),
  laborByWeight: boolean().notNull().default(false), // LABOR priced from the kilos with the rates in Settings (whole pig)
  cookingMinutes: integer().notNull(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('products_name_key').on(sql`lower(${t.name})`),
  check('products_minutes_positive', sql`${t.cookingMinutes} > 0`),
]);

export const packages = pgTable('packages', {
  id: id(),
  productId: integer().notNull().references(() => products.id),
  service: serviceEnum().notNull(),
  kilos: numeric({ precision: 6, scale: 2, mode: 'number' }),
  priceCentavos: integer().notNull(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('packages_product_idx').on(t.productId),
  check('packages_price_valid', sql`${t.priceCentavos} >= 0`),
  check('packages_kilos_valid', sql`${t.kilos} is null or ${t.kilos} > 0`),
]);


export const paymentMethods = pgTable('payment_methods', {
  id: id(),
  name: text().notNull(),
  active: boolean().notNull().default(true),
}, (t) => [uniqueIndex('payment_methods_name_key').on(sql`lower(${t.name})`)]);

export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedBy: integer().references(() => users.id),
  updatedAt: updatedAt(),
});

// LCH-2026-0001 style numbers: one counter per year, bumped atomically.
export const bookingCounters = pgTable('booking_counters', {
  year: integer().primaryKey(),
  last: integer().notNull(),
});

export const bookings = pgTable('bookings', {
  id: id(),
  number: text().notNull(),
  customerId: integer().notNull().references(() => customers.id),
  bookedOn: date().notNull(),
  pickupAt: time().notNull(),
  status: bookingStatusEnum().notNull().default('open'),
  notes: text(),
  discountCentavos: integer().notNull().default(0), // a fixed amount off the whole booking
  createdBy: integer().notNull().references(() => users.id),
  cancelledAt: time(),
  cancelledBy: integer().references(() => users.id),
  cancelReason: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('bookings_number_key').on(t.number),
  index('bookings_customer_idx').on(t.customerId),
  index('bookings_pickup_idx').on(t.pickupAt),
  index('bookings_booked_idx').on(t.bookedOn),
  check('bookings_discount_valid', sql`${t.discountCentavos} >= 0`),
]);

// Extra charges on a booking, such as cooking the intestines. Removed ones are kept, marked, and not charged.
export const bookingCharges = pgTable('booking_charges', {
  id: id(),
  bookingId: integer().notNull().references(() => bookings.id),
  label: text().notNull(),
  amountCentavos: integer().notNull(),
  createdBy: integer().notNull().references(() => users.id),
  createdAt: createdAt(),
  removedAt: time(),
  removedBy: integer().references(() => users.id),
}, (t) => [
  index('booking_charges_booking_idx').on(t.bookingId),
  check('booking_charges_amount_positive', sql`${t.amountCentavos} > 0`),
]);

// The price is copied from the package when booked, so later price changes never alter a booking.
export const bookingItems = pgTable('booking_items', {
  id: id(),
  bookingId: integer().notNull().references(() => bookings.id),
  productId: integer().notNull().references(() => products.id),
  service: serviceEnum().notNull(),
  packageId: integer().references(() => packages.id),
  kilos: numeric({ precision: 6, scale: 2, mode: 'number' }),
  listPriceCentavos: integer(), // the package price at booking time, kept to show any adjustment
  unitPriceCentavos: integer().notNull(),
  quantity: integer().notNull(),
  notes: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('booking_items_booking_idx').on(t.bookingId),
  check('booking_items_quantity', sql`${t.quantity} between 1 and 50`),
  check('booking_items_price', sql`${t.unitPriceCentavos} >= 0`),
]);

// One row per physical animal or separately tracked product. The centre of all tracking.
export const animals = pgTable('animals', {
  id: id(),
  code: text().generatedAlwaysAs(sql`'A-' || lpad(id::text, 4, '0')`),
  bookingItemId: integer().notNull().references(() => bookingItems.id),
  unitNumber: integer().notNull(),
  route: animalRouteEnum().notNull(), // copied from the product when booked
  status: animalStatusEnum().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('animals_item_unit_key').on(t.bookingItemId, t.unitNumber),
  index('animals_status_idx').on(t.status),
]);

export const animalStatusHistory = pgTable('animal_status_history', {
  id: id(),
  animalId: integer().notNull().references(() => animals.id),
  fromStatus: animalStatusEnum(),
  toStatus: animalStatusEnum().notNull(),
  userId: integer().references(() => users.id),
  remarks: text(),
  createdAt: createdAt(),
}, (t) => [index('animal_history_animal_idx').on(t.animalId)]);

// Never deleted. A mistake is voided, with who and why (LCH-29).
export const payments = pgTable('payments', {
  id: id(),
  bookingId: integer().notNull().references(() => bookings.id),
  methodId: integer().notNull().references(() => paymentMethods.id),
  kind: paymentKindEnum().notNull().default('payment'),
  amountCentavos: integer().notNull(),
  reference: text(),
  paidAt: time().notNull().defaultNow(),
  receivedBy: integer().notNull().references(() => users.id),
  voidedAt: time(),
  voidedBy: integer().references(() => users.id),
  voidReason: text(),
  createdAt: createdAt(),
}, (t) => [
  index('payments_booking_idx').on(t.bookingId),
  index('payments_paid_idx').on(t.paidAt),
  check('payments_amount_positive', sql`${t.amountCentavos} > 0`),
]);

// ---- Slaughterhouse (Phase 3) ----

export const deliveredByEnum = pgEnum('delivered_by', ['business', 'customer']);

export const slaughterhouses = pgTable('slaughterhouses', {
  id: id(),
  name: text().notNull().unique(),
  address: text(),
  contactNumber: text(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// One trip of an animal through a slaughterhouse. Undoing "delivered" voids the trip instead of deleting it.
// The slaughterhouse's own tag is unique there while the tag is open; it closes when the meat is retrieved
// or the animal is removed, and then the slaughterhouse may reuse the number.
export const slaughterhouseRecords = pgTable('slaughterhouse_records', {
  id: id(),
  animalId: integer().notNull().references(() => animals.id),
  slaughterhouseId: integer().notNull().references(() => slaughterhouses.id),
  tagNumber: text(),
  deliveredByType: deliveredByEnum().notNull(),
  deliveredByName: text(),
  deliveredAt: time().notNull(),
  receivedAt: time(),
  receivedBy: integer().references(() => users.id),
  slaughteredAt: time(),
  readyAt: time(),
  retrievedAt: time(),
  tagClosedAt: time(),
  voidedAt: time(),
  notes: text(),
  createdBy: integer().notNull().references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('slaughter_records_one_trip').on(t.animalId).where(sql`${t.voidedAt} is null`),
  uniqueIndex('slaughter_records_open_tag').on(t.slaughterhouseId, t.tagNumber)
    .where(sql`${t.tagNumber} is not null and ${t.tagClosedAt} is null and ${t.voidedAt} is null`),
  index('slaughter_records_house_idx').on(t.slaughterhouseId),
]);

// One per animal while not voided. Start and finish save the time and who; undo voids or reopens it (LCH-19).
export const preparationRecords = pgTable('preparation_records', {
  id: id(),
  animalId: integer().notNull().references(() => animals.id),
  staffId: integer().notNull().references(() => users.id), // who prepares it
  startedAt: time().notNull(),
  startedBy: integer().notNull().references(() => users.id), // who recorded the start
  finishedAt: time(),
  finishedBy: integer().references(() => users.id),
  notes: text(),
  voidedAt: time(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('preparation_records_one_open').on(t.animalId).where(sql`${t.voidedAt} is null`),
  index('preparation_records_staff_idx').on(t.staffId),
]);

export const slotSizeEnum = pgEnum('slot_size', ['small', 'large']);

// Roasting slots (pits, spits, roasters). The size is a note for staff, not a rule (LCH-20).
export const cookingSlots = pgTable('cooking_slots', {
  id: id(),
  name: text().notNull(),
  size: slotSizeEnum().notNull().default('large'),
  capacity: integer().notNull().default(5), // units cooking at the same moment
  notes: text(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('cooking_slots_name_key').on(sql`lower(${t.name})`),
  check('cooking_slots_capacity', sql`${t.capacity} between 1 and 50`),
]);

// One load of a slot: animals are put in, cooking starts, then it finishes and the slot is free again (LCH-25).
// Loading while started_at is empty, cooking until finished_at is set. Emptied before starting: voided_at.
export const cookingRuns = pgTable('cooking_runs', {
  id: id(),
  slotId: integer().notNull().references(() => cookingSlots.id),
  createdBy: integer().notNull().references(() => users.id),
  startedAt: time(),
  startedBy: integer().references(() => users.id),
  finishedAt: time(),
  finishedBy: integer().references(() => users.id),
  notes: text(),
  voidedAt: time(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('cooking_runs_one_open_per_slot').on(t.slotId).where(sql`${t.finishedAt} is null and ${t.voidedAt} is null`),
  index('cooking_runs_slot_started_idx').on(t.slotId, t.startedAt),
  check('cooking_runs_order', sql`${t.finishedAt} is null or (${t.startedAt} is not null and ${t.finishedAt} >= ${t.startedAt})`),
]);

// The animals in a run, each with its own times. An animal leaves a run one of three ways: taken out before
// cooking or its booking cancelled (removed_at), done early or with the rest (finished_at), or moved to another
// slot (moved_at, moved_to_run_id). started_at is when the animal itself began cooking, kept when it is moved.
export const cookingRunItems = pgTable('cooking_run_items', {
  id: id(),
  runId: integer().notNull().references(() => cookingRuns.id),
  animalId: integer().notNull().references(() => animals.id),
  addedBy: integer().notNull().references(() => users.id),
  startedAt: time(),
  finishedAt: time(),
  finishedBy: integer().references(() => users.id),
  movedAt: time(),
  movedToRunId: integer().references(() => cookingRuns.id),
  movedBy: integer().references(() => users.id),
  removedAt: time(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('cooking_run_items_one_active').on(t.animalId)
    .where(sql`${t.removedAt} is null and ${t.movedAt} is null and ${t.finishedAt} is null`),
  index('cooking_run_items_run_idx').on(t.runId),
  index('cooking_run_items_animal_idx').on(t.animalId),
]);

// Pickup (LCH-26): staff record that they told the customer the order is ready. SMS is a later feature.
export const noticeMethodEnum = pgEnum('notice_method', ['call', 'text', 'chat', 'in_person']);
export const pickupNotices = pgTable('pickup_notices', {
  id: id(),
  bookingId: integer().notNull().references(() => bookings.id),
  method: noticeMethodEnum().notNull(),
  notes: text(),
  userId: integer().notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index('pickup_notices_booking_idx').on(t.bookingId)]);

// Pickup photos: an optional picture of whoever collected, taken at the counter to track who picked up.
// The phone shrinks each one to a small JPEG first; it is kept here because the app has no file storage.
// Lists never select image: only the photo route reads it.
const bytea = customType({ dataType: () => 'bytea', fromDriver: (v) => Buffer.from(v) });
export const pickupPhotos = pgTable('pickup_photos', {
  id: id(),
  bookingId: integer().notNull().references(() => bookings.id),
  animalIds: integer().array().notNull(), // the animals released with it
  image: bytea().notNull(),
  bytes: integer().notNull(),
  userId: integer().notNull().references(() => users.id),
  createdAt: createdAt(),
  removedAt: time(), // taken by mistake; the image is cleared
  removedBy: integer().references(() => users.id),
}, (t) => [index('pickup_photos_booking_idx').on(t.bookingId)]);
