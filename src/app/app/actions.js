'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { manilaDay, manilaMoment } from '@/lib/manila';
import { run } from '@/server/action';
import { getDb } from '@/server/db/client';
import { UserError } from '@/server/errors';
import { read, readId } from '@/server/forms';
import { SESSION_COOKIE } from '@/server/session';
import { logIn, logOut } from '@/server/services/auth';
import * as bookings from '@/server/services/bookings';
import * as catalog from '@/server/services/catalog';
import * as charges from '@/server/services/charges';
import * as customers from '@/server/services/customers';
import { moveAhead } from '@/server/services/jump';
import { recordPayment } from '@/server/services/payments';
import * as cooking from '@/server/services/cooking';
import * as pickup from '@/server/services/pickup';
import * as prep from '@/server/services/preparation';
import * as settings from '@/server/services/settings';
import * as slaughter from '@/server/services/slaughterhouse';
import * as users from '@/server/services/users';

export async function logInAction(fd) {
  try {
    const { token, expiresAt } = await logIn(getDb(), read(fd, 'login'));
    (await cookies()).set(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires: expiresAt, path: '/',
    });
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    if (error?.name === 'ZodError') return { error: 'Enter your email and password.' };
    console.error(error);
    return { error: 'Could not log in right now. Try again.' };
  }
  return { ok: true, to: '/app' };
}

