// Booking totals. Cancelled animals are not charged; voided payments do not count.

export function summarize({ status, items, animals, payments }) {
  const active = (itemId) => animals.filter((a) => a.bookingItemId === itemId && a.status !== 'cancelled').length;
  const total = items.reduce((sum, i) => sum + i.unitPriceCentavos * active(i.id), 0);
  const paid = payments.filter((p) => !p.voidedAt).reduce((sum, p) => sum + p.amountCentavos, 0);
  const balance = total - paid;
  let payment = 'Unpaid';
  if (balance < 0 || (status === 'cancelled' && paid > 0)) payment = 'Refund due';
  else if (paid > 0) payment = balance === 0 ? 'Fully paid' : 'Partially paid';
  else if (total === 0) payment = 'Nothing to pay';
  return { total, paid, balance, payment };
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
