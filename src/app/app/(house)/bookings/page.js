import Link from 'next/link';
import { statusLabels } from '@/lib/animals';
import { bookingStatusLabels } from '@/lib/bookings';
import { formatTime, isDay, manilaDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';
import { getDb } from '@/server/db/client';
import { listBookings } from '@/server/services/bookings';
import { listProducts } from '@/server/services/catalog';
import { requirePage } from '@/server/session';
import Icon from '../../Icon';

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

function PayBadge({ b }) {
  if (b.status === 'cancelled') return b.paid > 0 ? <span className="pill hot">Refund due</span> : null;
  if (b.balance < 0) return <span className="pill hot">Refund due</span>;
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
    upcoming: view === 'upcoming',
    page: Number(pick('page')) || 1,
  };
  const today = manilaDay();
  const db = getDb();
  const [list, products] = await Promise.all([listBookings(db, filters), listProducts(db)]);
  const link = (patch) => `/app/bookings?${new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v))}`;
  const filtered = ['q', 'status', 'service', 'product', 'pickup', 'booked'].some(pick);

  return (
    <>
      <div className="head row">
        <div><h1>Bookings</h1><p>{list.total} {view === 'upcoming' ? 'with pickup from today on' : 'in all'}{filtered ? ', filtered' : ''}</p></div>
        <Link className="btn y" href="/app/bookings/new">New booking</Link>
      </div>
      <div className="body">
        <form role="search">
          <input type="hidden" name="view" value={view} />
          <div className="filters">
            <div style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="q">Booking number, customer, phone, animal code or tag</label>
              <input id="q" name="q" type="search" defaultValue={pick('q')} />
            </div>
            <div><label htmlFor="pickup">Pickup date</label><input id="pickup" name="pickup" type="date" defaultValue={pick('pickup')} /></div>
            <div><label htmlFor="booked">Booked on</label><input id="booked" name="booked" type="date" defaultValue={pick('booked')} /></div>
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
              </span>
              <span className="herd">
                {b.herd.map((a) => (
                  <span key={a.code} className={`ani ${tone[a.status] ?? 'wait'}`}>
                    <span className="code">{a.code}</span>
                    <span className="prod">{a.product}</span>
                    {a.tag && <span className="mark" title={a.house ? `Tag at ${a.house}` : 'Slaughterhouse tag'}><Icon name="tag" size={13} />{a.tag}</span>}
                    <span className="st"><span className="dot" />{statusLabels[a.status]}</span>
                  </span>
                ))}
              </span>
            </Link>
          ))}
          {!list.rows.length && <p>{filtered ? 'No booking matches.' : view === 'upcoming' ? 'No upcoming bookings.' : 'No bookings yet.'}</p>}
        </div>
        {list.pages > 1 && (
          <nav className="pager" aria-label="Pages">
            {list.page > 1 && <Link className="btn ghost" href={link({ page: list.page - 1 })}>Previous</Link>}
            <span>Page {list.page} of {list.pages}</span>
            {list.page < list.pages && <Link className="btn ghost" href={link({ page: list.page + 1 })}>Next</Link>}
          </nav>
        )}
      </div>
    </>
  );
}
