import Link from 'next/link';
import { count, isNull } from 'drizzle-orm';
import { formatDay, formatTime, manilaDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';
import { can } from '@/lib/permissions';
import { getDb } from '@/server/db/client';
import { customers, users } from '@/server/db/schema';
import { listBookings, todayCounts } from '@/server/services/bookings';
import { listProducts } from '@/server/services/catalog';
import { prepCounts } from '@/server/services/preparation';
import { cookingCounts } from '@/server/services/cooking';
import { pickupCounts } from '@/server/services/pickup';
import { slaughterCounts } from '@/server/services/slaughterhouse';
import { requirePage } from '@/server/session';
import Clock from '../Clock';
import Icon from '../Icon';

export const metadata = { title: 'Today' };

const weekday = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'long' });
const shortDay = (moment) => new Date(moment).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

function Trend({ now, before, day }) {
  if (!before) return <span>{now ? 'None' : 'Also none'} last {weekday(day)}</span>;
  const change = Math.round(((now - before) / before) * 100);
  return (
    <>
      <span className={change >= 0 ? 'up' : 'dn'}><Icon name={change >= 0 ? 'trend' : 'down'} size={15} />{change >= 0 ? '+' : ''}{change}%</span>
      vs last {weekday(day)}
    </>
  );
}

function PayBadge({ b }) {
  if (b.total > 0 && b.balance <= 0) return <span className="pill ok">Paid</span>;
  if (b.paid > 0) return <span className="pill y">{formatPesos(b.balance)} due</span>;
  return <span className="pill hot">Unpaid</span>;
}

