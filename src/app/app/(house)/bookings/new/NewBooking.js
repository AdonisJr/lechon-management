'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { formatPesos, parsePesos } from '@/lib/money';
import { createBookingAction, findCustomersAction } from '../../../actions';
import ItemFields from '../ItemFields';

let nextKey = 1;
const blank = () => ({ key: nextKey++, productId: '', service: 'ORDER', packageId: '', kilos: '', price: '', notes: '', start: 'normal', tag: '', slaughterhouseId: '' });
const blankCharge = () => ({ key: nextKey++, label: '', amount: '' });

export default function NewBooking({ products, methods, today, rates, houses }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [answer, setAnswer] = useState(null);
  const [customer, setCustomer] = useState(null); // { id, name, phone } once picked
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [found, setFound] = useState([]);
  const [open, setOpen] = useState(null); // 'name' or 'phone': where the dropdown shows
  const [active, setActive] = useState(-1);
  const [pickupDay, setPickupDay] = useState(today);
  const [items, setItems] = useState(() => [blank()]);
  const [charges, setCharges] = useState([]); // extras such as cooking the intestines
  const [discount, setDiscount] = useState('');
  const timer = useRef();

  const itemsTotal = items.reduce((sum, i) => sum + (parsePesos(i.price) ?? 0), 0);
  const extras = charges.reduce((sum, c) => sum + (parsePesos(c.amount) ?? 0), 0);
  const off = Math.min(parsePesos(discount) ?? 0, itemsTotal + extras);
  const total = itemsTotal + extras - off;
  const setCharge = (key, patch) => setCharges(charges.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const unpriced = items.some((i) => i.productId && parsePesos(i.price) === null);

  // Name and phone are always typed in; more than 2 letters looks for a customer already on file.
  // The matches open as a dropdown under the field being typed in.
  function find(q, field) {
    clearTimeout(timer.current);
    setOpen(field); setActive(-1);
    if (q.trim().length < 3) return setFound([]);
    timer.current = setTimeout(async () => setFound((await findCustomersAction(q)).rows ?? []), 250);
  }
  const pick = (c) => { setCustomer(c); setName(c.name); setPhone(c.phone ?? ''); setFound([]); setOpen(null); };
  const unpick = () => { setCustomer(null); setName(''); setPhone(''); setFound([]); };
  const shown = (field) => !customer && open === field && found.length > 0;
  function keys(event, field) {
    if (!shown(field)) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((active + 1) % found.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((active - 1 + found.length) % found.length); }
    else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); pick(found[active]); }
    else if (event.key === 'Escape') setOpen(null);
  }
  const dropdown = (field) => shown(field) && (
    <ul className="suggest" role="listbox" id={`${field}-matches`}>
      <li className="suggesthead">Already a customer? Tap to use them</li>
      {found.map((c, i) => (
        <li key={c.id} role="option" aria-selected={i === active} className={i === active ? 'on' : undefined}
          onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
          <b>{c.name}</b> <span className="muted">{c.phone ?? 'No phone'}</span>
        </li>
      ))}
    </ul>
  );

  function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
    data.set('customerId', customer?.id ?? '');
    data.set('items', JSON.stringify(items.map(({ key, ...rest }) => rest)));
    data.set('charges', JSON.stringify(charges.filter((c) => c.label.trim() || c.amount.trim()).map(({ label, amount }) => ({ label, amount }))));
    start(async () => {
      const result = await createBookingAction(data);
      setAnswer(result);
      if (result?.to) router.push(result.to);
    });
  }

  return (
    <form onSubmit={submit} className="body" style={{ maxWidth: 760 }}>
      <section>
        <h2>Customer</h2>
        <div className="grid2">
          <div className="suggestwrap">
            <label htmlFor="customerName">Name</label>
            <input id="customerName" name="customerName" required maxLength={100} autoComplete="off" value={name} readOnly={!!customer}
              role="combobox" aria-expanded={!!shown('name')} aria-controls="name-matches"
              onChange={(e) => { setName(e.target.value); find(e.target.value, 'name'); }}
              onKeyDown={(e) => keys(e, 'name')} onFocus={() => setOpen('name')} onBlur={() => setOpen(null)} />
            {dropdown('name')}
          </div>
          <div className="suggestwrap">
            <label htmlFor="customerPhone">Phone</label>
            <input id="customerPhone" name="customerPhone" type="tel" maxLength={40} autoComplete="off" value={phone} readOnly={!!customer}
              role="combobox" aria-expanded={!!shown('phone')} aria-controls="phone-matches"
              onChange={(e) => { setPhone(e.target.value); find(e.target.value, 'phone'); }}
              onKeyDown={(e) => keys(e, 'phone')} onFocus={() => setOpen('phone')} onBlur={() => setOpen(null)} />
            {dropdown('phone')}
          </div>
        </div>
        {customer ? (
          <p className="chosen">
            <span><span className="pill ok">Existing customer</span></span>
            <button type="button" className="btn ghost" onClick={unpick}>Change</button>
          </p>
        ) : (
          name.trim() && <p className="muted">New customer: saved with this booking, unless you pick one already on file.</p>
        )}
      </section>

      <section>
        <h2>Pickup</h2>
        <div className="grid2">
          <div><label htmlFor="pickupDay">Date</label><input id="pickupDay" name="pickupDay" type="date" value={pickupDay} min={today} onChange={(e) => setPickupDay(e.target.value)} required /></div>
          <div><label htmlFor="pickupTime">Time</label><input id="pickupTime" name="pickupTime" type="time" defaultValue="10:00" required /></div>
        </div>
      </section>

      <section style={{ display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0 }}>What they ordered</h2>
        {items.map((item, i) => (
          <ItemFields key={item.key} item={item} index={i} products={products} rates={rates} houses={houses}
            onChange={(next) => setItems(items.map((x) => (x.key === item.key ? next : x)))}
            onRemove={items.length > 1 ? () => setItems(items.filter((x) => x.key !== item.key)) : null}
            onCopy={items.length < 50 ? () => setItems(items.flatMap((x) => (x.key === item.key ? [x, { ...x, key: nextKey++, tag: '' }] : [x]))) : null} />
        ))}
        <button type="button" className="btn ghost" onClick={() => setItems([...items, blank()])} disabled={items.length >= 50}>Add another item</button>
      </section>

      <section>
        <h2>Extras and discount</h2>
        <p className="muted" style={{ marginTop: 0 }}>For ORDER and LABOR alike. Extras are added to the total, such as cooking the intestines; the discount is a fixed amount off.</p>
        {charges.map((c, n) => (
          <div className="chargerow" key={c.key}>
            <div><label htmlFor={`ch${c.key}`}>Extra {n + 1}</label><input id={`ch${c.key}`} value={c.label} maxLength={80} required placeholder="Cook the intestines" onChange={(e) => setCharge(c.key, { label: e.target.value })} /></div>
            <div><label htmlFor={`ca${c.key}`}>Amount, ₱</label><input id={`ca${c.key}`} value={c.amount} inputMode="decimal" required onChange={(e) => setCharge(c.key, { amount: e.target.value })} /></div>
            <button type="button" className="btn ghost small" onClick={() => setCharges(charges.filter((x) => x.key !== c.key))}>Remove</button>
          </div>
        ))}
        <p><button type="button" className="btn ghost" onClick={() => setCharges([...charges, blankCharge()])} disabled={charges.length >= 20}>Add extra charge</button></p>
        <div className="grid2">
          <div><label htmlFor="discount">Discount, ₱</label><input id="discount" name="discount" inputMode="decimal" placeholder="None" value={discount} onChange={(e) => setDiscount(e.target.value)} /></div>
        </div>
      </section>

      <section>
        <h2>Deposit</h2>
        <div className="grid2">
          <div><label htmlFor="deposit">Amount, ₱</label><input id="deposit" name="deposit" inputMode="decimal" placeholder="None" /></div>
          <div>
            <label htmlFor="depositMethodId">Paid by</label>
            <select id="depositMethodId" name="depositMethodId" defaultValue="">
              <option value="">Pick one</option>
              {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div><label htmlFor="depositReference">Reference</label><input id="depositReference" name="depositReference" maxLength={80} placeholder="GCash ref, optional" /></div>
        </div>
        <label htmlFor="notes">Booking notes</label>
        <textarea id="notes" name="notes" maxLength={1000} placeholder="Optional" />
      </section>

      <div className="totalbar">
        <span>
          <span className="big" style={{ fontSize: 30 }}>{formatPesos(total)}</span> {unpriced && <span>, plus items with no price yet</span>}
          {(extras > 0 || off > 0) && (
            <span className="small" style={{ display: 'block' }}>
              Items {formatPesos(itemsTotal)}{extras > 0 ? ` + extras ${formatPesos(extras)}` : ''}{off > 0 ? ` − discount ${formatPesos(off)}` : ''}
            </span>
          )}
        </span>
        <div className="actions" style={{ margin: 0 }}>
          {answer?.confirm && <button className="btn ghost" style={{ color: '#fff' }} name="force" value="1" disabled={pending}>{answer.confirm}</button>}
          <button className="btn" disabled={pending}>{pending ? 'Saving…' : 'Save booking'}</button>
        </div>
        {answer?.error && <p className="say bad" role="alert" style={{ width: '100%', margin: 0 }}>{answer.error}</p>}
      </div>
    </form>
  );
}
