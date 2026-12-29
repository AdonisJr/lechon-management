import Link from 'next/link';
import { kindOf, statusLabels } from '@/lib/animals';
import { addDays, formatDay, formatTime, isDay, manilaDay } from '@/lib/manila';
import { formatPesos, pesosInput } from '@/lib/money';
import { can } from '@/lib/permissions';
import { byBooking, extrasText } from '@/lib/print';
import { readTimeRange, timeRangeLabel } from '@/lib/timeRange';
import { getDb } from '@/server/db/client';
import { listProducts } from '@/server/services/catalog';
import { pickupQueue } from '@/server/services/pickup';
import { getSettings, listPaymentMethods } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import { addPhotoAction, undoReleaseAction } from '../../actions';
import Form from '../../Form';
import LiveSearch from '../../LiveSearch';
import PhotoField from '../../PhotoField';
import PrintButton from '../../PrintButton';
import PrintSheet from '../../PrintSheet';
import TimeRangeFields from '../../TimeRangeFields';
import ReleaseCard from './ReleaseCard';

export const metadata = { title: 'Pickup' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

export default async function Pickup({ searchParams }) {
  const user = await requirePage('pickup.manage');
  const sp = await searchParams;
  const pick = (k) => (typeof sp[k] === 'string' ? sp[k] : '');
  const q = pick('q').trim();
  const range = readTimeRange(pick);
  const product = pick('product');
  const productId = Number(product) || undefined;
  const db = getDb();
  const [{ today, day, books, ready, waiting, collected }, allMethods, products, settings] = await Promise.all([
    pickupQueue(db, { day: isDay(pick('day')) ? pick('day') : undefined, q, ...range, productId }), listPaymentMethods(db), listProducts(db), getSettings(db),
  ]);
  const productName = products.find((p) => p.id === productId)?.name;
  const isToday = day === today;
  const dayName = isToday ? 'today' : day === addDays(today, -1) ? 'yesterday' : day === addDays(today, 1) ? 'tomorrow' : `on ${shortDay(day)}`;
  const link = (patch) => `/app/pickup?${new URLSearchParams(Object.entries({ day: isToday ? '' : day, q, product: productName ? product : '', ...range, ...patch }).filter(([, v]) => v))}`;
  const days = [['Yesterday', addDays(today, -1)], ['Today', today], ['Tomorrow', addDays(today, 1)]];
  const canPay = can(user, 'payments.record');
  const methods = allMethods.filter((m) => m.active).map((m) => ({ id: m.id, name: m.name }));
  const when = (moment) => `${manilaDay(moment) === today ? '' : `${shortDay(manilaDay(moment))}, `}${formatTime(moment)}`;
  // Plain values for the client cards.
  const card = (b) => ({
    id: b.id, number: b.number, customerName: b.customerName, customerPhone: b.customerPhone,
    pickup: when(b.pickupAt), late: b.late, dueToday: b.dueToday, extras: extrasText(b.charges, b.discountCentavos),
    balance: b.summary.balance, owed: formatPesos(b.summary.balance), owedInput: pesosInput(Math.max(b.summary.balance, 0)), readyCount: b.readyCount, paid: formatPesos(b.summary.paid), total: formatPesos(b.summary.total), payment: b.summary.payment,
    animals: b.animals.map((a) => ({
      id: a.id, code: a.code, status: a.status, label: statusLabels[a.status],
      what: [`${a.productName}${a.quantity > 1 ? `, ${a.unitNumber} of ${a.quantity}` : ''}`, a.size, kindOf(a.service, a.kilos)].filter(Boolean).join(' · '),
    })),
    notices: b.notices.map((n) => ({ id: n.id, label: n.label, at: when(n.createdAt), by: n.by, notes: n.notes })),
  });
  const owed = ready.filter((b) => b.summary.balance > 0).length;

  return (
    <>
      <div className="head row">
        <div>
          <h1>Pickup</h1>
          <p>{formatDay(day)}{isToday ? '' : ' · not today'} · hand cooked animals to customers, one by one</p>
        </div>
        <p className="cookstats">
          <span className="pill ok">{ready.length} ready</span>
          <span className="pill y">{waiting.length} not ready</span>
          <span className="pill off">{collected.length} collected {dayName}</span>
        </p>
      </div>
      <div className="body">
        <section className="filterbar" aria-label="Filters">
          <div className="chips" role="group" aria-label="Pickup day">
            <span className="lbl">Pickup day</span>
            {days.map(([label, d]) => <Link key={label} href={link({ day: d === today ? '' : d })} aria-current={day === d ? 'true' : undefined}>{label}</Link>)}
          </div>
          <form className="payfilter" action="/app/pickup">
            <label>Day<input type="date" name="day" defaultValue={day} /></label>
            <label>Product
              <select name="product" defaultValue={productName ? product : ''}>
                <option value="">All</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <TimeRangeFields after={range.after} before={range.before} idPrefix="pk" />
            <LiveSearch value={q} placeholder="Customer, phone, tag, code, booking, product, kilos…" />
            <button className="btn">Show</button>
            <PrintButton label="Print list" className="btn ghost" />
          </form>
          {(q || productName || range.after || range.before) && (
            <p className="muted small fnote">
              Showing{productName ? <> <b className="ink">{productName}</b></> : null}{range.after || range.before ? <> pickups <b className="ink">{timeRangeLabel(range)}</b></> : null}{q ? <> matching <b className="ink">{q}</b></> : null}
              {' · '}<Link className="more-link" href={link({ q: '', product: '', after: '', before: '' })}>Clear</Link>
            </p>
          )}
        </section>

        <section aria-labelledby="ready-h">
          <h2 id="ready-h">Ready to release <span className="count">{ready.length}</span></h2>
          {owed > 0 && <p className="muted small">{owed === 1 ? 'One booking still owes' : `${owed} bookings still owe`} money. Take the payment on the card, or release anyway; you will be asked to confirm.</p>}
          {ready.length ? <div className="pickgrid">{ready.map((b) => <ReleaseCard key={b.id} book={card(b)} methods={methods} canPay={canPay} />)}</div>
            : <p className="say">{q ? `Nothing ready for pickup matches "${q}" ${dayName}.` : <>Nothing is ready for pickup{isToday ? '' : ` ${dayName}`}. Animals show up here once they are marked ready on the <Link href="/app/cooking">Cooking</Link> page.</>}</p>}
        </section>

        <section aria-labelledby="waiting-h">
          <h2 id="waiting-h">{isToday ? 'Due today or late' : `Due ${dayName}`}, not ready yet <span className="count">{waiting.length}</span></h2>
          {waiting.length ? <div className="pickgrid">{waiting.map((b) => <ReleaseCard key={b.id} book={card(b)} methods={methods} canPay={canPay} />)}</div>
            : <p className="muted">No other pickups due {dayName}{q ? ' match this search' : ''}.</p>}
        </section>

        <section className="panel" aria-labelledby="done-h">
          <h2 id="done-h">Collected {dayName} <span className="count">{collected.length}</span></h2>
          {collected.length ? (
            <ul className="collected">
              {collected.map((c) => (
                <li key={c.id}>
                  {c.photo && (
                    <a className="thumb" href={`/app/photos/${c.photo.id}`} target="_blank" rel="noopener" title="Open the photo">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/app/photos/${c.photo.id}`} alt={`Who collected ${c.animal.code}`} loading="lazy" />
                    </a>
                  )}
                  <span>
                    <span className="tag">{c.animal.code}</span> {c.animal.productName} · {kindOf(c.animal.service, c.animal.kilos)} · <Link href={`/app/bookings/${c.booking.id}`}>{c.booking.customerName}</Link>
                    <span className="muted small"><br />{formatTime(c.createdAt)}{c.by ? ` by ${c.by}` : ''}{c.remarks && c.remarks !== 'Collected' ? ` · ${c.remarks}` : ''}</span>
                    <details className="more photo">
                      <summary>{c.photo ? 'Another photo' : 'Add photo'}</summary>
                      <Form action={addPhotoAction} submit="Save photo" className="moveform" reset>
                        <input type="hidden" name="bookingId" value={c.booking.id} />
                        <input type="hidden" name="animalIds" value={JSON.stringify([c.animal.id])} />
                        <PhotoField />
                      </Form>
                    </details>
                  </span>
                  <Form action={undoReleaseAction} confirm={`Undo the release of ${c.animal.code}? It goes back to ready for pickup.`}>
                    <input type="hidden" name="id" value={c.animal.id} />
                    <button className="btn ghost small">Undo</button>
                  </Form>
                </li>
              ))}
            </ul>
          ) : <p className="muted">{q ? `Nothing collected ${dayName} matches this search.` : isToday ? 'Nothing collected yet today.' : `Nothing collected ${dayName}.`}</p>}
        </section>
        <PrintSheet business={settings.businessName} title="Pickup" day={formatDay(day)} range={[productName, timeRangeLabel(range), q ? `matching "${q}"` : ''].filter(Boolean).join(' · ')}
          groups={byBooking(books.flatMap((b) => b.animals.map((a) => ({
            bookingId: b.id, number: b.number, customer: b.customerName, phone: b.customerPhone, pickupAt: b.pickupAt, balance: b.summary.balance,
            extras: extrasText(b.charges, b.discountCentavos),
            code: a.code, tag: a.tag, product: a.productName, kilos: a.kilos, service: a.service, status: a.status,
          }))))} />
      </div>
    </>
  );
}
