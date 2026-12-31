import Link from 'next/link';
import { kindOf } from '@/lib/animals';
import { statusLabels } from '@/lib/animals';
import { bookingStatusLabels } from '@/lib/bookings';
import { formatDay, formatTime, isDay, manilaDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';
import { byBooking, extrasText } from '@/lib/print';
import { readTimeRange, timeRangeLabel } from '@/lib/timeRange';
import { getDb } from '@/server/db/client';
import { PAGE_SIZES, listBookings } from '@/server/services/bookings';
import { listProducts } from '@/server/services/catalog';
import { getSettings } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import Icon from '../../Icon';
import PrintButton from '../../PrintButton';
import PrintSheet from '../../PrintSheet';
import TimeRangeFields from '../../TimeRangeFields';

export const metadata = { title: 'Bookings' };

// Colour groups for an animal's status: waiting, at the slaughterhouse, ready, with us, cooking, done, removed.
const tone = {
  awaiting_delivery: 'wait', delivered: 'sh', received: 'sh', slaughtered: 'sh', ready_for_retrieval: 'ready',
  retrieved: 'ours', in_storage: 'ours', preparing: 'ours', prepared: 'ours', scheduled: 'ours',
  cooking: 'fire', cooked: 'ready', ready_for_pickup: 'ready', collected: 'done', cancelled: 'gone',
};
const statusPill = { open: '', partially_completed: ' y', completed: ' ok', cancelled: ' off' };
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const shortDay = (moment) => new Date(moment).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

function when(pickupAt, today) {
  const d = dayDiff(manilaDay(new Date(pickupAt)), today);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  return d > 0 ? `In ${d} days` : `${-d} days ago`;
}

/** Page numbers to show: the first, the last, and two either side of the current one, with gaps. */
function pageNumbers(page, pages) {
  const keep = [...new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return keep.flatMap((n, i) => (i && n - keep[i - 1] > 1 ? ['gap', n] : [n]));
}

function PayBadge({ b }) {
  if (b.status === 'cancelled') return b.paid > 0 ? <span className="pill hot">Refund due</span> : null;
  if (b.balance < 0) return <span className="pill hot">Refund due</span>;
  if (b.unpriced) return <span className="pill y">No price yet</span>;
  if (b.total === 0) return <span className="pill off">Nothing to pay</span>;
  if (b.balance === 0) return <span className="pill ok">Paid</span>;
  if (b.paid > 0) return <span className="pill y">{formatPesos(b.balance)} due</span>;
  return <span className="pill hot">Unpaid</span>;
}

export default async function Bookings({ searchParams }) {
  await requirePage('bookings.manage');
  const sp = await searchParams;
  const pick = (k) => (typeof sp[k] === 'string' ? sp[k] : '');
  const view = pick('view') || 'upcoming';
  const filters = {
    q: pick('q'),
    status: Object.keys(bookingStatusLabels).includes(pick('status')) ? pick('status') : undefined,
    service: ['ORDER', 'LABOR'].includes(pick('service')) ? pick('service') : undefined,
    productId: Number(pick('product')) || undefined,
    pickupDay: isDay(pick('pickup')) ? pick('pickup') : undefined,
    bookedOn: isDay(pick('booked')) ? pick('booked') : undefined,
    ...readTimeRange(pick),
    upcoming: view === 'upcoming',
    page: Number(pick('page')) || 1,
    perPage: Number(pick('per')) || PAGE_SIZES[0],
  };
  // Just saved a booking: say so, with a link to it.
  const savedId = Number(pick('saved')) || null;
  const savedNumber = /^LCH-\d{4}-\d{4,}$/.test(pick('n')) ? pick('n') : 'The booking';
  const today = manilaDay();
  const db = getDb();
  const [list, products, settings] = await Promise.all([listBookings(db, filters), listProducts(db), getSettings(db)]);
  const link = (patch) => `/app/bookings?${new URLSearchParams(Object.entries({ ...sp, saved: '', n: '', ...patch }).filter(([, v]) => v))}`;
  const filtered = ['q', 'status', 'service', 'product', 'pickup', 'booked'].some(pick) || Boolean(filters.after || filters.before);
  // The printed list: this page's bookings, each animal still on it.
  const printed = byBooking(list.rows.flatMap((b) => b.herd.filter((a) => a.status !== 'cancelled' || b.status === 'cancelled').map((a) => ({
    bookingId: b.id, number: b.number, customer: b.customerName, phone: b.customerPhone, pickupAt: b.pickupAt, balance: b.status === 'cancelled' ? null : b.balance,
    extras: extrasText(b.extras, b.discountCentavos),
    code: a.code, tag: a.tag, product: a.product, kilos: a.kilos, service: a.service, status: a.status,
  }))));
  const printRange = [filters.pickupDay ? `Pickup ${formatDay(filters.pickupDay)}` : view === 'upcoming' ? 'Pickup from today on' : null, timeRangeLabel(filters)].filter(Boolean).join(' · ');

  return (
    <>
      <div className="head row">
        <div><h1>Bookings</h1><p>{list.total} {view === 'upcoming' ? 'with pickup from today on' : 'in all'}{filtered ? ', filtered' : ''}</p></div>
        <Link className="btn y" href="/app/bookings/new">New booking</Link>
      </div>
      <div className="body">
        {savedId && (
          <p className="say" role="status">
            {savedNumber} was saved. <Link href={`/app/bookings/${savedId}`}>Open it</Link> · <Link href={link({})}>Dismiss</Link>
          </p>
        )}
        <form role="search">
          <input type="hidden" name="view" value={view} />
          <div className="filters">
            <div style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="q">Booking number, customer, phone, animal code or tag</label>
              <input id="q" name="q" type="search" defaultValue={pick('q')} />
            </div>
            <div><label htmlFor="pickup">Pickup date</label><input id="pickup" name="pickup" type="date" defaultValue={pick('pickup')} /></div>
            <div><label htmlFor="booked">Booked on</label><input id="booked" name="booked" type="date" defaultValue={pick('booked')} /></div>
            <div className="timepair"><TimeRangeFields after={filters.after} before={filters.before} idPrefix="bk" /></div>
            <div>
              <label htmlFor="service">Service</label>
              <select id="service" name="service" defaultValue={pick('service')}><option value="">Any</option><option>ORDER</option><option>LABOR</option></select>
            </div>
            <div>
              <label htmlFor="product">Product</label>
              <select id="product" name="product" defaultValue={pick('product')}>
                <option value="">Any</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="status">Status</label>
              <select id="status" name="status" defaultValue={pick('status')}>
                <option value="">Any</option>{Object.entries(bookingStatusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="actions">
            <button className="btn">Search</button>
            {filtered && <Link className="btn ghost" href={`/app/bookings?view=${view}`}>Clear</Link>}
            <Link className="btn ghost" href={link({ view: view === 'upcoming' ? 'all' : 'upcoming', page: '' })}>
              {view === 'upcoming' ? 'Show past bookings too' : 'Upcoming only'}
            </Link>
            <PrintButton label="Print list" className="btn ghost" />
          </div>
        </form>

        <div className="rows">
          {list.rows.map((b) => (
            <Link key={b.id} href={`/app/bookings/${b.id}`} className={`bk${b.status === 'cancelled' ? ' gone' : ''}`}>
              <span className="who">
                <span className="name">{b.customerName}</span>
                <span className="sub">{b.number}{b.customerPhone ? ` · ${b.customerPhone}` : ''}</span>
              </span>
              <span className="when">
                <b>{shortDay(b.pickupAt)}, {formatTime(b.pickupAt)}</b>
                <span className="sub">{when(b.pickupAt, today)}</span>
              </span>
              <span className="money">
                <b>{formatPesos(b.total)}</b>
                <span className="badges">
                  <span className={`pill${statusPill[b.status]}`}>{bookingStatusLabels[b.status]}</span>
                  <PayBadge b={b} />
                </span>
                {(b.extras.length > 0 || b.discountCentavos > 0) && (
                  <span className="sub">
                    {b.extras.map((x) => `+ ${x.label} ${formatPesos(x.amountCentavos)}`).join(', ')}
                    {b.extras.length > 0 && b.discountCentavos > 0 ? ' · ' : ''}
                    {b.discountCentavos > 0 ? `Discount ${formatPesos(b.discountCentavos)}` : ''}
                  </span>
                )}
              </span>
              <span className="herd">
                {b.herd.map((a) => (
                  <span key={a.code} className={`ani ${tone[a.status] ?? 'wait'}`}>
                    <span className="code">{a.code}</span>
                    <span className="prod">{a.product}</span>
                    <span className="svc">{kindOf(a.service, a.kilos)}</span>
                    {a.tag && <span className="mark" title={a.house ? `Tag at ${a.house}` : 'Slaughterhouse tag'}><Icon name="tag" size={13} />{a.tag}</span>}
                    <span className="st"><span className="dot" />{statusLabels[a.status]}</span>
                  </span>
                ))}
              </span>
            </Link>
          ))}
          {!list.rows.length && <p>{filtered ? 'No booking matches.' : view === 'upcoming' ? 'No upcoming bookings.' : 'No bookings yet.'}</p>}
        </div>
        {list.total > 0 && (
          <nav className="pager" aria-label="Pages">
            <span className="count">{list.from}–{list.to} of {list.total}</span>
            {list.pages > 1 && (
              <span className="pages">
                {list.page > 1 ? <Link className="btn ghost small" href={link({ page: list.page - 1 })}>Previous</Link> : null}
                {pageNumbers(list.page, list.pages).map((n, i) => (n === 'gap'
                  ? <span key={`g${i}`} className="gap">…</span>
                  : <Link key={n} href={link({ page: n })} className={`num${n === list.page ? ' on' : ''}`} aria-current={n === list.page ? 'page' : undefined}>{n}</Link>))}
                {list.page < list.pages ? <Link className="btn ghost small" href={link({ page: list.page + 1 })}>Next</Link> : null}
              </span>
            )}
            <span className="per">
              Show
              {PAGE_SIZES.map((s) => (
                <Link key={s} href={link({ per: s === PAGE_SIZES[0] ? '' : s, page: '' })} className={`num${s === list.perPage ? ' on' : ''}`} aria-current={s === list.perPage ? 'true' : undefined}>{s}</Link>
              ))}
            </span>
          </nav>
        )}
        <PrintSheet business={settings.businessName} title="Bookings" day={formatDay(today)} range={printRange} groups={printed}
          note={list.pages > 1 ? `Page ${list.page} of ${list.pages} (${list.from}–${list.to} of ${list.total}). Show 100 per page to print more.` : null} />
      </div>
    </>
  );
}
