import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isUntouched, kindOf, priceNote } from '@/lib/animals';
import { manilaDay, manilaTime } from '@/lib/manila';
import { formatPesos, pesosInput } from '@/lib/money';
import { getDb } from '@/server/db/client';
import { listProducts } from '@/server/services/catalog';
import { getSettings } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import {
  addChargeAction, cancelAnimalAction, removeChargeAction, setDiscountAction, updateBookingAction, updateItemAction,
} from '../../../../actions';
import Form from '../../../../Form';
import { loadBooking } from '../load';
import AddItem from './AddItem';
import WeighedPrice from './WeighedPrice';

export const metadata = { title: 'Change booking' };

export default async function EditBooking({ params }) {
  await requirePage('bookings.manage');
  const b = await loadBooking(params);
  if (b.status === 'cancelled') redirect(`/app/bookings/${b.id}`);
  const db = getDb();
  const [products, settings] = await Promise.all([listProducts(db), getSettings(db)]);
  const rates = { laborMinimumCentavos: settings.laborMinimumCentavos, laborMinimumKilos: settings.laborMinimumKilos, laborPerKiloCentavos: settings.laborPerKiloCentavos };
  const weighed = (i) => i.service === 'LABOR' && Boolean(products.find((p) => p.id === i.productId)?.laborByWeight);
  const charges = b.charges.filter((c) => !c.removedAt);
  const pickupDay = manilaDay(new Date(b.pickupAt));
  const strip = ({ createdAt, updatedAt, ...rest }) => rest;
  const removable = b.animals.filter((a) => a.status !== 'cancelled' && isUntouched(a, a.service));
  const activeCount = b.animals.filter((a) => a.status !== 'cancelled').length;

  return (
    <>
      <div className="head">
        <p><Link href={`/app/bookings/${b.id}`}>{b.number}</Link></p>
        <h1>Change booking for {b.customer.name}</h1>
      </div>
      <div className="body" style={{ maxWidth: 760 }}>
        <section>
          <h2>Pickup and notes</h2>
          <Form action={updateBookingAction} submit="Save">
            <input type="hidden" name="id" value={b.id} />
            <div className="grid2">
              <div><label htmlFor="pickupDay">Date</label><input id="pickupDay" name="pickupDay" type="date" defaultValue={pickupDay} required /></div>
              <div><label htmlFor="pickupTime">Time</label><input id="pickupTime" name="pickupTime" type="time" defaultValue={manilaTime(b.pickupAt)} required /></div>
            </div>
            <label htmlFor="notes">Booking notes</label>
            <textarea id="notes" name="notes" defaultValue={b.notes ?? ''} maxLength={1000} />
          </Form>
        </section>

        <section style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0 }}>Prices and kilos</h2>
          <p className="muted" style={{ margin: 0 }}>Changes are logged with who made them.</p>
          {b.items.map((i) => (
            <Form key={i.id} action={updateItemAction} submit="Save" className="item">
              <input type="hidden" name="id" value={i.id} />
              <b>{i.productName} · {i.service} · {b.animals.filter((a) => a.bookingItemId === i.id && a.status !== 'cancelled').length} booked</b>
              {priceNote(i) && <span className="pill y" style={{ justifySelf: 'start' }}>{priceNote(i)}</span>}
              {weighed(i) ? <WeighedPrice id={i.id} kilos={i.kilos != null ? String(Number(i.kilos)) : ''} price={i.unitPriceCentavos ? pesosInput(i.unitPriceCentavos) : ''} rates={rates} /> : (
                <div className="grid2">
                  <div><label htmlFor={`k${i.id}`}>Kilos</label><input id={`k${i.id}`} name="kilos" inputMode="decimal" defaultValue={i.kilos ?? ''} /></div>
                  <div><label htmlFor={`p${i.id}`}>Price each, ₱</label><input id={`p${i.id}`} name="price" inputMode="decimal" defaultValue={i.unitPriceCentavos ? pesosInput(i.unitPriceCentavos) : ''} placeholder="Not known yet" /></div>
                </div>
              )}
              <label htmlFor={`n${i.id}`}>Notes</label>
              <input id={`n${i.id}`} name="notes" defaultValue={i.notes ?? ''} maxLength={300} />
              {i.listPriceCentavos != null && <p className="muted">Package price when booked: {formatPesos(i.listPriceCentavos)}</p>}
            </Form>
          ))}
        </section>

        <section style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0 }}>Extras and discount</h2>
          <p className="muted" style={{ margin: 0 }}>Extras are added to the total, such as cooking the intestines. The discount is a fixed amount off the whole booking.</p>
          {charges.map((c) => (
            <Form key={c.id} action={removeChargeAction} confirm={`Take "${c.label}" (${formatPesos(c.amountCentavos)}) off this booking?`} className="item chargeline">
              <input type="hidden" name="id" value={c.id} />
              <span><b>{c.label}</b> · {formatPesos(c.amountCentavos)}<br /><span className="muted small">Added by {c.by}</span></span>
              <button className="btn ghost small">Remove</button>
            </Form>
          ))}
          <Form action={addChargeAction} submit="Add extra charge" reset className="item">
            <input type="hidden" name="bookingId" value={b.id} />
            <div className="grid2">
              <div><label htmlFor="chLabel">Extra charge for</label><input id="chLabel" name="label" required maxLength={80} placeholder="Cook the intestines" /></div>
              <div><label htmlFor="chAmount">Amount, ₱</label><input id="chAmount" name="amount" inputMode="decimal" required /></div>
            </div>
          </Form>
          <Form action={setDiscountAction} submit="Save discount" className="item">
            <input type="hidden" name="bookingId" value={b.id} />
            <label htmlFor="discount">Discount, ₱</label>
            <input id="discount" name="discount" inputMode="decimal" defaultValue={b.discountCentavos ? pesosInput(b.discountCentavos) : ''} placeholder="None" style={{ maxWidth: 220 }} />
            <p className="muted small" style={{ margin: '6px 0 0' }}>Leave empty for no discount.</p>
          </Form>
        </section>

        <section>
          <h2>Remove one</h2>
          <p className="muted">For when the customer wants fewer. Only animals nothing has happened to yet can be removed.</p>
          {activeCount > 1 && removable.length ? removable.map((a) => (
            <Form key={a.id} action={cancelAnimalAction} submit={`Remove ${a.code}`} danger confirm={`Remove ${a.code} (${a.productName}) from this booking?`} className="item" >
              <input type="hidden" name="id" value={a.id} />
              <b>{a.code} · {a.productName}{a.quantity > 1 ? `, ${a.unitNumber} of ${a.quantity}` : ''} · {kindOf(a.service, a.kilos)}</b>
              <label htmlFor={`r${a.id}`}>Reason</label>
              <input id={`r${a.id}`} name="reason" required maxLength={300} placeholder="Customer wants one fewer" />
            </Form>
          )) : <p>{activeCount === 1 ? 'This booking has one animal. To drop it, cancel the booking.' : 'Nothing can be removed now.'}</p>}
        </section>

        <section>
          <h2>Add an item</h2>
          <AddItem bookingId={b.id} rates={rates}
            products={products.filter((p) => p.active).map((p) => ({ ...strip(p), packages: p.packages.map(strip) }))} />
        </section>
      </div>
    </>
  );
}
