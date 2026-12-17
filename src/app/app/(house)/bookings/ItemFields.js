'use client';

import { choosePackages, packageLabel } from '@/lib/catalog';
import { formatPesos, pesosInput } from '@/lib/money';

/** One booking line: product, ORDER or LABOR, package, quantity, kilos and price. Controlled by its parent. */
export default function ItemFields({ item, index, products, onChange, onRemove }) {
  const product = products.find((p) => p.id === Number(item.productId));
  const offers = choosePackages(product, item.service);
  const key = `i${item.key}`;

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
    onChange(next);
  };

  return (
    <fieldset className="item">
      <legend className="sr-only">Item {index + 1}</legend>
      <div className="row">
        <b>Item {index + 1}</b>
        {onRemove && <button type="button" className="btn ghost" onClick={onRemove}>Remove</button>}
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
            <option value="">{offers.length ? 'Custom price' : 'No package set, enter a price'}</option>
          </select>
        </>
      )}
      <div className="grid2">
        <div>
          <label htmlFor={`${key}-qty`}>How many</label>
          <div className="stepper">
            <button type="button" aria-label="One fewer" onClick={() => onChange({ ...item, quantity: Math.max(1, item.quantity - 1) })}>−</button>
            <input id={`${key}-qty`} inputMode="numeric" value={item.quantity}
              onChange={(e) => onChange({ ...item, quantity: Math.min(50, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })} />
            <button type="button" aria-label="One more" onClick={() => onChange({ ...item, quantity: Math.min(50, item.quantity + 1) })}>+</button>
          </div>
        </div>
        <div>
          <label htmlFor={`${key}-kilos`}>Kilos</label>
          <input id={`${key}-kilos`} inputMode="decimal" value={item.kilos} placeholder="Optional" onChange={(e) => onChange({ ...item, kilos: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${key}-price`}>Price each, ₱</label>
          <input id={`${key}-price`} inputMode="decimal" value={item.price} required onChange={(e) => onChange({ ...item, price: e.target.value, packageId: item.packageId })} />
        </div>
      </div>
      <label htmlFor={`${key}-notes`}>Notes for this item</label>
      <input id={`${key}-notes`} value={item.notes} maxLength={300} placeholder="Optional, such as extra crispy" onChange={(e) => onChange({ ...item, notes: e.target.value })} />
    </fieldset>
  );
}
