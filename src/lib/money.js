// Money is stored as whole centavos so totals are always exact.

/** "9,000.50" -> 900050. Returns null when the text is not a valid amount. */
export function parsePesos(text) {
  const clean = String(text ?? '').replace(/[₱,\s]/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  const [pesos, cents = ''] = clean.split('.');
  return Number(pesos) * 100 + Number(cents.padEnd(2, '0'));
}

/** 900050 -> "₱9,000.50"; whole amounts drop the centavos. */
export function formatPesos(centavos) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: centavos % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

/** 900050 -> "9000.50", for form fields. */
export const pesosInput = (centavos) =>
  centavos == null ? '' : (centavos / 100).toFixed(centavos % 100 ? 2 : 0);
