import { byBooking } from '../../lib/print.js';
import { balancesFor } from './bookings.js';

/** Animal lines of a page, grouped by booking for the printed list, each booking with what is still owed on it. */
export async function printGroups(db, lines) {
  const balances = await balancesFor(db, lines.map((l) => l.bookingId));
  return byBooking(lines.map((l) => ({ ...l, balance: balances.get(l.bookingId) ?? null })));
}
