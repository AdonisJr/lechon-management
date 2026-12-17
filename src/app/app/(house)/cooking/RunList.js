import Link from 'next/link';
import { formatTime, manilaDay } from '@/lib/manila';

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

/** Finished cooking runs: when, how long, who, and which animals. */
export default function RunList({ runs, showSlot = true }) {
  if (!runs.length) return <p className="muted">Nothing cooked yet.</p>;
  const today = manilaDay();
  return (
    <ol className="runs">
      {runs.map((r) => {
        const day = manilaDay(r.startedAt);
        return (
          <li key={r.id}>
            <div className="runhead">
              {showSlot && <Link href={`/app/cooking/${r.slotId}`}><b>{r.slotName}</b></Link>}
              <span>{day === today ? 'Today' : shortDay(day)}, {formatTime(r.startedAt)} to {formatTime(r.finishedAt)}</span>
              <span className="pill ok">{r.took}</span>
            </div>
            <p className="small" style={{ margin: '6px 0 0' }}>
              {r.items.map((i, n) => (
                <span key={i.animalId}>
                  {n > 0 && ', '}
                  <Link href={`/app/bookings/${i.bookingId}`}>{i.code}</Link> {i.productName}{i.size ? ` (${i.size})` : ''} · {i.customerName}
                </span>
              ))}
              {!r.items.length && <span className="muted">Animals were taken out (booking cancelled)</span>}
            </p>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              Started by {r.startedByName ?? 'someone'} · finished by {r.finishedByName ?? 'someone'}{r.notes ? ` · ${r.notes}` : ''}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
