import { notFound } from 'next/navigation';
import { getDb } from '@/server/db/client';
import { getBooking } from '@/server/services/bookings';

export async function loadBooking(params) {
  const id = Number((await params).id);
  const booking = Number.isInteger(id) && id > 0 ? await getBooking(getDb(), id) : null;
  if (!booking) notFound();
  return booking;
}
