import Link from 'next/link';
import { sizeOf, statusLabels } from '@/lib/animals';
import { addDays, formatDay, formatTime, isDay, manilaDay, manilaMoment, manilaTime } from '@/lib/manila';
import { getDb } from '@/server/db/client';
import { prepBoard } from '@/server/services/preparation';
import { daySchedule } from '@/server/services/schedule';
import { requirePage } from '@/server/session';
import { unscheduleAction } from '../../actions';
import Form from '../../Form';
import Icon from '../../Icon';
import ScheduleForm from './ScheduleForm';
import TimelineScroll from './TimelineScroll';

export const metadata = { title: 'Cooking schedule' };

const HOUR_PX = 64;
const DAY_MS = 86_400_000;
const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const tone = { scheduled: 'sched', cooking: 'fire', cooked: 'done', ready_for_pickup: 'done', collected: 'done' };

/** Put overlapping work in a slot on separate lines so every block can be read. */
function lanes(entries) {
  const ends = [];
  return entries.map((e) => {
    let lane = ends.findIndex((end) => end <= e.schedule.startAt.getTime());
    if (lane === -1) lane = ends.length;
    ends[lane] = e.schedule.endAt.getTime();
    return { ...e, lane };
  });
}

/** The next quarter hour from now, for animals whose cook-by time has passed. */
function nextQuarter() {
  const t = new Date(Math.ceil(Date.now() / 900_000) * 900_000);
  return { day: manilaDay(t), time: manilaTime(t) };
}

/** Times and the pop-up with details for one scheduled animal. */
function entryInfo(e, day) {
  const id = `e${e.schedule.id}`;
  const crosses = manilaDay(e.schedule.startAt) !== day || manilaDay(new Date(e.schedule.endAt.getTime() - 1)) !== day;
  const times = `${crosses && manilaDay(e.schedule.startAt) !== day ? `${shortDay(manilaDay(e.schedule.startAt))} ` : ''}${formatTime(e.schedule.startAt)} to ${formatTime(e.schedule.endAt)}`;
  return {
    id,
    times,
    pop: (
      <div id={id} popover="auto" className="tl-pop">
        <p style={{ margin: 0 }}><span className="tag">{e.code}</span> <b>{e.what}</b></p>
        <p className="muted small">{times} · {statusLabels[e.status]}</p>
        <p className="small"><Link href={`/app/bookings/${e.bookingId}`}>{e.customerName}</Link> · {e.number}<br />Pickup {formatTime(e.pickupAt)}{manilaDay(e.pickupAt) !== day ? `, ${shortDay(manilaDay(e.pickupAt))}` : ''}{e.tag ? ` · Tag ${e.tag}` : ''}</p>
        {e.status === 'scheduled' && (
          <Form action={unscheduleAction} confirm={`Take ${e.code} off the schedule? It goes back to prepared.`}>
            <input type="hidden" name="id" value={e.schedule.animalId} />
            <button className="btn ghost">Take off schedule</button>
          </Form>
        )}
      </div>
    ),
  };
}

