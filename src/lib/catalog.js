// Package rules shared by the server and the booking form.
// There are no seasons: when prices change, an admin edits the package. Bookings keep the price they were made at.

/** Packages a product offers for ORDER or LABOR, cheapest first. */
export const choosePackages = (product, service) =>
  (product?.packages ?? []).filter((p) => p.active && p.service === service);

export const packageLabel = (p, formatPesos) => `${p.kilos ? `${p.kilos} kg for ` : ''}${formatPesos(p.priceCentavos)}`;
