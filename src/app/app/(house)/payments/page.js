import Link from 'next/link';
import { addDays, formatDateTime, formatDay, formatTime, isDay, manilaDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';
import { getDb } from '@/server/db/client';
import { listPayments } from '@/server/services/payments';
import { listPaymentMethods } from '@/server/services/settings';
import { requirePage } from '@/server/session';

export const metadata = { title: 'Payments' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export default async function Payments({ searchParams }) {
  await requirePage('payments.record');
  const sp = await searchParams;
  const pick = (k) => (typeof sp[k] === 'string' ? sp[k] : '');
  const today = manilaDay();
  let from = isDay(pick('from')) ? pick('from') : today;
  let to = isDay(pick('to')) ? pick('to') : from;
  if (from > to) [from, to] = [to, from];
  const methodId = Number(pick('method')) || undefined;
  const kind = ['deposit', 'payment'].includes(pick('kind')) ? pick('kind') : '';
  const q = pick('q').trim();

  const db = getDb();
  const [result, methods] = await Promise.all([listPayments(db, { from, to, methodId, kind, q }), listPaymentMethods(db)]);
  const link = (patch) => `/app/payments?${new URLSearchParams(Object.entries({ from, to, method: methodId ? String(methodId) : '', kind, q, ...patch }).filter(([, v]) => v))}`;
  const periods = [
    ['Today', today, today],
    ['Yesterday', addDays(today, -1), addDays(today, -1)],
    ['Last 7 days', addDays(today, -6), today],
    ['This month', `${today.slice(0, 8)}01`, today],
  ];
  const range = from === to ? (from === today ? 'Today' : shortDay(from)) : `${shortDay(from)} to ${shortDay(to)}`;
  const filtered = Boolean(methodId || kind || q);

  return (
    <>
      <div className="head">
        <h1>Payments</h1>
        <p>{formatDay(today)} · every payment received, by day and method</p>
      </div>
      <div className="body">
        <section className="filterbar" aria-label="Filters">
          <div className="chips" role="group" aria-label="Period">
            <span className="lbl">Period</span>
            {periods.map(([label, f, t]) => (
              <Link key={label} href={link({ from: f, to: t })} aria-current={from === f && to === t ? 'true' : undefined}>{label}</Link>
            ))}
          </div>
          <form className="payfilter" action="/app/payments">
            <label>From<input type="date" name="from" defaultValue={from} max={today} /></label>
            <label>To<input type="date" name="to" defaultValue={to} max={today} /></label>
            <label>Method
              <select name="method" defaultValue={methodId ?? ''}>
                <option value="">All methods</option>
                {methods.map((m) => <option key={m.id} value={m.id}>{m.name}{m.active ? '' : ' (not offered)'}</option>)}
              </select>
            </label>
            <label>Kind
              <select name="kind" defaultValue={kind}>
                <option value="">Deposits and payments</option>
                <option value="deposit">Deposits only</option>
                <option value="payment">Payments only</option>
              </select>
            </label>
            <label className="grow">Search<input type="search" name="q" defaultValue={q} placeholder="Booking number, customer or reference" /></label>
            <button className="btn">Show</button>
          </form>
          {filtered && <p className="muted small fnote">Filtered · <Link className="more-link" href={link({ method: '', kind: '', q: '' })}>Clear filters</Link></p>}
        </section>

        <section className="stats" aria-label="Totals">
          <div className="stat mint">
            <div className="k">Collected</div>
            <div className="v">{formatPesos(result.total)}</div>
            <div className="note">{range} · {result.count} payment{result.count === 1 ? '' : 's'}</div>
          </div>
          {result.byMethod.map((m) => (
            <Link key={m.methodId} className="stat stone" href={link({ method: String(m.methodId) })}>
              <div className="k">{m.name}</div>
              <div className="v">{formatPesos(m.centavos)}</div>
              <div className="note">{m.n} payment{m.n === 1 ? '' : 's'}</div>
            </Link>
          ))}
        </section>

        <section className="panel" aria-labelledby="list-h">
          <h2 id="list-h">{range}</h2>
          {!result.days.length && <p className="muted">No payments{filtered ? ' match these filters' : ''} for this period.</p>}
          {result.days.map((d) => (
            <div key={d.day} className="payday">
              {from !== to && (
              <div className="paydayhead">
                <b>{d.day === today ? 'Today' : shortDay(d.day)}</b>
                <span>{formatPesos(d.centavos)} · {d.count} payment{d.count === 1 ? '' : 's'}</span>
              </div>
              )}
              <ul className="paylist">
                {d.payments.map((p) => (
                  <li key={p.id} className={p.voidedAt ? 'voided' : ''}>
                    <span className="time">{formatTime(p.paidAt)}</span>
                    <span className="who">
                      <Link href={`/app/bookings/${p.bookingId}`}>{p.customerName}</Link> <span className="muted small">· {p.number}</span><br />
                      <span className="muted small">
                        {p.method}{p.kind === 'deposit' ? ' · deposit' : ''}{p.reference ? ` · ${p.reference}` : ''} · received by {p.receivedByName}
                        {p.voidedAt && <> · <b className="bad">voided</b>{p.voidedByName ? ` by ${p.voidedByName}` : ''}{p.voidReason ? `: ${p.voidReason}` : ''}</>}
                      </span>
                    </span>
                    {p.photo && (
                      <a className="thumb" href={`/app/photos/${p.photo.id}`} target="_blank" rel="noopener" title={`Who collected, ${formatDateTime(p.photo.createdAt)}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/app/photos/${p.photo.id}`} alt={`Who collected ${p.number}`} loading="lazy" />
                      </a>
                    )}
                    <b className="amt">{formatPesos(p.amountCentavos)}</b>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {result.more && <p className="muted small">Showing the latest 300. Pick a shorter period to see the rest; the totals above count them all.</p>}
        </section>
      </div>
    </>
  );
}