export default async function Today() {
  const user = await requirePage();
  const db = getDb();
  const seesBookings = can(user, 'bookings.manage');
  const admin = can(user, 'settings.manage');
  const seesSlaughter = can(user, 'slaughterhouse.manage');
  const seesPrep = can(user, 'preparation.manage');
  const seesCooking = can(user, 'cooking.manage');
  const seesPickup = can(user, 'pickup.manage');
  const [counts, upcoming, products, [c], [u], sh, prep, cooking, pick] = await Promise.all([
    todayCounts(db),
    seesBookings ? listBookings(db, { upcoming: true }) : { rows: [] },
    listProducts(db),
    db.select({ n: count() }).from(customers).where(isNull(customers.deletedAt)),
    db.select({ n: count() }).from(users),
    seesSlaughter ? slaughterCounts(db) : null,
    seesPrep ? prepCounts(db) : null,
    seesCooking ? cookingCounts(db) : null,
    seesPickup ? pickupCounts(db) : null,
  ]);
  const today = counts.today;
  const lastWeekDay = new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const next = upcoming.rows.filter((b) => b.status !== 'cancelled').slice(0, 6);

  const active = products.filter((p) => p.active);
  const priced = active.filter((p) => p.packages.some((k) => k.active)).length;
  const steps = [
    { done: priced === active.length && priced > 0, href: '/app/settings', text: `Set package prices: ${priced} of ${active.length} products have one.`, admin: true },
    { done: u.n > 1, href: '/app/users', text: u.n > 1 ? `${u.n} people have accounts.` : 'Add accounts for your staff.', admin: true },
    { done: c.n > 0, href: '/app/customers/new', text: c.n ? `${c.n} customer${c.n > 1 ? 's' : ''} saved.` : 'Add your first customer.' },
  ].filter((step) => admin || !step.admin);
  const setupLeft = steps.some((s) => !s.done);

  return (
    <>
      <div className="head row">
        <div>
          <h1>Good day, {user.name.split(' ')[0]}</h1>
          <p>{formatDay(today)} · bookings, pickups and money to collect</p>
        </div>
        <div className="tools">
          <Clock />
          {seesBookings && <Link className="btn y" href="/app/bookings/new"><Icon name="plus" size={18} />New booking</Link>}
        </div>
      </div>
      <div className="body">
        <section className="stats" aria-label="Today in numbers">
          <a className="stat amber" href={`/app/bookings?view=all&booked=${today}`}>
            <div className="k">Booked today</div>
            <div className="v">{counts.taken.n}</div>
            <div className="note"><Trend now={counts.taken.n} before={counts.lastWeek} day={lastWeekDay} /></div>
            <div className="note">{counts.taken.order} with ORDER · {counts.taken.labor} with LABOR</div>
            <span className="ico"><Icon name="bookings" size={22} /></span>
          </a>
          <a className="stat fire" href={`/app/bookings?pickup=${today}`}>
            <div className="k">Pickups today</div>
            <div className="v">{counts.pickups}</div>
            <div className="note">Customers collecting today</div>
            <span className="ico"><Icon name="cooking" size={22} /></span>
          </a>
          <a className="stat mint" href="/app/bookings">
            <div className="k">Animals this week</div>
            <div className="v">{counts.animalsThisWeek}</div>
            <div className="note">To be ready in the next 7 days</div>
            <span className="ico"><Icon name="pickup" size={22} /></span>
          </a>
          <div className="stat stone">
            <div className="k">To collect</div>
            <div className="v">{formatPesos(counts.owed.centavos)}</div>
            <div className="note">Owed on {counts.owed.bookings} booking{counts.owed.bookings === 1 ? '' : 's'}</div>
            <span className="ico"><Icon name="peso" size={22} /></span>
          </div>
        </section>

        {sh && (
          <section className="stats three" aria-label="Slaughterhouse">
            <a className={`stat ${sh.due ? 'fire' : 'amber'}`} href="/app/slaughterhouse?stage=deliver">
              <div className="k">To deliver</div>
              <div className="v">{sh.deliver}</div>
              <div className="note">{sh.due ? <span className="dn">{sh.due} due by today</span> : 'None due yet'}</div>
              <span className="ico"><Icon name="slaughterhouse" size={22} /></span>
            </a>
            <a className="stat stone" href="/app/slaughterhouse?stage=at">
              <div className="k">At slaughterhouse</div>
              <div className="v">{sh.at}</div>
              <div className="note">Delivered, tagged or slaughtered</div>
              <span className="ico"><Icon name="clock" size={22} /></span>
            </a>
            <a className="stat mint" href="/app/slaughterhouse?stage=ready">
              <div className="k">Ready to retrieve</div>
              <div className="v">{sh.ready}</div>
              <div className="note">{sh.retrieved} retrieved today</div>
              <span className="ico"><Icon name="pickup" size={22} /></span>
            </a>
          </section>
        )}

        {prep && (
          <section className={`stats${cooking === null ? ' three' : ''}`} aria-label="Preparation and cooking">
            <a className={`stat ${prep.late ? 'fire' : 'amber'}`} href="/app/preparation?stage=waiting">
              <div className="k">Awaiting preparation</div>
              <div className="v">{prep.waiting}</div>
              <div className="note">{prep.late ? <span className="dn">{prep.late} late to cook</span> : 'Retrieved or in storage'}</div>
              <span className="ico"><Icon name="preparation" size={22} /></span>
            </a>
            <a className="stat stone" href="/app/preparation?stage=preparing">
              <div className="k">Preparing</div>
              <div className="v">{prep.preparing}</div>
              <div className="note">Started, not finished</div>
              <span className="ico"><Icon name="clock" size={22} /></span>
            </a>
            <a className="stat mint" href="/app/preparation?stage=prepared">
              <div className="k">Prepared</div>
              <div className="v">{prep.prepared}</div>
              <div className="note">Ready for a cooking slot</div>
              <span className="ico"><Icon name="check" size={22} /></span>
            </a>
            {cooking !== null && (
              <a className="stat fire" href="/app/cooking">
                <div className="k">Cooking now</div>
                <div className="v">{cooking.cooking}</div>
                <div className="note">{cooking.free} slot{cooking.free === 1 ? '' : 's'} free{cooking.loading ? `, ${cooking.loading} loading` : ''}</div>
                <span className="ico"><Icon name="cooking" size={22} /></span>
              </a>
            )}
          </section>
        )}

        {pick && (
          <section className="stats three" aria-label="Pickup">
            <a className="stat mint" href="/app/pickup">
              <div className="k">Ready for pickup</div>
              <div className="v">{pick.ready}</div>
              <div className="note">{pick.ready === 1 ? 'Booking' : 'Bookings'} with animals to hand over</div>
              <span className="ico"><Icon name="pickup" size={22} /></span>
            </a>
            <a className={`stat ${pick.late ? 'fire' : 'stone'}`} href="/app/pickup">
              <div className="k">Late pickups</div>
              <div className="v">{pick.late}</div>
              <div className="note">Pickup time passed, not all collected</div>
              <span className="ico"><Icon name="clock" size={22} /></span>
            </a>
            <a className="stat stone" href="/app/pickup#done-h">
              <div className="k">Collected today</div>
              <div className="v">{pick.collected}</div>
              <div className="note">Animals handed over</div>
              <span className="ico"><Icon name="check" size={22} /></span>
            </a>
          </section>
        )}

        <div className={setupLeft ? 'split' : ''}>
          {seesBookings && (
            <section className="panel">
              <div className="row">
                <h2><Icon name="clock" />Upcoming pickups</h2>
                <Link className="more-link" href="/app/bookings">View all<Icon name="arrow" size={16} /></Link>
              </div>
              <div className="board">
                {next.map((b) => {
                  const isToday = manilaDay(new Date(b.pickupAt)) === today;
                  return (
                    <Link key={b.id} href={`/app/bookings/${b.id}`}>
                      <span>
                        <span className="who">{b.customerName}</span>
                        <span className="sub"><span className="kind">{b.number}</span>{b.what}</span>
                      </span>
                      <span className="when">
                        <b>{isToday ? formatTime(b.pickupAt) : `${shortDay(b.pickupAt)}, ${formatTime(b.pickupAt)}`}</b>
                        <PayBadge b={b} />
                      </span>
                    </Link>
                  );
                })}
                {!next.length && <p className="muted" style={{ paddingBottom: 8 }}>No pickups coming up. New bookings appear here.</p>}
              </div>
            </section>
          )}
          {setupLeft && (
            <section className="panel">
              <h2><Icon name="check" />Getting set up</h2>
              <div className="steps">
                {steps.map((step) => (
                  <Link key={step.href} href={step.href} className={step.done ? 'done' : ''}>
                    <span className="n" aria-hidden="true">{step.done && <Icon name="check" size={16} />}</span>
                    <span><span className="sr-only">{step.done ? 'Done: ' : 'To do: '}</span>{step.text}</span>
                  </Link>
                ))}
              </div>
              <p className="muted" style={{ fontSize: 14, marginBottom: 8 }}>When prices change, edit the package in Settings. Bookings keep the price they were made at.</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
