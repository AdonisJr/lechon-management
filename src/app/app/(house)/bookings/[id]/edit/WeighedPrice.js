'use client';

import { useState } from 'react';
import { laborPrice, laborRule } from '@/lib/labor';
import { formatPesos, pesosInput } from '@/lib/money';

/** Kilos and price for LABOR priced by weight: changing the kilos works the price out again; the price stays editable. */
export default function WeighedPrice({ id, kilos: startKilos, price: startPrice, rates }) {
  const [kilos, setKilos] = useState(startKilos);
  const [price, setPrice] = useState(startPrice);
  return (
    <>
      <div className="grid2">
        <div>
          <label htmlFor={`k${id}`}>Kilos</label>
          <input id={`k${id}`} name="kilos" inputMode="decimal" value={kilos} onChange={(e) => {
            setKilos(e.target.value);
            const c = laborPrice(e.target.value, rates);
            if (c !== null) setPrice(pesosInput(c));
          }} />
        </div>
        <div><label htmlFor={`p${id}`}>Price each, ₱</label><input id={`p${id}`} name="price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Not known yet" /></div>
      </div>
      <p className="muted small" style={{ margin: '6px 0 0' }}>LABOR by weight: {laborRule(rates, formatPesos)}.</p>
    </>
  );
}
