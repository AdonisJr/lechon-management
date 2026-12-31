import Link from 'next/link';
import { atSlaughterhouse, jumpTargets, kindOf, priceNote, responsibility, statusLabels, trail } from '@/lib/animals';
import { bookingStatusLabels } from '@/lib/bookings';
import { formatDateTime, formatDay } from '@/lib/manila';
import { formatPesos, pesosInput } from '@/lib/money';
import { can } from '@/lib/permissions';
import { bookingTimeline, cookingSteps } from '@/lib/trace';
import { getDb } from '@/server/db/client';
import { listPaymentMethods } from '@/server/services/settings';
import { listSlaughterhouses } from '@/server/services/slaughterhouse';
import { requirePage } from '@/server/session';
import { cancelBookingAction, moveAheadAction, recordPaymentAction, removePhotoAction, setTagAction } from '../../../actions';
import CookSteps from '../../../CookSteps';
import Form from '../../../Form';
import { loadBooking } from './load';
import Timeline from './Timeline';

export async function generateMetadata({ params }) {
  return { title: (await loadBooking(params)).number };
}

export default async function Booking({ params }) {
  const user = await requirePage('bookings.manage');
  const [b, methods, allHouses] = await Promise.all([loadBooking(params), listPaymentMethods(getDb()), listSlaughterhouses(getDb())]);
  const houses = allHouses.filter((h) => h.active);
  const { total, paid, balance, payment, extras, discount, subtotal } = b.summary;
  const charges = b.charges.filter((c) => !c.removedAt);
  const open = b.status !== 'cancelled';
  const active = b.animals.filter((a) => a.status !== 'cancelled').length;
  const canPickup = can(user, 'pickup.manage');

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
                      <b>{a.productName}{a.quantity > 1 ? `, ${a.unitNumber} of ${a.quantity}` : ''}</b> · {kindOf(a.service, a.kilos)}<br />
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
                  {a.trip && a.status !== 'cancelled' && b.status !== 'cancelled' && (
                    <details className="more noprint">
                      <summary>{a.trip.tagNumber ? 'Fix tag' : 'Add tag'}</summary>
                      <Form action={setTagAction} submit="Save tag" className="moveform">
                        <input type="hidden" name="id" value={a.id} />
                        <label htmlFor={`st${a.id}`}>Tag number</label>
                        <input id={`st${a.id}`} name="tag" maxLength={40} required defaultValue={a.trip.tagNumber ?? ''} placeholder="The mark on it, such as ORANGE 035" />
                        <p className="muted small" style={{ margin: 0 }}>Its step stays the same. The change is logged with who made it.</p>
                      </Form>
                    </details>
                  )}
                  {a.prep && (
                    <p className="muted small prepline">
                      Prepared by <b className="ink">{a.prep.staffName}</b> · started {formatDateTime(a.prep.startedAt)}
                      {a.prep.finishedAt && <> · finished {formatDateTime(a.prep.finishedAt)}</>}
                      {a.prep.notes && <><br />{a.prep.notes}</>}
                    </p>
                  )}
                  <CookSteps steps={cookingSteps(a.cooking)} when={formatDateTime} />
                  {open && jumpTargets(a).length > 0 && (
                    <details className="more noprint">
                      <summary>Move ahead</summary>
                      <Form action={moveAheadAction} submit={`Move ${a.code}`} className="moveform">
                        <input type="hidden" name="id" value={a.id} />
                        <label htmlFor={`to${a.id}`}>Move to</label>
                        <select id={`to${a.id}`} name="to" required defaultValue="">
                          <option value="" disabled>Pick a step</option>
                          {jumpTargets(a).map((t) => <option key={t.to} value={t.to}>{t.label}</option>)}
                        </select>
                        {a.route === 'slaughterhouse' && !a.trip?.tagNumber && (a.status === 'awaiting_delivery' || atSlaughterhouse.includes(a.status)) && (
                          <>
                            <label htmlFor={`tg${a.id}`}>Tag number</label>
                            <input id={`tg${a.id}`} name="tag" maxLength={40} placeholder="Optional, the mark on it" />
                          </>
                        )}
                        {a.route === 'slaughterhouse' && a.status === 'awaiting_delivery' && houses.length > 1 && (
                          <>
                            <label htmlFor={`sh${a.id}`}>Slaughtered at</label>
                            <select id={`sh${a.id}`} name="slaughterhouseId" required defaultValue="">
                              <option value="" disabled>Pick one</option>
                              {houses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                            </select>
                          </>
                        )}
                        <label htmlFor={`nt${a.id}`}>Note</label>
                        <input id={`nt${a.id}`} name="notes" maxLength={300} placeholder="Optional" />
                        <p className="muted small" style={{ margin: 0 }}>The steps it skips are recorded in its history.</p>
                      </Form>
                    </details>
                  )}
                  {a.photos.length > 0 && (
                    <div className="photos" aria-label={`Who collected ${a.code}`}>
                      {a.photos.map((p) => (
                        <figure key={p.id}>
                          <a href={`/app/photos/${p.id}`} target="_blank" rel="noopener" title="Open the photo">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/app/photos/${p.id}`} alt={`Who collected ${a.code}`} loading="lazy" />
                          </a>
                          <figcaption className="muted small">
                            {formatDateTime(p.createdAt)} · {p.by}
                            {canPickup && (
                              <Form action={removePhotoAction} confirm="Remove this photo? It cannot be brought back.">
                                <input type="hidden" name="id" value={p.id} />
                                <button className="linkbtn small">Remove</button>
                              </Form>
                            )}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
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

          <section aria-labelledby="timeline-h">
            <h2 id="timeline-h">Timeline</h2>
            <p className="muted small" style={{ marginTop: 0 }}>Everything that happened to this booking, when, and who did it: payments, the slaughterhouse, preparing, cooking, and pickup with the photo of who collected.</p>
            <Timeline events={bookingTimeline(b)} />
          </section>

          <section>
            <h2>What was booked</h2>
            <div className="scroll">
              <table>
                <thead><tr><th>Item</th><th>Animal</th><th className="r">Amount</th></tr></thead>
                <tbody>
                  {b.items.map((i) => {
                    const herd = b.animals.filter((a) => a.bookingItemId === i.id);
                    const count = herd.filter((a) => a.status !== 'cancelled').length;
                    return (
                      <tr key={i.id}>
                        <td>
                          <b>{i.productName}</b> {i.service}{i.kilos ? `, ${i.kilos} kg` : ''}
                          {i.listPriceCentavos != null && i.listPriceCentavos !== i.unitPriceCentavos && <><br /><span className="muted">Package price {formatPesos(i.listPriceCentavos)}, adjusted</span></>}
                          {i.notes && <><br /><span className="muted">{i.notes}</span></>}
                          {priceNote(i) && <><br /><span className="pill y">{priceNote(i)}</span></>}
                        </td>
                        <td>{herd.map((a) => <span key={a.id} className={`tag${a.status === 'cancelled' ? ' off' : ''}`} title={a.status === 'cancelled' ? 'Removed' : undefined}>{a.code}</span>)}</td>
                        <td className="r">{formatPesos(i.unitPriceCentavos * count)}{count > 1 && <><br /><span className="muted small">{count} × {formatPesos(i.unitPriceCentavos)}</span></>}{!count && <><br /><span className="muted small">Removed</span></>}</td>
                      </tr>
                    );
                  })}
                  {charges.map((c) => (
                    <tr key={`c${c.id}`} className="extra">
                      <td><b>{c.label}</b><br /><span className="muted small">Extra charge, added by {c.by}</span></td>
                      <td />
                      <td className="r">{formatPesos(c.amountCentavos)}</td>
                    </tr>
                  ))}
                </tbody>
                {(extras > 0 || discount > 0) && (
                  <tfoot>
                    {discount > 0 && <tr><td colSpan={2}>Subtotal</td><td className="r">{formatPesos(subtotal)}</td></tr>}
                    {discount > 0 && <tr><td colSpan={2}>Discount</td><td className="r">−{formatPesos(discount)}</td></tr>}
                    <tr><th colSpan={2}>Total</th><th className="r">{formatPesos(total)}</th></tr>
                  </tfoot>
                )}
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
          {b.notices.length > 0 && (
            <section className="card">
              <h2>Customer told</h2>
              {b.notices.map((n) => (
                <p key={n.id} className="small" style={{ margin: '4px 0' }}>
                  {n.label} · {formatDateTime(n.createdAt)} · {n.by}{n.notes ? <span className="muted"> · {n.notes}</span> : null}
                </p>
              ))}
            </section>
          )}
          <section className="card" id="payments">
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
