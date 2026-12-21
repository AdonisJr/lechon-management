import Link from 'next/link';
import { kindOf } from '@/lib/animals';
import { formatDuration, formatTime, manilaDay } from '@/lib/manila';

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

/** Finished cooking runs: when, how long, who, and each animal: done early, moved, or cooked with the slot. */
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
                <span key={i.item.id}>
                  {n > 0 && ', '}
                  <Link href={`/app/bookings/${i.bookingId}`}>{i.code}</Link> {i.productName}{i.size ? ` (${i.size})` : ''} {kindOf(i.service, i.kilos)} · {i.customerName}
                  {i.again && <span className="muted"> (cooked again)</span>}
                  {i.movedFrom && <span className="muted"> (from {i.movedFrom})</span>}
                  {i.state === 'moved' && <span className="muted"> · moved to {i.movedTo} at {formatTime(i.item.movedAt)}</span>}
                  {i.state === 'done' && (i.item.finishedAt.getTime() !== r.finishedAt.getTime() || i.item.startedAt.getTime() !== r.startedAt.getTime())
                    && <span className="muted"> · done {formatTime(i.item.finishedAt)} ({formatDuration(i.item.finishedAt - i.item.startedAt)})</span>}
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
