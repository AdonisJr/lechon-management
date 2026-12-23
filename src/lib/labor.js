// LABOR on a product priced by weight (the whole pig): a minimum up to some kilos, then a rate per kilo.
// The rates are in Settings; staff can still change the price on each booking.

export const laborDefaults = { laborMinimumCentavos: 90000, laborMinimumKilos: 25, laborPerKiloCentavos: 3500 };

/**
 * The LABOR price for these kilos, in centavos, or null without kilos. Up to the minimum kilos it is the minimum;
 * above, kilos × rate, never below the minimum. 25 kg is ₱900, 26 kg is 26 × ₱35 = ₱910.
 */
export function laborPrice(kilos, rates = laborDefaults) {
  const k = Number(kilos);
  if (!(k > 0)) return null;
  const { laborMinimumCentavos: min, laborMinimumKilos: upTo, laborPerKiloCentavos: perKilo } = { ...laborDefaults, ...rates };
  if (k <= upTo) return min;
  return Math.max(min, Math.round(k * perKilo));
}

/** The rule in words: "₱900 up to 25 kg, then ₱35 per kilo". */
export const laborRule = (rates, formatPesos) => {
  const r = { ...laborDefaults, ...rates };
  return `${formatPesos(r.laborMinimumCentavos)} up to ${r.laborMinimumKilos} kg, then ${formatPesos(r.laborPerKiloCentavos)} per kilo`;
};
