import Link from 'next/link';
import { sizeOf } from '@/lib/animals';
import { formatDay, formatTime, manilaDay } from '@/lib/manila';
import { inTimeRange, readTimeRange, timeRangeLabel } from '@/lib/timeRange';
import { getDb } from '@/server/db/client';
import { listProducts } from '@/server/services/catalog';
import { printGroups } from '@/server/services/print';
import { getSettings } from '@/server/services/settings';
import { cookingHistory, pickupBoard, slotBoard } from '@/server/services/cooking';
import { prepBoard } from '@/server/services/preparation';
import { requirePage } from '@/server/session';
import PrintButton from '../../PrintButton';
import PrintSheet from '../../PrintSheet';
import TimeRangeFields from '../../TimeRangeFields';
import PickupList from './PickupList';
import ReadyList from './ReadyList';
import RunList from './RunList';
import SlotCard from './SlotCard';

export const metadata = { title: 'Cooking' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });

export default async function Cooking({ searchParams }) {
  await requirePage('cooking.manage');
  const sp = await searchParams;
  const range = readTimeRange((k) => (typeof sp[k] === 'string' ? sp[k] : ''));
  const productId = Number(sp.product) || undefined;
  const timed = (r) => inTimeRange(r.pickupAt, range);
  const db = getDb();
  const today = manilaDay();
  const [slots, prepared, recent, allOut, products, settings] = await Promise.all([
    slotBoard(db), prepBoard(db, { stage: 'prepared', productId }), cookingHistory(db, { limit: 10 }), pickupBoard(db, { productId }), listProducts(db), getSettings(db),
  ]);
  const productName = products.find((p) => p.id === productId)?.name;
  // The product and pickup time window narrow the lists of animals; slots always show everything in them.
  const out = allOut.filter(timed);
  const packing = out.filter((r) => r.status === 'cooked');
  const ready = out.filter((r) => r.status === 'ready_for_pickup');
  const waitingRows = prepared.rows.filter(timed);
  const line = (r) => ({ bookingId: r.bookingId, number: r.number, customer: r.customerName, phone: r.customerPhone, pickupAt: r.pickupAt, kilos: r.kilos, service: r.service });
  const printed = await printGroups(db, [
    ...waitingRows.map((r) => ({ ...line(r), code: r.animal.code, tag: r.tag, product: r.productName, status: r.animal.status })),
    ...slots.flatMap((sl) => sl.items).filter(timed).map((i) => ({ ...line(i), code: i.code, tag: i.tag, product: i.productName, status: i.status })),
    ...out.map((r) => ({ ...line(r), code: r.code, product: r.productName, status: r.status })),
  ]);
  const when = (moment) => `${manilaDay(moment) === today ? 'Today' : shortDay(manilaDay(moment))}, ${formatTime(moment)}`;
  const cards = waitingRows.map((r) => ({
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

  return (
    <>
      <div className="head row">
        <div>
          <h1>Cooking</h1>
          <p>{formatDay(today)} · put prepared animals in a slot and cook; finished animals are ready for pickup</p>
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
        <section className="filterbar" aria-label="Filters">
          <form className="payfilter" action="/app/cooking">
            <label>Product
              <select name="product" defaultValue={productId ?? ''}>
                <option value="">All</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <TimeRangeFields after={range.after} before={range.before} idPrefix="ck" />
            <button className="btn">Show</button>
            <PrintButton label="Print list" className="btn ghost" />
          </form>
          {(productName || range.after || range.before) && (
            <p className="muted small fnote">{productName ? <><b className="ink">{productName}</b> only</> : 'Animals'}{range.after || range.before ? <> with pickup <b className="ink">{timeRangeLabel(range)}</b></> : null}; slots show everything in them · <Link className="more-link" href="/app/cooking">Clear</Link></p>
          )}
        </section>
        {!slots.length && <p className="say">No cooking slots yet. An admin can add them in <Link href="/app/settings#slots">Settings</Link>.</p>}

        <section className="panel" aria-labelledby="ready">
          <h2 id="ready">Ready to cook <span className="count">{cards.length}</span></h2>
          <ReadyList cards={cards} slots={choices} />
        </section>

        {slots.length > 0 && (
          <section aria-labelledby="slots-h">
            <h2 id="slots-h">Slots</h2>
            <div className="slotgrid">
              {slots.map((s) => <SlotCard key={s.id} slot={s} targets={targets} cards={cards} />)}
            </div>
          </section>
        )}

        {packing.length > 0 && (
          <section className="panel" aria-labelledby="packing">
            <h2 id="packing">Not ready yet <span className="count">{packing.length}</span></h2>
            <p className="muted small" style={{ marginTop: 0 }}>Cooked, but put back as not ready. Mark it ready, or cook it again if it needs more time.</p>
            <PickupList rows={packing} targets={targets} status="cooked" />
          </section>
        )}

        <section className="panel" aria-labelledby="readyup">
          <h2 id="readyup">Ready for pickup <span className="count">{ready.length}</span></h2>
          <PickupList rows={ready} targets={targets} status="ready_for_pickup" />
        </section>

        <section className="panel" aria-labelledby="recent">
          <h2 id="recent">Recently cooked</h2>
          <RunList runs={recent} />
        </section>
        <PrintSheet business={settings.businessName} title="Cooking" day={formatDay(today)} range={[productName, timeRangeLabel(range)].filter(Boolean).join(' · ')} groups={printed} />
      </div>
    </>
  );
}
