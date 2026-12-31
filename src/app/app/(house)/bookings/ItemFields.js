'use client';

import { choosePackages, packageLabel } from '@/lib/catalog';
import { laborPrice, laborRule } from '@/lib/labor';
import { formatPesos, pesosInput } from '@/lib/money';

/**
 * One booking line: one animal or item, with its product, ORDER or LABOR, package, kilos and price.
 * Controlled by its parent. Copy adds another line just like it, for several of the same.
 * LABOR on a product priced by weight (the whole pig) fills the price from the kilos with `rates` from Settings.
 * With `houses` (New booking only), a walk-in that came already slaughtered can start further along, with its tag.
 */
const starts = [
  ['normal', 'Normal', null],
  ['slaughtered', 'Already slaughtered', 'Skips delivery and retrieval: it waits on Preparation.'],
  ['ready', 'Ready to cook', 'Skips delivery, retrieval and preparation: it goes straight to Cooking.'],
];

export default function ItemFields({ item, index, products, rates, houses, onChange, onRemove, onCopy }) {
  const product = products.find((p) => p.id === Number(item.productId));
  const offers = choosePackages(product, item.service);
  const key = `i${item.key}`;
  const byWeight = (next) => next.service === 'LABOR' && Boolean(products.find((p) => p.id === Number(next.productId))?.laborByWeight);
  const weighed = byWeight(item);
  const priceFor = (kilos) => { const c = laborPrice(kilos, rates); return c === null ? '' : pesosInput(c); };

  // Picking a package fills in its kilos and price; staff can still change both.
  const pick = (patch) => {
    const next = { ...item, ...patch };
    if ('productId' in patch || 'service' in patch) {
      const first = choosePackages(products.find((p) => p.id === Number(next.productId)), next.service)[0];
      next.packageId = first ? String(first.id) : '';
    }
    if ('productId' in patch || 'service' in patch || 'packageId' in patch) {
      const pkg = (products.find((p) => p.id === Number(next.productId))?.packages ?? []).find((p) => p.id === Number(next.packageId));
      next.kilos = pkg?.kilos != null ? String(pkg.kilos) : '';
      next.price = pkg ? pesosInput(pkg.priceCentavos) : '';
    }
    // Priced by weight: no package, keep the kilos typed, and work the price out from them.
    if (byWeight(next) && ('productId' in patch || 'service' in patch)) {
      next.packageId = '';
      next.kilos = item.kilos;
      next.price = priceFor(item.kilos);
    }
    onChange(next);
  };

  return (
    <fieldset className="item">
      <legend className="sr-only">Item {index + 1}</legend>
      <div className="row">
        <b>Item {index + 1}</b>
        <span className="itemacts">
          {onCopy && item.productId && <button type="button" className="btn ghost small" onClick={onCopy}>Copy</button>}
          {onRemove && <button type="button" className="btn ghost small" onClick={onRemove}>Remove</button>}
        </span>
      </div>
      <label htmlFor={`${key}-product`}>Product</label>
      <select id={`${key}-product`} value={item.productId} onChange={(e) => pick({ productId: e.target.value })} required>
        <option value="" disabled>Pick a product</option>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <span className="label" style={{ fontWeight: 600, marginTop: 14 }}>Service</span>
      <div className="seg" role="radiogroup" aria-label="Service">
        {['ORDER', 'LABOR'].map((s) => (
          <label key={s}>
            <input type="radio" name={`${key}-service`} value={s} checked={item.service === s} onChange={() => pick({ service: s })} />
            <span>{s === 'ORDER' ? 'ORDER, our animal' : 'LABOR, theirs'}</span>
          </label>
        ))}
      </div>
      {product && (
        <>
          <label htmlFor={`${key}-package`}>Package</label>
          <select id={`${key}-package`} value={item.packageId} onChange={(e) => pick({ packageId: e.target.value })}>
            {offers.map((p) => <option key={p.id} value={p.id}>{packageLabel(p, formatPesos)}</option>)}
            <option value="">{weighed ? 'Priced by weight' : offers.length ? 'Custom price' : 'No package set, enter a price'}</option>
          </select>
        </>
      )}
      <div className="grid2">
        <div>
          <label htmlFor={`${key}-kilos`}>Kilos</label>
          <input id={`${key}-kilos`} inputMode="decimal" value={item.kilos} placeholder={weighed ? 'Not weighed yet' : 'Optional'}
            onChange={(e) => onChange(weighed ? { ...item, kilos: e.target.value, packageId: '', price: priceFor(e.target.value) } : { ...item, kilos: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${key}-price`}>Price, ₱</label>
          <input id={`${key}-price`} inputMode="decimal" value={item.price} placeholder="Not known yet" onChange={(e) => onChange({ ...item, price: e.target.value, packageId: item.packageId })} />
        </div>
      </div>
      {!String(item.price ?? '').trim() && (
        <p className="muted small" style={{ margin: '6px 0 0' }}>
          {String(item.kilos ?? '').trim() ? 'No price yet' : 'No kilos and price yet'}: it is saved with a note, and can be filled in later on Change booking.
        </p>
      )}
      {weighed && (
        <p className="muted small" style={{ margin: '6px 0 0' }}>
          LABOR by weight: {laborRule(rates, formatPesos)}. The price fills in from the kilos; you can still change it.
        </p>
      )}
      {houses && (
        <>
          <span className="label" style={{ fontWeight: 600, marginTop: 14 }}>Starts at</span>
          <div className="seg wrap" role="radiogroup" aria-label="Starts at">
            {starts.map(([value, text]) => (
              <label key={value}>
                <input type="radio" name={`${key}-start`} value={value} checked={(item.start || 'normal') === value} onChange={() => onChange({ ...item, start: value })} />
                <span>{text}</span>
              </label>
            ))}
          </div>
          {item.start && item.start !== 'normal' && <p className="muted small" style={{ margin: '6px 0 0' }}>{starts.find(([v]) => v === item.start)[2]}</p>}
          {product?.needsSlaughterhouse && (
            <>
                <div className="grid2">
                  <div>
                    <label htmlFor={`${key}-tag`}>Tag number</label>
                    <input id={`${key}-tag`} value={item.tag ?? ''} maxLength={40} placeholder="Optional, the mark on it" onChange={(e) => onChange({ ...item, tag: e.target.value })} />
                  </div>
                  {houses.length > 1 && (item.tag || (item.start && item.start !== 'normal')) && (
                    <div>
                      <label htmlFor={`${key}-house`}>Slaughtered at</label>
                      <select id={`${key}-house`} value={item.slaughterhouseId ?? ''} required onChange={(e) => onChange({ ...item, slaughterhouseId: e.target.value })}>
                        <option value="" disabled>Pick one</option>
                        {houses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              {(!item.start || item.start === 'normal') && item.tag?.trim() && (
                <p className="muted small" style={{ margin: '6px 0 0' }}>With a tag, it is saved as already delivered to the slaughterhouse.</p>
              )}
            </>
          )}
        </>
      )}
      <label htmlFor={`${key}-notes`}>Notes for this item</label>
      <input id={`${key}-notes`} value={item.notes} maxLength={300} placeholder="Optional, such as extra crispy" onChange={(e) => onChange({ ...item, notes: e.target.value })} />
    </fieldset>
  );
}
