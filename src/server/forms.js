import { z } from 'zod';
import { isDay, isTime } from '../lib/manila.js';
import { parsePesos } from '../lib/money.js';
import { roles } from '../lib/permissions.js';

// Form fields arrive as text. These turn them into checked values, with messages people can act on.
// A field left off the form arrives as undefined: treat it as blank.
const blank = (v) => v ?? '';
const text = (label, max) => z.preprocess(blank, z.string().trim().min(1, `${label} is required.`).max(max, `${label} is too long.`));
const optional = (label, max) => z.preprocess(blank, z.string().trim().max(max, `${label} is too long.`)).transform((v) => v || null);
const fields = (fd) => Object.fromEntries([...fd.keys()].map((k) => [k, fd.getAll(k).length > 1 ? fd.getAll(k) : fd.get(k)]));
const box = z.preprocess((v) => v === 'on' || v === 'true', z.boolean());
const id = z.coerce.number().int().positive();
// A choice that may be left empty, or left off the form entirely.
const optionalId = z.preprocess((v) => v ?? '', z.union([id, z.literal('')])).transform((v) => v || null);
// A pickup photo as a JPEG data URL from the camera field; the service checks it is really a JPEG.
const photo = z.preprocess(blank, z.string().max(600_000, 'That photo is too big. Take it again.')).transform((v) => v || null);
const email = z.string().trim().toLowerCase().email('Enter a valid email.');
const pesos = (label) => z.union([z.string(), z.number()]).transform((v, c) => {
  const n = parsePesos(String(v));
  if (n === null) c.addIssue({ code: 'custom', message: `Enter ${label} in pesos, for example 9000.` });
  return n;
});
// A price that may be left blank when it is not known yet, such as LABOR before the pig is weighed: saved as 0.
const laterPesos = (label) => z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v, c) => {
  const t = String(v ?? '').trim();
  if (!t) return 0;
  const n = parsePesos(t);
  if (n === null) c.addIssue({ code: 'custom', message: `Enter ${label} in pesos, for example 9000, or leave it blank.` });
  return n;
});
const kilos = z.union([z.string(), z.number(), z.null()]).transform((v, c) => {
  const t = String(v ?? '').trim();
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t) || !(Number(t) > 0 && Number(t) <= 1000)) c.addIssue({ code: 'custom', message: 'Kilos must be a number above 0.' });
  return Number(t);
});
const pickup = {
  pickupDay: z.string().refine(isDay, 'Pick the pickup date.'),
  pickupTime: z.string().refine(isTime, 'Pick the pickup time.'),
  notes: optional('Notes', 1000),
};
const item = z.object({
  productId: id,
  service: z.enum(['ORDER', 'LABOR'], { message: 'Pick ORDER or LABOR for each item.' }),
  packageId: z.union([id, z.literal(''), z.null()]).transform((v) => v || null),
  kilos,
  price: laterPesos('each price'),
  notes: optional('Item notes', 300),
  // A walk-in that came already slaughtered: where it starts, and its tag. Only New booking sends these.
  start: z.preprocess((v) => v || 'normal', z.enum(['normal', 'slaughtered', 'ready'], { message: 'Pick where each item starts.' })),
  tag: optional('Tag', 40),
  slaughterhouseId: optionalId,
}).transform(({ price, ...rest }) => ({ ...rest, priceCentavos: price }));
// An extra charge on a booking, such as cooking the intestines.
const charge = z.object({
  label: text('What the extra charge is for', 80),
  amount: pesos('the extra charge').refine((n) => n === null || n > 0, 'An extra charge must be more than zero.'),
}).transform(({ amount, ...rest }) => ({ ...rest, amountCentavos: amount }));
// A fixed discount in pesos; blank is none.
const discount = z.preprocess(blank, z.string().trim()).transform((v, c) => {
  if (!v) return 0;
  const n = parsePesos(v);
  if (n === null) c.addIssue({ code: 'custom', message: 'Enter the discount in pesos, for example 100.' });
  return n;
});
const json = (schema) => z.string().transform((v, c) => {
  try { return JSON.parse(v); } catch { c.addIssue({ code: 'custom', message: 'The form could not be read. Reload the page.' }); return z.NEVER; }
}).pipe(schema);
const password = z.string().min(8, 'Passwords need at least 8 characters.').max(200, 'That password is too long.');

