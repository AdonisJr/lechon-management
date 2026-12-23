import { statusLabels } from '@/lib/animals';
import { formatDateTime, formatTime, manilaDay } from '@/lib/manila';
import { formatPesos } from '@/lib/money';

const shortDay = (at) => new Date(at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });

/**
 * The list as it prints: hidden on screen, the only thing on paper. Narrow and plain black so it fits a 58 mm or
 * 80 mm Bluetooth receipt printer as well as A4. One block per booking (from byBooking): customer, booking number,
 * pickup time, balance, then each animal with its code, tag, kilos and status.
 */
export default function PrintSheet({ business, title, day, range, groups, note }) {
  const today = manilaDay();
  const animals = groups.reduce((n, g) => n + g.animals.length, 0);
  return (
    <section className="printsheet" aria-hidden="true">
      <header>
        <b className="biz">{business}</b>
        <b>{title}</b>
        <span>{day}{range ? ` · ${range}` : ''}</span>
        <small>{groups.length} booking{groups.length === 1 ? '' : 's'}, {animals} animal{animals === 1 ? '' : 's'} · printed {formatDateTime(new Date())}</small>
      </header>
      {groups.map((g) => (
        <article key={g.bookingId}>
          <div className="pl"><b>{g.customer}</b><b>{manilaDay(g.pickupAt) === today ? '' : `${shortDay(g.pickupAt)}, `}{formatTime(g.pickupAt)}</b></div>
          <div className="pl"><span>{g.number}</span><span>{g.phone ?? ''}</span></div>
          {g.balance != null && (
            <div className="pl"><span>Balance</span><b>{g.balance > 0 ? formatPesos(g.balance) : g.balance < 0 ? `Refund ${formatPesos(-g.balance)}` : 'Paid'}</b></div>
          )}
          {g.extras && <div>{g.extras}</div>}
          <ul>
            {g.animals.map((a) => (
              <li key={a.code}>
                <div className="pl"><b>{a.code}{a.tag ? ` · Tag ${a.tag}` : ''}</b><span>{a.kilos ? `${Number(a.kilos)} kg` : ''}</span></div>
                <div>{a.product} {a.service} · {statusLabels[a.status] ?? a.status}</div>
              </li>
            ))}
          </ul>
        </article>
      ))}
      {!groups.length && <p>Nothing to print.</p>}
      {note && <p className="note">{note}</p>}
    </section>
  );
}
