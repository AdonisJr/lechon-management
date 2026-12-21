import Link from 'next/link';
import { kindOf, statusLabels } from '@/lib/animals';
import { formatDay, formatTime, manilaDay } from '@/lib/manila';
import { formatPesos, pesosInput } from '@/lib/money';
import { can } from '@/lib/permissions';
import { getDb } from '@/server/db/client';
import { pickupQueue } from '@/server/services/pickup';
import { listPaymentMethods } from '@/server/services/settings';
import { requirePage } from '@/server/session';
import { addPhotoAction, undoReleaseAction } from '../../actions';
import Form from '../../Form';
import PhotoField from '../../PhotoField';
import ReleaseCard from './ReleaseCard';

export const metadata = { title: 'Pickup' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

export default async function Pickup() {
  const user = await requirePage('pickup.manage');
  const db = getDb();
  const [{ today, ready, waiting, collected }, allMethods] = await Promise.all([pickupQueue(db), listPaymentMethods(db)]);
  const canPay = can(user, 'payments.record');
  const methods = allMethods.filter((m) => m.active).map((m) => ({ id: m.id, name: m.name }));
  const when = (moment) => `${manilaDay(moment) === today ? '' : `${shortDay(manilaDay(moment))}, `}${formatTime(moment)}`;
  // Plain values for the client cards.
  const card = (b) => ({
    id: b.id, number: b.number, customerName: b.customerName, customerPhone: b.customerPhone,
    pickup: when(b.pickupAt), late: b.late, dueToday: b.dueToday,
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
          <p>{formatDay(today)} · hand cooked animals to customers, one by one</p>
        </div>
        <p className="cookstats">
          <span className="pill ok">{ready.length} ready</span>
          <span className="pill y">{waiting.length} not ready</span>
          <span className="pill off">{collected.length} collected today</span>
        </p>
      </div>
      <div className="body">
        <section aria-labelledby="ready-h">
          <h2 id="ready-h">Ready to release <span className="count">{ready.length}</span></h2>
          {owed > 0 && <p className="muted small">{owed === 1 ? 'One booking still owes' : `${owed} bookings still owe`} money. Take the payment on the card, or release anyway; you will be asked to confirm.</p>}
          {ready.length ? <div className="pickgrid">{ready.map((b) => <ReleaseCard key={b.id} book={card(b)} methods={methods} canPay={canPay} />)}</div>
            : <p className="say">Nothing is ready for pickup. Animals show up here once they are marked ready on the <Link href="/app/cooking">Cooking</Link> page.</p>}
        </section>

        <section aria-labelledby="waiting-h">
          <h2 id="waiting-h">Due today or late, not ready yet <span className="count">{waiting.length}</span></h2>
          {waiting.length ? <div className="pickgrid">{waiting.map((b) => <ReleaseCard key={b.id} book={card(b)} methods={methods} canPay={canPay} />)}</div>
            : <p className="muted">No other pickups due today.</p>}
        </section>

        <section className="panel" aria-labelledby="done-h">
          <h2 id="done-h">Collected today <span className="count">{collected.length}</span></h2>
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
          ) : <p className="muted">Nothing collected yet today.</p>}
        </section>
      </div>
    </>
  );
}