export async function logOutAction() {
  const jar = await cookies();
  await logOut(getDb(), jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
  redirect('/login');
}

export const saveCustomerAction = async (fd) => run('customers.manage', async (db, user) => {
  const id = fd.get('id') ? readId(fd.get('id')) : undefined;
  const saved = await customers.saveCustomer(db, user, { id, ...read(fd, 'customer') }, { force: fd.get('force') === '1' });
  return id ? { message: 'Saved.' } : { to: `/app/customers/${saved.id}` };
});

export const removeCustomerAction = async (fd) => run('customers.manage', async (db, user) => {
  await customers.removeCustomer(db, user, readId(fd.get('id')));
  return { to: '/app/customers' };
});

export const saveProductAction = async (fd) => run('settings.manage', async (db, user) => {
  const id = fd.get('id') ? readId(fd.get('id')) : undefined;
  const saved = await catalog.saveProduct(db, user, { id, ...read(fd, 'product') });
  return id ? { message: 'Saved.' } : { to: `/app/settings/products/${saved.id}` };
});

export const savePackageAction = async (fd) => run('settings.manage', async (db, user) => {
  const { price, ...values } = read(fd, 'package');
  const id = fd.get('id') ? readId(fd.get('id')) : undefined;
  await catalog.savePackage(db, user, { id, productId: readId(fd.get('productId')), ...values, priceCentavos: price });
  return { message: id ? 'Saved.' : 'Package added.' };
});

export const toggleProductAction = async (fd) => run('settings.manage', async (db, user) => {
  const active = fd.get('active') === 'true';
  await catalog.setProductActive(db, user, readId(fd.get('id')), active);
  return {}; // the button and badge show the new state
});

export const togglePackageAction = async (fd) => run('settings.manage', async (db, user) => {
  const active = fd.get('active') === 'true';
  await catalog.setPackageActive(db, user, readId(fd.get('id')), active);
  return {};
});

export const saveSettingsAction = async (fd) => run('settings.manage', async (db, user) => {
  await settings.saveSettings(db, user, read(fd, 'settings'));
  return { message: 'Saved.' };
});

export const addPaymentMethodAction = async (fd) => run('settings.manage', async (db, user) => {
  await settings.addPaymentMethod(db, user, read(fd, 'paymentMethod').name);
  return { message: 'Added.' };
});

export const togglePaymentMethodAction = async (fd) => run('settings.manage', async (db, user) => {
  await settings.setPaymentMethodActive(db, user, readId(fd.get('id')), fd.get('active') === 'true');
  return {};
});

export const createUserAction = async (fd) => run('users.manage', async (db, user) => {
  const created = await users.createUser(db, user, read(fd, 'newUser'));
  return { to: `/app/users/${created.id}` };
});

export const updateUserAction = async (fd) => run('users.manage', async (db, user) => {
  await users.updateUser(db, user, readId(fd.get('id')), read(fd, 'user'));
  return { message: 'Saved.' };
});

export const resetPasswordAction = async (fd) => run('users.manage', async (db, user) => {
  const { password } = read(fd, 'newPassword');
  await users.resetPassword(db, user, readId(fd.get('id')), password);
  return { message: 'Password changed. They have been logged out everywhere.' };
});

export const changeOwnPasswordAction = async (fd) => run('dashboard.view', async (db, user) => {
  await users.changeOwnPassword(db, user, read(fd, 'ownPassword'));
  return { message: 'Password changed. Log in again with the new one.', to: '/login' };
});

export const findCustomersAction = async (q) => run('bookings.manage', async (db) => {
  const { rows } = await customers.listCustomers(db, { q: String(q ?? '').slice(0, 100) });
  return { rows: rows.slice(0, 8).map((c) => ({ id: c.id, name: c.name, phone: c.phone })) };
});

export const createBookingAction = async (fd) => run('bookings.manage', async (db, user) => {
  const v = read(fd, 'booking');
  const booking = await bookings.createBooking(db, user, {
    customer: v.customerId ? { id: v.customerId } : { name: v.customerName, phone: v.customerPhone },
    pickupDay: v.pickupDay, pickupTime: v.pickupTime, notes: v.notes, items: v.items,
    deposit: v.deposit ? { amountCentavos: v.deposit, methodId: v.depositMethodId, reference: v.depositReference } : null,
    charges: v.charges, discountCentavos: v.discount,
  }, { force: fd.get('force') === '1' });
  // Back to the list, which says it was saved and links to it.
  return { to: `/app/bookings?saved=${booking.id}&n=${encodeURIComponent(booking.number)}` };
});

/** From the booking page: move one animal ahead, such as straight to ready to cook. */
export const moveAheadAction = async (fd) => run('bookings.manage', async (db, user) => {
  const v = read(fd, 'moveAhead');
  const { code } = await moveAhead(db, user, { animalId: v.id, to: v.to, tagNumber: v.tag, slaughterhouseId: v.slaughterhouseId, notes: v.notes });
  return { message: `${code} moved.` };
});

/** From the booking page: add or fix the slaughterhouse tag on an animal, at any step after delivery. */
export const setTagAction = async (fd) => run('bookings.manage', async (db, user) => {
  const v = read(fd, 'setTag');
  const { code, tag } = await slaughter.setTag(db, user, { animalId: v.id, tagNumber: v.tag });
  return { message: `${code} is tagged ${tag}.` };
});

export const updateBookingAction = async (fd) => run('bookings.manage', async (db, user) => {
  await bookings.updateBookingDetails(db, user, readId(fd.get('id')), read(fd, 'bookingDetails'));
  return { message: 'Saved.' };
});

export const updateItemAction = async (fd) => run('bookings.manage', async (db, user) => {
  const { price, ...v } = read(fd, 'itemEdit');
  await bookings.updateItem(db, user, readId(fd.get('id')), { ...v, priceCentavos: price });
  return { message: 'Saved.' };
});

export const setDiscountAction = async (fd) => run('bookings.manage', async (db, user) => {
  await charges.setDiscount(db, user, readId(fd.get('bookingId')), read(fd, 'discount').discount);
  return { message: 'Discount saved.' };
});

export const addChargeAction = async (fd) => run('bookings.manage', async (db, user) => {
  await charges.addCharge(db, user, readId(fd.get('bookingId')), read(fd, 'charge'));
  return { message: 'Extra charge added.' };
});

export const removeChargeAction = async (fd) => run('bookings.manage', async (db, user) => {
  await charges.removeCharge(db, user, readId(fd.get('id')));
  return { message: 'Extra charge removed.' };
});

export const addItemAction = async (fd) => run('bookings.manage', async (db, user) => {
  await bookings.addItem(db, user, readId(fd.get('bookingId')), read(fd, 'item'));
  return { message: 'Item added.' };
});

export const cancelAnimalAction = async (fd) => run('bookings.manage', async (db, user) => {
  await bookings.cancelAnimal(db, user, readId(fd.get('id')), read(fd, 'reason').reason);
  return { message: 'Removed from the booking.' };
});

export const cancelBookingAction = async (fd) => run('bookings.cancel', async (db, user) => {
  await bookings.cancelBooking(db, user, readId(fd.get('id')), read(fd, 'reason').reason, { force: fd.get('force') === '1' });
  return { message: 'Booking cancelled.' };
});

export const recordPaymentAction = async (fd) => run('payments.record', async (db, user) => {
  const { amount, methodId, reference } = read(fd, 'payment');
  await recordPayment(db, user, readId(fd.get('bookingId')), { amountCentavos: amount, methodId, reference });
  return { message: 'Payment saved.' };
});

// ---- Slaughterhouse ----

export const saveSlaughterhouseAction = async (fd) => run('settings.manage', async (db, user) => {
  const id = fd.get('id') ? readId(fd.get('id')) : undefined;
  await slaughter.saveSlaughterhouse(db, user, { id, ...read(fd, 'slaughterhouse') });
  return { message: id ? 'Saved.' : 'Slaughterhouse added.' };
});

export const toggleSlaughterhouseAction = async (fd) => run('settings.manage', async (db, user) => {
  await slaughter.setSlaughterhouseActive(db, user, readId(fd.get('id')), fd.get('active') === 'true');
  return {};
});

export const slaughterStepAction = async (fd) => run('slaughterhouse.manage', async (db, user) => {
  const v = read(fd, 'step');
  const { count } = await slaughter.advance(db, user, v);
  return { message: count > 1 ? `${count} animals updated.` : 'Updated.' };
});

export const undoStepAction = async (fd) => run('slaughterhouse.manage', async (db, user) => {
  await slaughter.undoStep(db, user, readId(fd.get('id')));
  return { message: 'Step undone.' };
});

export const prepStepAction = async (fd) => run('preparation.manage', async (db, user) => {
  const { count } = await prep.prepStep(db, user, read(fd, 'prepStep'));
  return { message: count > 1 ? `${count} animals updated.` : 'Updated.' };
});
export const undoPrepAction = async (fd) => run('preparation.manage', async (db, user) => {
  await prep.undoPrep(db, user, readId(fd.get('id')));
  return { message: 'Step undone.' };
});

export const saveSlotAction = async (fd) => run('settings.manage', async (db, user) => {
  const id = fd.get('id') ? readId(fd.get('id')) : undefined;
  await cooking.saveSlot(db, user, { id, ...read(fd, 'slot') });
  return { message: id ? 'Saved.' : 'Slot added.' };
});
export const toggleSlotAction = async (fd) => run('settings.manage', async (db, user) => {
  await cooking.setSlotActive(db, user, readId(fd.get('id')), fd.get('active') === 'true');
  return {};
});
export const loadSlotAction = async (fd) => run('cooking.manage', async (db, user) => {
  const { count, slot } = await cooking.loadSlot(db, user, read(fd, 'load'));
  return { message: `${count} put in ${slot}.` };
});
export const unloadAction = async (fd) => run('cooking.manage', async (db, user) => {
  await cooking.unload(db, user, readId(fd.get('id')));
  return { message: 'Taken out.' };
});
/** A typed HH:MM means earlier today in Manila; empty means now. */
const cookAt = (time) => (time ? manilaMoment(manilaDay(), time) : undefined);
export const startCookingAction = async (fd) => run('cooking.manage', async (db, user) => {
  const v = read(fd, 'cookTime');
  await cooking.startCooking(db, user, { slotId: v.slotId, at: cookAt(v.time) });
  return { message: 'Cooking started.' };
});
export const undoStartAction = async (fd) => run('cooking.manage', async (db, user) => {
  await cooking.undoStart(db, user, readId(fd.get('slotId')));
  return { message: 'Start undone.' };
});
export const finishCookingAction = async (fd) => run('cooking.manage', async (db, user) => {
  const v = read(fd, 'cookTime');
  const { took } = await cooking.finishCooking(db, user, { slotId: v.slotId, at: cookAt(v.time), notes: v.notes });
  return { message: `Cooked in ${took}. The slot is free.` };
});
export const finishAnimalAction = async (fd) => run('cooking.manage', async (db, user) => {
  const { took, freed, slot } = await cooking.finishAnimal(db, user, { animalId: readId(fd.get('id')) });
  return { message: `Cooked in ${took}.${freed ? ` ${slot} is free.` : ''}` };
});
export const moveAnimalAction = async (fd) => run('cooking.manage', async (db, user) => {
  const { from, to } = await cooking.moveAnimal(db, user, read(fd, 'move'));
  return { message: `Moved from ${from} to ${to}.` };
});
export const cookAgainAction = async (fd) => run('cooking.manage', async (db, user) => {
  const { slot, started } = await cooking.cookAgain(db, user, read(fd, 'move'));
  return { message: started ? `Cooking again in ${slot}.` : `In ${slot}, waiting to start.` };
});
export const readyAction = async (fd) => run('cooking.manage', async (db, user) => {
  await cooking.markReady(db, user, [readId(fd.get('id'))]);
  return { message: 'Ready for pickup.' };
});
export const undoReadyAction = async (fd) => run('cooking.manage', async (db, user) => {
  await cooking.undoReady(db, user, readId(fd.get('id')));
  return { message: 'Marked not ready yet.' };
});
export const releaseAction = async (fd) => run('pickup.manage', async (db, user) => {
  const { count, status, photoId } = await pickup.release(db, user, read(fd, 'release'), { force: fd.get('force') === '1' });
  return { message: `Released ${count}.${photoId ? ' Photo saved.' : ''}${status === 'completed' ? ' Booking completed.' : ''}` };
});
export const addPhotoAction = async (fd) => run('pickup.manage', async (db, user) => {
  await pickup.addPhoto(db, user, read(fd, 'photo'));
  return { message: 'Photo saved.' };
});
export const removePhotoAction = async (fd) => run('pickup.manage', async (db, user) => {
  await pickup.removePhoto(db, user, readId(fd.get('id')));
  return { message: 'Photo removed.' };
});
export const undoReleaseAction = async (fd) => run('pickup.manage', async (db, user) => {
  await pickup.undoRelease(db, user, readId(fd.get('id')));
  return { message: 'Back to ready for pickup.' };
});
export const noticeAction = async (fd) => run('pickup.manage', async (db, user) => {
  await pickup.addNotice(db, user, read(fd, 'notice'));
  return { message: 'Noted.' };
});
