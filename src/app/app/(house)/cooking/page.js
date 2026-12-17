import Link from 'next/link';
import { sizeOf } from '@/lib/animals';
import { formatDay, formatTime, manilaDay } from '@/lib/manila';
import { getDb } from '@/server/db/client';
import { cookingHistory, pickupBoard, slotBoard } from '@/server/services/cooking';
import { prepBoard } from '@/server/services/preparation';
import { requirePage } from '@/server/session';
import PickupList from './PickupList';
import ReadyList from './ReadyList';
import RunList from './RunList';
import SlotCard from './SlotCard';

export const metadata = { title: 'Cooking' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });
const order = { cooking: 0, loading: 1, free: 2 };

export default async function Cooking() {
  await requirePage('cooking.manage');
  const db = getDb();
  const today = manilaDay();
  const [slots, prepared, recent, out] = await Promise.all([slotBoard(db), prepBoard(db, { stage: 'prepared' }), cookingHistory(db, { limit: 10 }), pickupBoard(db)]);
  const packing = out.filter((r) => r.status === 'cooked');
  const ready = out.filter((r) => r.status === 'ready_for_pickup');
  const when = (moment) => `${manilaDay(moment) === today ? 'Today' : shortDay(manilaDay(moment))}, ${formatTime(moment)}`;
  const cards = prepared.rows.map((r) => ({
    id: r.animal.id,
    code: r.animal.code,
    what: [`${r.productName}${r.quantity > 1 ? `, ${r.animal.unitNumber} of ${r.quantity}` : ''}`, sizeOf(r.animal.route, r.kilos), r.kilos ? `${r.kilos} kg` : null].filter(Boolean).join(' · '),
    customer: r.customerName,
    number: r.number,
    bookingId: r.bookingId,
    service: r.service,
    pickup: when(r.pickupAt),
    cookBy: when(r.cookBy),
    late: r.late || r.cookBy.getTime() < Date.now(),
    tag: r.tag,
  }));
  const choices = slots.filter((s) => s.active && s.state !== 'cooking')
    .map((s) => ({ id: s.id, name: s.name, state: s.state, capacity: s.capacity, used: s.items.length, room: s.capacity - s.items.length }));
  const targets = slots.filter((s) => s.active)
    .map((s) => ({ id: s.id, name: s.name, state: s.state, room: s.capacity - s.items.length }));
  const count = (state) => slots.filter((s) => s.state === state).length;
  const sorted = [...slots].sort((a, b) => order[a.state] - order[b.state]);

  return (
    <>
      <div className="head row">
        <div>
          <h1>Cooking</h1>
          <p>{formatDay(today)} · put prepared animals in a slot, cook, check, and make them ready for pickup</p>
        </div>
        {slots.length > 0 && (
          <p className="cookstats">
            <span className="pill hot">{count('cooking')} cooking</span>
            <span className="pill y">{count('loading')} loading</span>
            <span className="pill ok">{count('free')} free</span>
          </p>
        )}
      </div>
      <div className="body">
        {!slots.length && <p className="say">No cooking slots yet. An admin can add them in <Link href="/app/settings#slots">Settings</Link>.</p>}

        <section className="panel" aria-labelledby="ready">
          <h2 id="ready">Ready to cook <span className="count">{cards.length}</span></h2>
          <ReadyList cards={cards} slots={choices} />
        </section>

        {slots.length > 0 && (
          <section aria-labelledby="slots-h">
            <h2 id="slots-h">Slots</h2>
            <div className="slotgrid">
              {sorted.map((s) => <SlotCard key={s.id} slot={s} targets={targets} />)}
            </div>
          </section>
        )}

        <section className="panel" aria-labelledby="packing">
          <h2 id="packing">Preparing for pickup <span className="count">{packing.length}</span></h2>
          <p className="muted small" style={{ marginTop: 0 }}>Cooked and out of the slot. Check it: mark it ready, or cook it again if it needs more time.</p>
          <PickupList rows={packing} targets={targets} status="cooked" />
        </section>

        <section className="panel" aria-labelledby="readyup">
          <h2 id="readyup">Ready for pickup <span className="count">{ready.length}</span></h2>
          <PickupList rows={ready} targets={targets} status="ready_for_pickup" />
        </section>

        <section className="panel" aria-labelledby="recent">
          <h2 id="recent">Recently cooked</h2>
          <RunList runs={recent} />
        </section>
      </div>
    </>
  );
}
