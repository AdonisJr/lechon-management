import Link from 'next/link';
import { formatDateTime, formatDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';
import { getDb } from '@/server/db/client';
import { getSettings } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import PrintButton from '../../../../PrintButton';
import { loadBooking } from '../load';

export const metadata = { title: 'Receipt' };

/** Receipt rows: lines alike (product, service, kilos and price) counted together; removed animals left out. */
function lines(b) {
  const rows = [];
  for (const i of b.items) {
    const n = b.animals.filter((a) => a.bookingItemId === i.id && a.status !== 'cancelled').length;
    if (!n) continue;
    const key = [i.productName, i.service, i.kilos ?? '', i.unitPriceCentavos].join('|');
    const row = rows.find((r) => r.key === key);
    if (row) row.n += n;
    else rows.push({ key, productName: i.productName, service: i.service, kilos: i.kilos, price: i.unitPriceCentavos, n });
  }
  return rows;
}

export default async function Receipt({ params }) {
  await requirePage('bookings.manage');
  const [b, settings] = await Promise.all([loadBooking(params), getSettings(getDb())]);
  const { total, paid, balance, discount, subtotal } = b.summary;
  const charges = b.status === 'cancelled' ? [] : b.charges.filter((c) => !c.removedAt);
  return (
    <>
      <div className="head noprint row">
        <p><Link href={`/app/bookings/${b.id}`}>Back to {b.number}</Link></p>
        <PrintButton />
      </div>
      <div className="body">
        <article className="card" style={{ maxWidth: 640 }}>
          <h1 style={{ fontSize: 32 }}>{settings.businessName}</h1>
          <p>Booking receipt</p>
          <div className="list" style={{ margin: '16px 0' }}>
            <div className="li"><span>Booking</span><b>{b.number}</b></div>
            <div className="li"><span>Customer</span><b>{b.customer.name}{b.customer.phone ? `, ${b.customer.phone}` : ''}</b></div>
            <div className="li"><span>Booked</span><b>{formatDay(b.bookedOn)}</b></div>
            <div className="li"><span>Pickup</span><b>{formatDateTime(b.pickupAt)}</b></div>
            {b.status === 'cancelled' && <div className="li"><span>Status</span><b>Cancelled</b></div>}
          </div>
          <table>
            <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {lines(b).map((l) => (
                <tr key={l.key}>
                  <td>{l.productName}, {l.service}{l.kilos ? `, ${Number(l.kilos)} kg` : ''}<br /><span className="muted">{l.price ? `${formatPesos(l.price)} each` : l.kilos ? 'Price to follow' : 'Kilos and price to follow'}</span></td>
                  <td className="r">{l.n}</td><td className="r">{formatPesos(l.price * l.n)}</td>
                </tr>
              ))}
              {charges.map((c) => (
                <tr key={`c${c.id}`}><td>{c.label}<br /><span className="muted">Extra charge</span></td><td className="r">1</td><td className="r">{formatPesos(c.amountCentavos)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              {discount > 0 && <tr><td>Subtotal</td><td><br /></td><td className="r">{formatPesos(subtotal)}</td></tr>}
              {discount > 0 && <tr><td>Discount</td><td><br /></td><td className="r">−{formatPesos(discount)}</td></tr>}
              <tr><th>Total</th><td><br /></td><th className="r">{formatPesos(total)}</th></tr>
              {b.payments.filter((p) => !p.voidedAt).map((p) => (
                <tr key={p.id}><td>{p.kind === 'deposit' ? 'Deposit' : 'Paid'}, {p.method}, {formatDateTime(p.paidAt)}</td><td><br /></td><td className="r">−{formatPesos(p.amountCentavos)}</td></tr>
              ))}
              <tr><th>{balance < 0 ? 'To refund' : 'Balance'}</th><td><br /></td><th className="r">{formatPesos(Math.abs(balance))}</th></tr>
            </tfoot>
          </table>
          <p className="muted">{paid ? `Received ${formatPesos(paid)} in total.` : 'No payment received yet.'} Printed {formatDateTime(new Date())}.</p>
        </article>
      </div>
    </>
  );
}
