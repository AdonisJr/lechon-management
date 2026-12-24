import Link from 'next/link';
import { prepStages, statusLabels } from '@/lib/animals';
import { formatDay, formatTime, manilaDay } from '@/lib/manila';
import { inTimeRange, readTimeRange, timeRangeLabel } from '@/lib/timeRange';
import { getDb } from '@/server/db/client';
import { printGroups } from '@/server/services/print';
import { getSettings } from '@/server/services/settings';
import { listProducts } from '@/server/services/catalog';
import { prepBoard, prepCounts, prepStaff, prepWindows } from '@/server/services/preparation';
import { requirePage } from '@/server/session';
import BoardFilters from '../../BoardFilters';
import Icon from '../../Icon';
import PrintSheet from '../../PrintSheet';
import Board from './Board';

export const metadata = { title: 'Preparation' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });
const serviceOptions = [['ORDER', 'ORDER only'], ['LABOR', 'LABOR only']];

export default async function Preparation({ searchParams }) {
  const user = await requirePage('preparation.manage');
  const sp = await searchParams;
  const pick = (k) => (typeof sp[k] === 'string' ? sp[k] : '');
  const values = { product: pick('product'), service: pick('service'), when: pick('when'), q: pick('q'), ...readTimeRange(pick) };
  const db = getDb();
  const [{ tab, today, rows: all }, counts, staff, products, settings] = await Promise.all([
    prepBoard(db, { stage: pick('stage'), productId: Number(values.product) || undefined, service: values.service, when: values.when, q: values.q }),
    prepCounts(db),
    prepStaff(db),
    listProducts(db),
    getSettings(db),
  ]);
  const rows = all.filter((r) => inTimeRange(r.pickupAt, values));
  const printed = await printGroups(db, rows.map((r) => ({
    bookingId: r.bookingId, number: r.number, customer: r.customerName, phone: r.customerPhone, pickupAt: r.pickupAt,
    code: r.animal.code, tag: r.tag, product: r.productName, kilos: r.kilos, service: r.service, status: r.animal.status,
  })));
  const at = (moment) => {
    const day = manilaDay(new Date(moment));
    return `${day === today ? 'Today' : shortDay(day)}, ${formatTime(moment)}`;
  };
  const whenOptions = Object.entries(prepWindows).filter(([k]) => k !== 'late' || tab !== 'prepared');
  // Tabs keep the filters that apply to every tab.
  const keep = new URLSearchParams(Object.entries({ ...values, when: values.when === 'late' ? '' : values.when }).filter(([, v]) => v)).toString();

  const cards = rows.map((r) => {
    const since = r.animal.status === 'prepared' ? r.record?.finishedAt : r.animal.status === 'preparing' ? r.record?.startedAt : r.retrievedAt;
    return {
      id: r.animal.id,
      code: r.animal.code,
      stage: tab,
      what: [`${r.productName}${r.quantity > 1 ? `, ${r.animal.unitNumber} of ${r.quantity}` : ''}`, r.kilos ? `${r.kilos} kg` : null].filter(Boolean).join(' · '),
      service: r.service,
      customer: r.customerName,
      number: r.number,
      bookingId: r.bookingId,
      pickup: at(r.pickupAt),
      cookBy: at(r.cookBy),
      late: r.late,
      dueToday: r.dueToday,
      source: r.animal.route === 'slaughterhouse'
        ? `From ${r.slaughterhouseName ?? 'the slaughterhouse'}`
        : r.service === 'ORDER' ? 'From our freezer' : 'Dropped off by the customer',
      tag: r.tag,
      status: r.animal.status === 'retrieved' ? 'Awaiting preparation' : statusLabels[r.animal.status],
      since: since ? at(since) : null,
      staffName: r.staffName,
      notes: r.record?.notes ?? null,
      canUndo: r.animal.status === 'prepared' || r.animal.status === 'preparing',
    };
  });

  return (
    <>
      <div className="head row">
        <div>
          <h1>Preparation</h1>
          <p>{formatDay(today)} · get each animal ready before it goes into a cooking slot</p>
        </div>
        {counts.late > 0 && (
          <Link className="pill hot" href="/app/preparation?stage=waiting&when=late"><Icon name="clock" size={14} />{counts.late} late to cook</Link>
        )}
      </div>
      <div className="body">
        <nav className="tabs" aria-label="Stages">
          {Object.entries(prepStages).map(([key, s]) => (
            <Link key={key} href={`/app/preparation?stage=${key}${keep ? `&${keep}` : ''}`} aria-current={tab === key ? 'page' : undefined}>
              {s.label}<span className="count">{counts[key]}</span>
            </Link>
          ))}
        </nav>
        <BoardFilters path="/app/preparation" tab={tab} values={values} shown={cards.length} total={counts[tab]}
          selects={[
            { key: 'product', label: 'Product', all: 'Product: all', options: products.map((p) => [String(p.id), p.name]) },
            { key: 'service', label: 'Service', all: 'Type: all', options: serviceOptions },
            { key: 'when', label: 'Pickup date', all: 'Pickup: any day', options: whenOptions },
          ]}
          placeholder="Search code, customer, phone, tag, booking…" />
        <Board key={JSON.stringify([tab, values])} tab={tab} cards={cards} staff={staff} me={user.id}
          filtered={Object.values(values).some(Boolean)} />
        <PrintSheet business={settings.businessName} title={`Preparation · ${prepStages[tab].label}`} day={formatDay(today)}
          range={[whenOptions.find(([k]) => k === values.when)?.[1], timeRangeLabel(values)].filter(Boolean).join(' · ')} groups={printed} />
      </div>
    </>
  );
}
