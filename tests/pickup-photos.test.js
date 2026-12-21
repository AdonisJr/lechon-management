import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { seed } from '../src/server/db/seed.js';
import { activityLogs, pickupPhotos } from '../src/server/db/schema.js';
import { read } from '../src/server/forms.js';
import { createBooking, getBooking } from '../src/server/services/bookings.js';
import { listProducts } from '../src/server/services/catalog.js';
import { finishCooking, loadSlot, markReady, saveSlot, startCooking } from '../src/server/services/cooking.js';
import { saveCustomer } from '../src/server/services/customers.js';
import {
  MAX_PHOTO_BYTES, addPhoto, photoImage, photosFor, pickupQueue, readPhoto, release, removePhoto,
} from '../src/server/services/pickup.js';
import { prepStep } from '../src/server/services/preparation.js';
import { testDb } from './helpers.js';

const { db, admin } = await testDb();
await seed(db);
const belly = (await listProducts(db)).find((p) => p.name === 'Pork belly');
const rosa = await saveCustomer(db, admin, { name: 'Rosa Diaz', phone: '09191234567' });
const slot = await saveSlot(db, admin, { name: 'Pit 1', size: 'large', capacity: 5 });
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

/** A booking of n bellies, cooked and ready for pickup. */
async function readyBooking(n) {
  const { id } = await createBooking(db, admin, {
    customer: { id: rosa.id }, pickupDay: today, pickupTime: '23:59',
    items: [{ productId: belly.id, service: 'ORDER', quantity: n, priceCentavos: 300000 }],
  });
  const herd = (await getBooking(db, id)).animals.map((a) => a.id);
  await prepStep(db, admin, { animalIds: herd, to: 'prepared' });
  await loadSlot(db, admin, { slotId: slot.id, animalIds: herd });
  await startCooking(db, admin, { slotId: slot.id, at: new Date(Date.now() - 60 * 60_000) });
  await finishCooking(db, admin, { slotId: slot.id });
  await markReady(db, admin, herd);
  return { id, herd };
}
/** A JPEG as the camera field sends it: a data URL. Only the start of a JPEG is checked, so filler will do. */
const jpeg = (size = 2000, fill = 7) => {
  const bytes = Buffer.alloc(size, fill);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return { bytes, url: `data:image/jpeg;base64,${bytes.toString('base64')}` };
};

test('a photo taken at release is kept with it, even when money is still owed', async () => {
  const { id, herd } = await readyBooking(2);
  const shot = jpeg();
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: herd, photo: shot.url }), /still owed/);
  assert.equal((await photosFor(db, [id])).length, 0, 'nothing saved before the release is confirmed');
  const { photoId } = await release(db, admin, { bookingId: id, animalIds: herd, collectedBy: 'Ben', photo: shot.url }, { force: true });
  const [photo] = await photosFor(db, [id]);
  assert.equal(photo.id, photoId);
  assert.deepEqual(photo.animalIds, herd);
  assert.equal(photo.by, admin.name);
  assert.equal(photo.bytes, shot.bytes.length);
  assert.ok((await photoImage(db, photoId)).equals(shot.bytes));
  const b = await getBooking(db, id);
  assert.deepEqual(b.animals.map((a) => a.photos.map((p) => p.id)), [[photoId], [photoId]]);
  const collected = (await pickupQueue(db)).collected.filter((c) => c.booking.id === id);
  assert.deepEqual(collected.map((c) => c.photo?.id), [photoId, photoId]);
  const [log] = await db.select().from(activityLogs).where(eq(activityLogs.action, 'photo'));
  assert.equal(log.newValues.photoId, photoId);
  assert.equal(log.newValues.image, undefined, 'the activity log never holds the image');
});

test('the photo is optional', async () => {
  const { id, herd } = await readyBooking(1);
  const { photoId } = await release(db, admin, { bookingId: id, animalIds: herd, photo: null }, { force: true });
  assert.equal(photoId, null);
  assert.equal((await photosFor(db, [id])).length, 0);
  const fd = new FormData();
  fd.set('bookingId', String(id));
  fd.set('animalIds', JSON.stringify(herd));
  assert.equal(read(fd, 'release').photo, null, 'a form without the photo field reads as no photo');
  fd.set('photo', '');
  assert.equal(read(fd, 'release').photo, null, 'an empty photo field reads as no photo');
});

test('only a real JPEG of a sensible size is kept', async () => {
  assert.equal(readPhoto(null), null);
  assert.throws(() => readPhoto('data:image/png;base64,iVBORw0KGgo='), /could not be read/);
  assert.throws(() => readPhoto(`data:image/jpeg;base64,${Buffer.alloc(500, 1).toString('base64')}`), /could not be read/);
  assert.throws(() => readPhoto('not a photo'), /could not be read/);
  assert.throws(() => readPhoto(jpeg(MAX_PHOTO_BYTES + 1).url), /too big/);
  assert.equal(readPhoto(jpeg(MAX_PHOTO_BYTES).url).length, MAX_PHOTO_BYTES);
  const { id, herd } = await readyBooking(1);
  await assert.rejects(release(db, admin, { bookingId: id, animalIds: herd, photo: 'data:image/jpeg;base64,AAAA' }, { force: true }), /could not be read/);
  assert.equal((await getBooking(db, id)).animals[0].status, 'ready_for_pickup', 'a bad photo stops the release');
});

test('a photo can be added after the release, only for animals already collected', async () => {
  const { id, herd } = await readyBooking(2);
  await release(db, admin, { bookingId: id, animalIds: [herd[0]] }, { force: true });
  await assert.rejects(addPhoto(db, admin, { bookingId: id, animalIds: [herd[0]], photo: null }), /Take a photo first/);
  await assert.rejects(addPhoto(db, admin, { bookingId: id, animalIds: [herd[1]], photo: jpeg().url }), /not collected yet/);
  const other = await readyBooking(1);
  await assert.rejects(addPhoto(db, admin, { bookingId: id, animalIds: other.herd, photo: jpeg().url }), /not on this booking/);
  const photoId = await addPhoto(db, admin, { bookingId: id, animalIds: [herd[0]], photo: jpeg(3000, 9).url });
  const b = await getBooking(db, id);
  assert.deepEqual(b.animals.map((a) => a.photos.map((p) => p.id)), [[photoId], []]);
});

test('a photo taken by mistake is removed, and its image deleted', async () => {
  const { id, herd } = await readyBooking(1);
  const { photoId } = await release(db, admin, { bookingId: id, animalIds: herd, photo: jpeg().url }, { force: true });
  await removePhoto(db, admin, photoId);
  assert.equal(await photoImage(db, photoId), null);
  assert.equal((await photosFor(db, [id])).length, 0);
  const [row] = await db.select().from(pickupPhotos).where(eq(pickupPhotos.id, photoId));
  assert.deepEqual([row.image.length, row.bytes, row.removedBy], [0, 0, admin.id]);
  await assert.rejects(removePhoto(db, admin, photoId), /already removed/);
});
