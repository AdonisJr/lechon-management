import Link from 'next/link';
import { kindOf } from '@/lib/animals';
import { formatTime, manilaDay } from '@/lib/manila';
import CookSteps from '../../CookSteps';

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

/**
 * Finished cooking runs: when, how long, who, and each animal with its whole cooking: every slot it was in, when it
 * started and finished, a move to another slot, and an earlier round when it was cooked again.
 */
export default function RunList({ runs, showSlot = true }) {
  if (!runs.length) return <p className="muted">Nothing cooked yet.</p>;
  const today = manilaDay();
  const when = (at) => `${manilaDay(at) === today ? '' : `${shortDay(manilaDay(at))}, `}${formatTime(at)}`;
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
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              Started by {r.startedByName ?? 'someone'} · finished by {r.finishedByName ?? 'someone'}{r.notes ? ` · ${r.notes}` : ''}
            </p>
            {r.items.length ? (
              <ul className="runanimals">
                {r.items.map((i) => (
                  <li key={i.item.id}>
                    <div>
                      <Link className="tag" href={`/app/bookings/${i.bookingId}`}>{i.code}</Link>{' '}
                      <b>{i.productName}</b>{i.size ? ` (${i.size})` : ''} · {kindOf(i.service, i.kilos)} · <Link href={`/app/bookings/${i.bookingId}`}>{i.customerName}</Link>
                      {i.again && <span className="pill y">Cooked again</span>}
                      {i.state === 'moved' && <span className="pill">Moved out</span>}
                    </div>
                    <CookSteps steps={i.steps} when={when} />
                  </li>
                ))}
              </ul>
            ) : <p className="muted small">Animals were taken out (booking cancelled)</p>}
          </li>
        );
      })}
    </ol>
  );
}