export default async function Schedule({ searchParams }) {
  await requirePage('schedule.manage');
  const sp = await searchParams;
  const today = manilaDay();
  const day = typeof sp.day === 'string' && isDay(sp.day) ? sp.day : today;
  const db = getDb();
  const [{ slots, from }, prepared] = await Promise.all([daySchedule(db, day), prepBoard(db, { stage: 'prepared' })]);

  const what = (e) => [`${e.productName}${e.quantity > 1 ? `, ${e.unitNumber} of ${e.quantity}` : ''}`, e.size].filter(Boolean).join(' · ');
  const rows = slots.map((s) => ({ ...s, entries: lanes(s.entries.map((e) => ({ ...e, what: what(e) }))) }));
  const all = rows.flatMap((s) => s.entries);
  const first = all.length ? Math.min(...all.map((e) => Math.max(e.schedule.startAt.getTime(), from.getTime()))) : manilaMoment(day, '06:00').getTime();
  const scrollTo = Math.max(0, ((first - from.getTime()) / 3_600_000 - 1) * HOUR_PX);
  const nowLine = day === today ? ((Date.now() - from.getTime()) / DAY_MS) * 100 : null;

  const soon = nextQuarter();
  const checked = Date.now(); // changes on every refresh, so open forms check the slots again
  const cards = prepared.rows.map((r) => {
    const late = r.cookBy.getTime() < Date.now();
    return {
      id: r.animal.id,
      code: r.animal.code,
      what: [`${r.productName}${r.quantity > 1 ? `, ${r.animal.unitNumber} of ${r.quantity}` : ''}`, sizeOf(r.animal.route, r.kilos), r.kilos ? `${r.kilos} kg` : null].filter(Boolean).join(' · '),
      customer: r.customerName,
      number: r.number,
      bookingId: r.bookingId,
      service: r.service,
      pickup: `${manilaDay(r.pickupAt) === today ? 'Today' : shortDay(manilaDay(r.pickupAt))}, ${formatTime(r.pickupAt)}`,
      cookBy: `${manilaDay(r.cookBy) === today ? 'today' : shortDay(manilaDay(r.cookBy))}, ${formatTime(r.cookBy)}`,
      late,
      tag: r.tag,
      day: late ? soon.day : manilaDay(r.cookBy),
      time: late ? soon.time : manilaTime(r.cookBy),
      minutes: r.cookingMinutes,
    };
  });

  return (
    <>
      <div className="head row">
        <div>
          <h1>Cooking schedule</h1>
          <p>{formatDay(day)}{day === today ? ' · today' : ''}</p>
        </div>
        <nav className="daynav" aria-label="Day">
          <Link className="btn ghost" href={`/app/schedule?day=${addDays(day, -1)}`} aria-label="Previous day">‹</Link>
          {day !== today && <Link className="btn ghost" href="/app/schedule">Today</Link>}
          <form action="/app/schedule" className="daypick">
            <label className="sr-only" htmlFor="day">Day</label>
            <input id="day" name="day" type="date" defaultValue={day} />
            <button className="btn ghost">Go</button>
          </form>
          <Link className="btn ghost" href={`/app/schedule?day=${addDays(day, 1)}`} aria-label="Next day">›</Link>
        </nav>
      </div>
      <div className="body">
        {!rows.length && (
          <p className="say">No cooking slots yet. An admin can add them in <Link href="/app/settings#slots">Settings</Link>.</p>
        )}

        <section className="panel" aria-labelledby="to-schedule">
          <h2 id="to-schedule">To schedule <span className="count">{cards.length}</span></h2>
          {!cards.length && <p className="muted">Nothing prepared and waiting. Animals show up here once they are marked prepared.</p>}
          <div className="shboard">
            {cards.map((c) => (
              <article key={c.id} className={`animal sh${c.late ? ' late' : ''}`}>
                <div className="top">
                  <span className="tag">{c.code}</span>
                  <span className="what">
                    <b>{c.what}</b> <span className={`kind ${c.service === 'ORDER' ? 'order' : ''}`}>{c.service}</span><br />
                    <Link href={`/app/bookings/${c.bookingId}`}>{c.customer}</Link> <span className="muted">· {c.number}</span>
                  </span>
                </div>
                <div className="facts">
                  <span>Pickup <b>{c.pickup}</b></span>
                  {c.late ? <span className="pill hot">Late: cook by {c.cookBy}</span> : <span className="muted">Cook by {c.cookBy}</span>}
                </div>
                {c.tag && <p className="muted small">Tag <b className="ink">{c.tag}</b></p>}
                <ScheduleForm card={{ id: c.id, day: c.day, time: c.time, minutes: c.minutes }} checked={checked} />
              </article>
            ))}
          </div>
        </section>

        {rows.length > 0 && (
          <section className="panel" aria-label="Slots">
            <h2>{day === today ? 'Today' : shortDay(day)} by slot <span className="count">{all.length}</span></h2>

            <div className="timeline">
              <TimelineScroll to={scrollTo}>
                <div className="tl-grid" style={{ '--hour': `${HOUR_PX}px` }}>
                  <div className="tl-corner" />
                  <div className="tl-hours">
                    {Array.from({ length: 24 }, (_, h) => <span key={h}>{hourLabel(h)}</span>)}
                  </div>
                  {rows.map((s) => {
                    const height = Math.max(1, ...s.entries.map((e) => e.lane + 1));
                    return [
                      <div key={`n${s.id}`} className="tl-name">
                        <b>{s.name}</b>
                        <span className="muted small">{s.size === 'small' ? 'Small' : 'Large'} · {s.capacity} at once{s.active ? '' : ' · inactive'}</span>
                      </div>,
                      <div key={`r${s.id}`} className="tl-row" style={{ '--lanes': height }}>
                        {nowLine !== null && <span className="tl-now" style={{ left: `${nowLine}%` }} />}
                        {s.entries.map((e) => {
                          const { id, times, pop } = entryInfo(e, day);
                          const start = Math.max(e.schedule.startAt.getTime(), from.getTime());
                          const end = Math.min(e.schedule.endAt.getTime(), from.getTime() + DAY_MS);
                          return [
                            <button key={id} type="button" popoverTarget={id} className={`tl-block ${tone[e.status] ?? 'sched'}`}
                              title={`${e.code} · ${e.customerName} · ${times}`}
                              style={{ left: `${((start - from.getTime()) / DAY_MS) * 100}%`, width: `${((end - start) / DAY_MS) * 100}%`, '--lane': e.lane }}>
                              <b>{e.code}</b> <span>{e.customerName}</span>{e.size && <em>{e.size}</em>}
                            </button>,
                            <div key={`p${id}`}>{pop}</div>,
                          ];
                        })}
                      </div>,
                    ];
                  })}
                </div>
              </TimelineScroll>
            </div>

            <div className="tl-list">
              {rows.map((s) => (
                <div key={s.id} className="tl-slot">
                  <p className="tl-slothead"><b>{s.name}</b> <span className="muted small">{s.size === 'small' ? 'Small' : 'Large'} · {s.capacity} at once{s.active ? '' : ' · inactive'}</span></p>
                  {!s.entries.length && <p className="muted small">Free all day</p>}
                  {s.entries.map((e) => {
                    const { times } = entryInfo(e, day);
                    return (
                      <div key={e.schedule.id} className={`tl-item ${tone[e.status] ?? 'sched'}`}>
                        <span className="tl-time">{times}</span>
                        <span><span className="tag">{e.code}</span> {e.what}<br /><Link href={`/app/bookings/${e.bookingId}`}>{e.customerName}</Link> <span className="muted small">· {statusLabels[e.status]}</span></span>
                        {e.status === 'scheduled' && (
                          <Form action={unscheduleAction} confirm={`Take ${e.code} off the schedule? It goes back to prepared.`}>
                            <input type="hidden" name="id" value={e.schedule.animalId} />
                            <button className="btn ghost">Remove</button>
                          </Form>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="muted small tl-tip"><Icon name="clock" size={13} /> Tap a block to see who it belongs to or take it off the schedule.</p>
          </section>
        )}
      </div>
    </>
  );
}

