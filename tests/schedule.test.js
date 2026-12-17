import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sizeOf } from '../src/lib/animals.js';
import { addDays, manilaDay, manilaMoment } from '../src/lib/manila.js';
import { can } from '../src/lib/permissions.js';
import { seed } from '../src/server/db/seed.js';
import { read } from '../src/server/forms.js';
import { cancelBooking, createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { saveCustomer } from '../src/server/services/customers.js';
import { prepStep, undoPrep } from '../src/server/services/preparation.js';
import {
  cookingToday, daySchedule, listSlots, peakUse, saveSlot, scheduleAnimal, setSlotActive, slotFits, unschedule,
} from '../src/server/services/schedule.js';
import { advance, saveSlaughterhouse } from '../src/server/services/slaughterhouse.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const products = await listProducts(db);
const pig = products.find((p) => p.name === 'Whole pig');
const belly = products.find((p) => p.name === 'Pork belly');
const juan = await saveCustomer(db, admin, { name: 'Juan Dela Cruz', phone: '09171234567' });
await saveSlaughterhouse(db, admin, { name: 'Bunawan Slaughterhouse' });

const day = addDays(manilaDay(), 5);
const at = (time, d = day) => manilaMoment(d, time);
const book = async (items, pickupTime = '20:00', pickupDay = day) => getBooking(db, (await createBooking(db, admin, {
  customer: { id: juan.id }, pickupDay, pickupTime, items,
})).id);
const line = (p, more = {}) => ({ productId: p.id, service: 'ORDER', quantity: 1, priceCentavos: 900000, ...more });
/** Prepared freezer bellies, ready to schedule. */
async function bellies(n, pickupTime) {
  const b = await book([line(belly, { quantity: n })], pickupTime);
  await prepStep(db, admin, { animalIds: b.animals.map((a) => a.id), to: 'prepared' });
  return b.animals.map((a) => ({ ...a, bookingId: b.id }));
}
/** A whole pig taken through the slaughterhouse and prepared. */
async function preparedPig(kilos, tagNumber) {
  const b = await book([line(pig, { kilos })]);
  const [a] = b.animals;
  for (const to of ['delivered', 'received', 'slaughtered', 'ready_for_retrieval', 'retrieved']) {
    await advance(db, admin, { animalIds: [a.id], to, ...(to === 'received' ? { tagNumber } : {}) });
  }
  await prepStep(db, admin, { animalIds: [a.id], to: 'prepared' });
  return a;
}
const put = (animal, slot, time, more = {}) => scheduleAnimal(db, admin, { animalId: animal.id, slotId: slot.id, day, time, ...more });

let slot1;
let slot2;
let small;

test('staff can schedule; pig sizes follow the kilos', () => {
  assert.equal(can({ role: 'staff' }, 'schedule.manage'), true);
  assert.equal(sizeOf('slaughterhouse', 30), 'Small');
  assert.equal(sizeOf('slaughterhouse', 30.5), 'Medium');
  assert.equal(sizeOf('slaughterhouse', 45), 'Medium');
  assert.equal(sizeOf('slaughterhouse', 50), 'Large');
  assert.equal(sizeOf('storage', 60), null); // bellies have no size
  assert.equal(sizeOf('slaughterhouse', null), null);
});

test('the busiest moment counts overlapping time, not just matching starts', () => {
  const s = (from, to, units = 1) => ({ startAt: at(from), endAt: at(to), units });
  const pigAndBellies = [s('06:00', '10:00'), s('08:00', '10:00'), s('08:00', '10:00'), s('08:00', '10:00'), s('08:00', '10:00')];
  assert.equal(peakUse(pigAndBellies, at('09:00'), at('11:00')), 5); // a sixth at 9:00 would make 6
  assert.equal(peakUse(pigAndBellies, at('10:00'), at('12:00')), 0); // at 10:00 everything has finished
  assert.equal(peakUse(pigAndBellies, at('05:00'), at('07:00')), 1);
  assert.equal(peakUse([s('06:00', '07:00'), s('08:00', '09:00')], at('06:00'), at('09:00')), 1); // never at the same time
});

test('slots are listed in natural order and names are unique', async () => {
  slot2 = await saveSlot(db, admin, { name: 'Slot 2', size: 'large', capacity: 5 });
  await saveSlot(db, admin, { name: 'Slot 10', size: 'large', capacity: 5 });
  slot1 = await saveSlot(db, admin, { name: 'Slot 1', size: 'large', capacity: 5 });
  small = await saveSlot(db, admin, { name: 'Small pit', size: 'small', capacity: 2 });
  await assert.rejects(saveSlot(db, admin, { name: 'slot 1', size: 'small', capacity: 5 }), /already a slot with that name/);
  assert.deepEqual((await listSlots(db)).map((s) => s.name), ['Slot 1', 'Slot 2', 'Slot 10', 'Small pit']);
});

test('only prepared animals can be scheduled; scheduling saves the slot and times', async () => {
  const b = await book([line(belly)]);
  const [a] = b.animals;
  await assert.rejects(put(a, slot1, '08:00'), /in storage\. Only prepared animals can be scheduled/);
  await prepStep(db, admin, { animalIds: [a.id], to: 'prepared' });
  await put(a, slot1, '08:00');
  const now = (await getBooking(db, b.id)).animals[0];
  assert.equal(now.status, 'scheduled');
  assert.equal(now.schedule.slotName, 'Slot 1');
  assert.equal(now.schedule.startAt.getTime(), at('08:00').getTime());
  assert.equal(now.schedule.endAt.getTime(), at('08:00').getTime() + belly.cookingMinutes * 60_000);
  assert.match(now.history.at(-1).remarks, /^Slot 1, 8:00/);
  await assert.rejects(undoPrep(db, admin, a.id), /no preparation step to undo/); // scheduled now
  await assert.rejects(put(a, slot2, '09:00'), /scheduled\. Only prepared/);
});

test('a slot never holds more than its capacity at one moment', async () => {
  const four = await bellies(4);
  for (const a of four) await put(a, slot1, '08:30'); // with the 8:00 belly, 5 overlap
  const [sixth] = await bellies(1);
  await assert.rejects(put(sixth, slot1, '09:00'), /Slot 1 is full at some point .* \(5 of 5\)/);
  const fits = await slotFits(db, { start: at('09:00'), end: at('11:00') });
  assert.deepEqual(fits.find((s) => s.id === slot1.id), { id: slot1.id, name: 'Slot 1', size: 'large', capacity: 5, used: 5, fits: false });
  assert.equal(fits.find((s) => s.id === slot2.id).fits, true);
  await put(sixth, slot2, '09:00'); // another slot is fine
  const [later] = await bellies(1);
  const free = new Date(Math.max(...(await daySchedule(db, day)).slots.find((s) => s.id === slot1.id).entries.map((e) => e.schedule.endAt.getTime())));
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(free);
  await put(later, slot1, hhmm); // starting right when the others finish fits
});

test('finishing after pickup, or a large pig in a small slot, asks to confirm', async () => {
  const [late] = await bellies(1, '09:00');
  await assert.rejects(put(late, slot2, '08:30'), (e) => e.confirm === 'Schedule anyway' && /after the 9:00 AM pickup/.test(e.message));
  await put(late, slot2, '08:30', { force: true });

  const big = await preparedPig(55, 'L-1');
  await assert.rejects(put(big, small, '06:00'), (e) => e.confirm && /marked small and this is a large pig/.test(e.message));
  const medium = await preparedPig(35, 'M-1');
  await put(medium, small, '06:00'); // only large pigs warn
});

test('a different cooking time is saved and noted', async () => {
  const [a] = await bellies(1);
  await put(a, slot2, '14:00', { minutes: belly.cookingMinutes + 60 });
  const now = (await getBooking(db, a.bookingId)).animals[0];
  assert.equal(now.schedule.endAt.getTime() - now.schedule.startAt.getTime(), (belly.cookingMinutes + 60) * 60_000);
  assert.match(now.history.at(-1).remarks, /cooking time .* instead of/);
});

test('taking an animal off the schedule frees its place; cancelling a booking does too', async () => {
  const pair = await bellies(2);
  await put(pair[0], small, '12:00');
  await put(pair[1], small, '12:00');
  const [third] = await bellies(1);
  await assert.rejects(put(third, small, '12:30'), /Small pit is full/);
  await unschedule(db, admin, pair[0].id);
  await put(third, small, '12:30');
  await assert.rejects(unschedule(db, admin, pair[0].id), /not waiting in a slot/);

  const b = await book([line(belly)]);
  await prepStep(db, admin, { animalIds: [b.animals[0].id], to: 'prepared' });
  await put(b.animals[0], slot2, '20:30', { force: true });
  await cancelBooking(db, admin, b.id, 'Changed plans');
  assert.ok(!(await daySchedule(db, day)).slots.flatMap((s) => s.entries).some((e) => e.code === b.animals[0].code));
});

test('inactive slots cannot take new work but still show the work they have', async () => {
  const [a] = await bellies(1);
  await setSlotActive(db, admin, small.id, false);
  await assert.rejects(put(a, small, '16:00'), /not in use/);
  const view = await daySchedule(db, day);
  assert.ok(view.slots.some((s) => s.id === small.id)); // it has work that day
  assert.ok(view.slots.some((s) => s.name === 'Slot 10')); // active, so it shows, even if empty
  assert.ok(!(await slotFits(db, { start: at('16:00'), end: at('18:00') })).some((s) => s.id === small.id));
});

test('the day view includes cooking that started the day before', async () => {
  const [a] = await bellies(1, '04:00');
  const before = addDays(day, -1);
  await scheduleAnimal(db, admin, { animalId: a.id, slotId: slot1.id, day: before, time: '23:00', force: true });
  assert.ok((await daySchedule(db, day)).slots.find((s) => s.id === slot1.id).entries.some((e) => e.code === a.code));
  assert.ok((await daySchedule(db, before)).slots.find((s) => s.id === slot1.id).entries.some((e) => e.code === a.code));
  assert.equal(typeof await cookingToday(db), 'number');
});

test('the schedule form reads the confirm button and the slot', () => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ animalId: '3', slotId: '2', day: '2026-12-24', time: '08:00', minutes: '240', force: '1' })) fd.set(k, v);
  assert.deepEqual(read(fd, 'schedule'), { animalId: 3, slotId: 2, day: '2026-12-24', time: '08:00', minutes: 240, force: true });
  fd.delete('force');
  fd.set('slotId', '');
  assert.throws(() => read(fd, 'schedule'), /Pick a slot/);
});

