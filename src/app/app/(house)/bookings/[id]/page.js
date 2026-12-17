import Link from 'next/link';
import { responsibility, statusLabels, trail } from '@/lib/animals';
import { bookingStatusLabels } from '@/lib/bookings';
import { formatDateTime, formatDay, formatDuration } from '@/lib/manila';
import { formatPesos, pesosInput } from '@/lib/money';
import { can } from '@/lib/permissions';
import { getDb } from '@/server/db/client';
import { listPaymentMethods } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import { cancelBookingAction, recordPaymentAction } from '../../../actions';
import Form from '../../../Form';
import { loadBooking } from './load';

export async function generateMetadata({ params }) {
  return { title: (await loadBooking(params)).number };
}

export default async function Booking({ params }) {
  const user = await requirePage('bookings.manage');
  const [b, methods] = await Promise.all([loadBooking(params), listPaymentMethods(getDb())]);
  const { total, paid, balance, payment } = b.summary;
  const open = b.status !== 'cancelled';
  const active = b.animals.filter((a) => a.status !== 'cancelled').length;

  return (
    <>
      <div className="head">
        <p><Link href="/app/bookings">Bookings</Link> · {b.number}</p>
        <div className="row" style={{ alignItems: 'end' }}>
          <div>
            <h1><Link href={`/app/customers/${b.customer.id}`} style={{ textDecoration: 'none' }}>{b.customer.name}</Link></h1>
            <p>Pickup {formatDateTime(b.pickupAt)}{b.customer.phone ? ` · ${b.customer.phone}` : ''}</p>
          </div>
          <div>
            <span className={`pill${b.status === 'cancelled' ? ' off' : ' y'}`}>{bookingStatusLabels[b.status]}</span>{' '}
            <span className="pill">{payment}</span>
          </div>
        </div>
      </div>
      <div className="body split">
        <div style={{ display: 'grid', gap: 32 }}>
          {b.status === 'cancelled' && (
            <p className="say bad">Cancelled {formatDateTime(b.cancelledAt)}: {b.cancelReason}</p>
          )}
          <section>
            <h2>{active} {active === 1 ? 'animal' : 'animals'}, each tracked on its own</h2>
            {b.animals.map((a) => {
              const t = trail(a);
              return (
                <div className="animal" key={a.id}>
                  <div className="row" style={{ justifyContent: 'flex-start' }}>
                    <span className="tag">{a.code}</span>
                    <span style={{ flex: '1 1 220px' }}>
                      <b>{a.productName}{a.quantity > 1 ? `, ${a.unitNumber} of ${a.quantity}` : ''}</b> · {a.service}<br />
                      <span className="muted">{a.status === 'cancelled' ? 'Removed from the booking' : `${statusLabels[a.status]}. ${responsibility(a.route, a.service)}.`}</span>
                    </span>
                  </div>
                  <ol className={`trail${a.status === 'cancelled' ? ' off' : ''}`} aria-label={`Progress: ${statusLabels[a.status]}`}>
                    {t.steps.map((s, i) => <li key={s} className={i < t.at ? 'd' : i === t.at ? 'c' : ''}>{s}</li>)}
                  </ol>
                  {a.trip && (
                    <p className="muted small" style={{ marginTop: 8 }}>
                      {a.trip.slaughterhouse}{a.trip.tagNumber ? <> · Tag <b className="ink">{a.trip.tagNumber}</b></> : ' · no tag yet'}
                      {a.trip.deliveredByName && <> · brought by {a.trip.deliveredByName}</>}
                    </p>
                  )}
                  {a.prep && (
                    <p className="muted small prepline">
                      Prepared by <b className="ink">{a.prep.staffName}</b> · started {formatDateTime(a.prep.startedAt)}
                      {a.prep.finishedAt && <> · finished {formatDateTime(a.prep.finishedAt)}</>}
                      {a.prep.notes && <><br />{a.prep.notes}</>}
                    </p>
                  )}
                  {a.cooking && (
                    <p className="muted small prepline">
                      {!a.cooking.startedAt && <>In <b className="ink">{a.cooking.slotName}</b>, waiting to start cooking</>}
                      {a.cooking.startedAt && !a.cooking.finishedAt && <>Cooking in <b className="ink">{a.cooking.slotName}</b> since {formatDateTime(a.cooking.startedAt)}</>}
                      {a.cooking.finishedAt && <>Cooked in <b className="ink">{a.cooking.slotName}</b> · {formatDateTime(a.cooking.startedAt)} to {formatDateTime(a.cooking.finishedAt)} ({formatDuration(a.cooking.finishedAt - a.cooking.startedAt)})</>}
                    </p>
                  )}
                  {a.history.length > 1 && (
                    <details className="more">
                      <summary>History</summary>
                      <ol className="hist">
                        {a.history.map((h) => (
                          <li key={h.id}>
                            <b>{statusLabels[h.toStatus]}</b> · {formatDateTime(h.createdAt)}{h.by ? ` · ${h.by}` : ''}
                            {h.remarks && <><br /><span className="muted">{h.remarks}</span></>}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </div>
              );
            })}
          </section>

          <section>
            <h2>What was booked</h2>
            <div className="scroll">
              <table>
                <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Each</th><th className="r">Amount</th></tr></thead>
                <tbody>
                  {b.items.map((i) => {
                    const count = b.animals.filter((a) => a.bookingItemId === i.id && a.status !== 'cancelled').length;
                    return (
                      <tr key={i.id}>
                        <td>
                          <b>{i.productName}</b> {i.service}{i.kilos ? `, ${i.kilos} kg` : ''}
                          {i.listPriceCentavos != null && i.listPriceCentavos !== i.unitPriceCentavos && <><br /><span className="muted">Package price {formatPesos(i.listPriceCentavos)}, adjusted</span></>}
                          {i.notes && <><br /><span className="muted">{i.notes}</span></>}
                        </td>
                        <td className="r">{count}{count !== i.quantity && <span className="muted"> of {i.quantity}</span>}</td>
                        <td className="r">{formatPesos(i.unitPriceCentavos)}</td>
                        <td className="r">{formatPesos(i.unitPriceCentavos * count)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {b.notes && <p><b>Notes:</b> {b.notes}</p>}
            <p className="muted">Booked {formatDay(b.bookedOn)} by {b.createdByName}.</p>
            <div className="actions noprint">
              {open && <Link className="btn ghost" href={`/app/bookings/${b.id}/edit`}>Change booking</Link>}
              <Link className="btn ghost" href={`/app/bookings/${b.id}/receipt`}>Receipt</Link>
            </div>
          </section>
        </div>

        <aside style={{ display: 'grid', gap: 24 }}>
          <section className="card">
            <h2>Balance</h2>
            <div className="big">{formatPesos(Math.max(balance, 0))}</div>
            <p className="muted" style={{ marginTop: 0 }}>{balance < 0 ? `${formatPesos(-balance)} to refund` : `still owed of ${formatPesos(total)}`}</p>
            <div className="list" style={{ marginTop: 12 }}>
              {b.payments.map((p) => (
                <div className="li" key={p.id}>
                  <span>{formatDateTime(p.paidAt)}<br /><span className="muted">{p.method}{p.kind === 'deposit' ? ', deposit' : ''}{p.reference ? `, ${p.reference}` : ''}</span></span>
                  <b style={p.voidedAt ? { textDecoration: 'line-through' } : undefined}>{formatPesos(p.amountCentavos)}</b>
                </div>
              ))}
              {!b.payments.length && <p className="muted">No payments yet.</p>}
              {paid > 0 && <div className="li"><span>Paid so far</span><b>{formatPesos(paid)}</b></div>}
            </div>
            {open && balance > 0 && can(user, 'payments.record') && (
              <Form action={recordPaymentAction} submit="Save payment" reset className="noprint">
                <input type="hidden" name="bookingId" value={b.id} />
                <label htmlFor="amount">Payment, ₱</label>
                <input id="amount" name="amount" inputMode="decimal" defaultValue={pesosInput(balance)} required />
                <label htmlFor="methodId">Paid by</label>
                <select id="methodId" name="methodId" required defaultValue="">
                  <option value="" disabled>Pick one</option>
                  {methods.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <label htmlFor="reference">Reference</label>
                <input id="reference" name="reference" maxLength={80} placeholder="Optional" />
              </Form>
            )}
            {b.status === 'cancelled' && paid > 0 && <p className="say">Refunds arrive with LCH-29.</p>}
          </section>

          {open && can(user, 'bookings.cancel') && (
            <details className="more noprint">
              <summary>Cancel this booking</summary>
              <p className="muted">Its records are kept. Animals already collected stop the cancel.</p>
              <Form action={cancelBookingAction} submit="Cancel booking" danger confirm={`Cancel ${b.number}?`}>
                <input type="hidden" name="id" value={b.id} />
                <label htmlFor="reason">Reason</label>
                <input id="reason" name="reason" required maxLength={300} />
              </Form>
            </details>
          )}
        </aside>
      </div>
    </>
  );
}