const schemas = {
  login: z.object({ email: z.string().trim(), password: z.string().min(1, 'Enter your password.') }),
  customer: z.object({
    name: text('Name', 100),
    phone: optional('Phone', 40),
    address: optional('Address', 300),
    notes: optional('Notes', 1000),
  }),
  product: z.object({
    name: text('Name', 60),
    description: optional('Description', 500),
    cookingMinutes: z.coerce.number({ message: 'Cooking time must be a number.' }).int('Cooking time must be whole minutes.')
      .min(1, 'Cooking time must be at least 1 minute.').max(1440, 'Cooking time cannot be over 24 hours.'),
    needsSlaughterhouse: box,
    laborByWeight: box,
  }),
  package: z.object({
    service: z.enum(['ORDER', 'LABOR'], { message: 'Pick ORDER or LABOR.' }),
    kilos: z.string().trim().transform((v, c) => {
      if (!v) return null;
      const n = Number(v);
      if (!(n > 0 && n <= 1000) || !/^\d+(\.\d{1,2})?$/.test(v)) c.addIssue({ code: 'custom', message: 'Kilos must be a number above 0.' });
      return n;
    }),
    price: z.string().transform((v, c) => {
      const n = parsePesos(v);
      if (n === null) c.addIssue({ code: 'custom', message: 'Enter the price in pesos, for example 9000.' });
      return n;
    }),
  }),
  settings: z.object({
    businessName: text('Business name', 80),
    requireFullPaymentBeforePickup: box,
    slaughterDaysBefore: z.coerce.number({ message: 'Days before pickup must be a number.' }).int('Use whole days.')
      .min(0, 'Use 0 or more days.').max(7, 'Use 7 days or fewer.'),
    laborMinimum: pesos('the LABOR minimum'),
    laborMinimumKilos: z.coerce.number({ message: 'Kilos for the minimum must be a number.' }).positive('Kilos for the minimum must be above 0.').max(1000, 'Use 1000 kg or fewer.'),
    laborPerKilo: pesos('the LABOR price per kilo'),
  }).transform(({ laborMinimum, laborPerKilo, ...rest }) => ({ ...rest, laborMinimumCentavos: laborMinimum, laborPerKiloCentavos: laborPerKilo })),
  slaughterhouse: z.object({ name: text('Name', 80), address: optional('Address', 200), contactNumber: optional('Contact number', 40) }),
  step: z.object({
    to: z.enum(['delivered', 'received', 'slaughtered', 'ready_for_retrieval', 'retrieved', 'in_storage'], { message: 'Refresh the page and try again.' }),
    animalIds: json(z.array(id).min(1, 'Pick at least one animal.').max(100, 'Pick at most 100 animals at a time.')),
    slaughterhouseId: optionalId,
    deliveredByName: optional('Delivered by', 80),
    tagNumber: optional('Tag number', 30),
    remarks: optional('Note', 300),
  }),
  prepStep: z.object({
    to: z.enum(['preparing', 'prepared'], { message: 'Refresh the page and try again.' }),
    animalIds: json(z.array(id).min(1, 'Pick at least one animal.').max(100, 'Pick at most 100 animals at a time.')),
    staffId: optionalId,
    notes: optional('Note', 300),
  }),
  slot: z.object({
    name: text('Name', 40),
    size: z.enum(['small', 'large'], { message: 'Pick small or large.' }),
    capacity: z.coerce.number().int('Capacity must be a whole number.').min(1, 'Capacity must be at least 1.').max(50, 'Capacity can be at most 50.'),
    notes: optional('Notes', 200),
  }),
  load: z.object({
    slotId: z.preprocess(blank, z.coerce.number({ message: 'Pick a slot.' }).int().positive('Pick a slot.')),
    animalIds: json(z.array(id).min(1, 'Pick at least one animal.').max(50, 'Pick fewer animals.')),
  }),
  move: z.object({
    animalId: id,
    toSlotId: z.preprocess(blank, z.coerce.number({ message: 'Pick the slot to move it to.' }).int().positive('Pick the slot to move it to.')),
  }),
  release: z.object({
    bookingId: id,
    animalIds: json(z.array(id).min(1, 'Pick at least one animal to release.').max(50, 'Pick fewer animals.')),
    collectedBy: optional('Collected by', 80),
    notes: optional('Note', 300),
    photo,
  }),
  photo: z.object({
    bookingId: id,
    animalIds: json(z.array(id).min(1, 'Pick the animal the photo is for.').max(50, 'Pick fewer animals.')),
    photo,
  }),
  notice: z.object({
    bookingId: id,
    method: z.enum(['call', 'text', 'chat', 'in_person'], { message: 'Pick how the customer was told.' }),
    notes: optional('Note', 300),
  }),
  cookTime: z.object({
    slotId: id,
    // Left empty: now. Otherwise a time earlier today, for when someone forgot to tap.
    time: z.preprocess(blank, z.union([z.literal(''), z.string().refine(isTime, 'Enter the time as HH:MM.')])).transform((v) => v || null),
    notes: optional('Note', 300),
  }),
  paymentMethod: z.object({ name: text('Name', 40) }),
  newUser: z.object({ name: text('Name', 80), email, role: z.enum(Object.keys(roles), { message: 'Pick a role.' }), password }),
  user: z.object({ name: text('Name', 80), email, role: z.enum(Object.keys(roles), { message: 'Pick a role.' }), active: box }),
  newPassword: z.object({ password }),
  booking: z.object({
    ...pickup,
    customerId: optionalId,
    customerName: optional('Customer name', 100),
    customerPhone: optional('Phone', 40),
    items: json(z.array(item).min(1, 'Add at least one item.').max(50, 'A booking can have at most 50 items.')),
    deposit: z.string().trim().transform((v, c) => {
      if (!v) return 0;
      const n = parsePesos(v);
      if (n === null) c.addIssue({ code: 'custom', message: 'Enter the deposit in pesos.' });
      return n;
    }),
    depositMethodId: optionalId,
    depositReference: optional('Reference', 80),
    charges: z.preprocess((v) => v ?? '[]', json(z.array(charge).max(20, 'A booking can have at most 20 extra charges.'))),
    discount,
  }).superRefine((v, c) => {
    if (!v.customerId && !v.customerName) c.addIssue({ code: 'custom', message: 'Pick a customer or enter a new one.' });
    if (v.deposit && !v.depositMethodId) c.addIssue({ code: 'custom', message: 'Pick how the deposit was paid.' });
  }),
  bookingDetails: z.object(pickup),
  moveAhead: z.object({
    id,
    to: z.enum(['retrieved', 'in_storage', 'prepared', 'ready_for_pickup'], { message: 'Pick where to move it.' }),
    tag: optional('Tag', 40),
    slaughterhouseId: optionalId,
    notes: optional('Note', 300),
  }),
  setTag: z.object({ id, tag: text('Tag', 40) }),
  discount: z.object({ discount }),
  charge,
  item,
  itemEdit: z.object({ kilos, price: laterPesos('the price'), notes: optional('Item notes', 300) }),
  payment: z.object({
    amount: pesos('the amount').refine((n) => n === null || n > 0, 'The amount must be more than zero.'),
    methodId: id,
    reference: optional('Reference', 80),
  }),
  reason: z.object({ reason: text('A reason', 300) }),
  ownPassword: z.object({ current: z.string().min(1, 'Enter your current password.'), password }),
};

/** Parse a form against one of the schemas above. Throws ZodError, which run() turns into a message. */
export const read = (fd, schema) => schemas[schema].parse(fields(fd));
export const readId = (value) => id.parse(value);
