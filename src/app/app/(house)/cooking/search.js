/** Does a prepared animal match a search: code, tag, customer, booking number, product, kilos or ORDER/LABOR? */
export function matches(card, q) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [card.code, card.tag, card.customer, card.number, card.what, card.service].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}
