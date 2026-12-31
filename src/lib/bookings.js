// Booking totals. Cancelled animals are not charged; voided payments do not count.
// Extra charges (removed ones aside) are added, then the discount is taken off; a cancelled booking charges nothing.

export function summarize({ status, items, animals, payments, charges = [], discountCentavos = 0 }) {
  const active = (itemId) => animals.filter((a) => a.bookingItemId === itemId && a.status !== 'cancelled').length;
  const itemsTotal = items.reduce((sum, i) => sum + i.unitPriceCentavos * active(i.id), 0);
  const extras = status === 'cancelled' ? 0 : charges.filter((c) => !c.removedAt).reduce((sum, c) => sum + c.amountCentavos, 0);
  const subtotal = itemsTotal + extras;
  const discount = Math.min(discountCentavos ?? 0, subtotal); // never below zero
  const total = subtotal - discount;
  const paid = payments.filter((p) => !p.voidedAt).reduce((sum, p) => sum + p.amountCentavos, 0);
  const balance = total - paid;
  // A line saved before its price was known (price 0) still has an animal to charge for.
  const unpriced = status !== 'cancelled' && items.some((i) => !i.unitPriceCentavos && active(i.id) > 0);
  let payment = 'Unpaid';
  if (balance < 0 || (status === 'cancelled' && paid > 0)) payment = 'Refund due';
  else if (unpriced) payment = 'No price yet';
  else if (paid > 0) payment = balance === 0 ? 'Fully paid' : 'Partially paid';
  else if (total === 0) payment = 'Nothing to pay';
  return { itemsTotal, extras, subtotal, discount, total, paid, balance, payment, unpriced };
}

export const bookingStatusLabels = {
  open: 'Open',
  partially_completed: 'Partially completed',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Booking progress follows its animals: completed when every active one is collected. */
export function progress(animals) {
  const active = animals.filter((a) => a.status !== 'cancelled');
  const collected = active.filter((a) => a.status === 'collected').length;
  if (!active.length) return 'cancelled';
  if (collected === active.length) return 'completed';
  return collected ? 'partially_completed' : 'open';
}
