import Link from 'next/link';
import { formatDateTime, formatDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';
import { getDb } from '@/server/db/client';
import { getSettings } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import PrintButton from '../../../../PrintButton';
import { loadBooking } from '../load';

export const metadata = { title: 'Receipt' };

export default async function Receipt({ params }) {
  await requirePage('bookings.manage');
  const [b, settings] = await Promise.all([loadBooking(params), getSettings(getDb())]);
  const { total, paid, balance } = b.summary;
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
              {b.items.map((i) => {
                const n = b.animals.filter((a) => a.bookingItemId === i.id && a.status !== 'cancelled').length;
                return n ? (
                  <tr key={i.id}>
                    <td>{i.productName}, {i.service}{i.kilos ? `, ${i.kilos} kg` : ''}<br /><span className="muted">{formatPesos(i.unitPriceCentavos)} each</span></td>
                    <td className="r">{n}</td><td className="r">{formatPesos(i.unitPriceCentavos * n)}</td>
                  </tr>
                ) : null;
              })}
            </tbody>
            <tfoot>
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
