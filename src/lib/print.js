// The printed list on each page: one block per booking, soonest pickup first, with only the animals shown on that page.

/**
 * Join animal lines into bookings. Each line has bookingId, number, customer, phone, pickupAt and balance (repeated
 * for every animal of the booking), plus the animal: code, tag, product, kilos, service and status.
 */
export function byBooking(lines) {
  const books = new Map();
  for (const l of lines) {
    if (!books.has(l.bookingId)) {
      books.set(l.bookingId, {
        bookingId: l.bookingId, number: l.number, customer: l.customer, phone: l.phone ?? null,
        pickupAt: new Date(l.pickupAt), balance: l.balance ?? null, animals: [],
      });
    }
    books.get(l.bookingId).animals.push({
      code: l.code, tag: l.tag ?? null, product: l.product, kilos: l.kilos ?? null, service: l.service, status: l.status,
    });
  }
  return [...books.values()].sort((a, b) => a.pickupAt - b.pickupAt || a.number.localeCompare(b.number));
}
