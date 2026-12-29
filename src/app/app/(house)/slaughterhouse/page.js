import Link from 'next/link';
import { responsibility, stages, statusLabels } from '@/lib/animals';
import { formatDay, formatTime, manilaDay } from '@/lib/manila';
import { inTimeRange, readTimeRange, timeRangeLabel } from '@/lib/timeRange';
import { getDb } from '@/server/db/client';
import { listProducts } from '@/server/services/catalog';
import { printGroups } from '@/server/services/print';
import { getSettings } from '@/server/services/settings';
import { board, listSlaughterhouses, pickupWindows, slaughterCounts } from '@/server/services/slaughterhouse';
import { requirePage } from '@/server/session';
import BoardFilters from '../../BoardFilters';
import Icon from '../../Icon';
import PrintSheet from '../../PrintSheet';
import Board from './Board';

export const metadata = { title: 'Slaughterhouse' };

const shortDay = (day) => new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' });
const serviceOptions = [['ORDER', 'ORDER only'], ['LABOR', 'LABOR only']];
const stampOf = { delivered: 'deliveredAt', received: 'receivedAt', slaughtered: 'slaughteredAt', ready_for_retrieval: 'readyAt', retrieved: 'retrievedAt' };

export default async function Slaughterhouse({ searchParams }) {
  await requirePage('slaughterhouse.manage');
  const sp = await searchParams;
  const pick = (k) => (typeof sp[k] === 'string' ? sp[k] : '');
  const values = { house: pick('house'), product: pick('product'), status: pick('status'), service: pick('service'), when: pick('when'), q: pick('q'), ...readTimeRange(pick) };
  const db = getDb();
  const [{ tab, today, rows: all }, counts, houses, products, settings] = await Promise.all([
    board(db, { stage: pick('stage'), slaughterhouseId: Number(values.house) || undefined, productId: Number(values.product) || undefined, status: values.status, service: values.service, when: values.when, q: values.q }),
    slaughterCounts(db),
    listSlaughterhouses(db),
    listProducts(db),
    getSettings(db),
  ]);
  const rows = all.filter((r) => inTimeRange(r.pickupAt, values));
  const printed = await printGroups(db, rows.map((r) => ({
    bookingId: r.bookingId, number: r.number, customer: r.customerName, phone: r.customerPhone, pickupAt: r.pickupAt,
    code: r.animal.code, tag: r.record?.tagNumber, product: r.productName, kilos: r.kilos, service: r.service, status: r.animal.status,
  })));
  const statusOptions = {
    deliver: [['slaughter', 'To the slaughterhouse'], ['dropoff', 'Customer drop-offs (freezer)']],
    at: [['delivered', 'No tag yet'], ['received', 'Tagged']],
  }[tab] ?? [];
  const whenOptions = Object.entries(pickupWindows).filter(([k]) => k !== 'late' || tab === 'deliver');
  // Tabs keep the filters that apply to every tab; status is per tab.
  const keep = new URLSearchParams(Object.entries({ house: values.house, product: values.product, service: values.service, when: values.when === 'late' ? '' : values.when, q: values.q, after: values.after, before: values.before }).filter(([, v]) => v)).toString();
  const tabCounts = { deliver: counts.deliver, at: counts.at, retrieved: counts.retrieved };
  const open = houses.filter((h) => h.active).map(({ id, name }) => ({ id, name }));

  const cards = rows.map((r) => {
    const stamp = r.record && stampOf[r.animal.status] ? r.record[stampOf[r.animal.status]] : null;
    const stampDay = stamp ? manilaDay(new Date(stamp)) : null;
    return {
      id: r.animal.id,
      code: r.animal.code,
      what: `${r.productName}${r.quantity > 1 ? `, ${r.animal.unitNumber} of ${r.quantity}` : ''}${r.kilos ? ` · ${Number(r.kilos)} kg` : ''}`,
      service: r.service,
      customer: r.customerName,
      phone: r.customerPhone,
      number: r.number,
      bookingId: r.bookingId,
      pickup: `${r.pickupDay === today ? 'Today' : shortDay(r.pickupDay)}, ${formatTime(r.pickupAt)}`,
      deliverBy: r.deliverBy ? (r.deliverBy === today ? 'today' : shortDay(r.deliverBy)) : null,
      late: r.late,
      dueToday: r.dueToday,
      urgent: r.urgent,
      status: statusLabels[r.animal.status],
      since: stamp ? `${stampDay === today ? '' : `${shortDay(stampDay)}, `}${formatTime(stamp)}` : null,
      who: r.animal.route === 'storage' ? 'Customer drops it off at our freezer' : responsibility(r.animal.route, r.service),
      house: r.slaughterhouseName,
      tag: r.record?.tagNumber ?? null,
      deliveredBy: r.record?.deliveredByName ?? null,
      next: r.next ? { to: r.next.to, action: r.next.action } : null,
      canUndo: r.animal.status !== 'awaiting_delivery',
    };
  });

  return (
    <>
      <div className="head row">
        <div>
          <h1>Slaughterhouse</h1>
          <p>{formatDay(today)} · delivery, tags and retrieval for every animal</p>
        </div>
        {counts.due > 0 && <span className="pill hot"><Icon name="clock" size={14} />{counts.due} to deliver by today</span>}
      </div>
      <div className="body">
        <nav className="tabs" aria-label="Stages">
          {Object.entries(stages).map(([key, s]) => (
            <Link key={key} href={`/app/slaughterhouse?stage=${key}${keep ? `&${keep}` : ''}`} aria-current={tab === key ? 'page' : undefined}>
              {s.label}<span className="count">{tabCounts[key]}</span>
            </Link>
          ))}
        </nav>
        {!open.length && (
          <p className="say">No slaughterhouse is set up yet. An admin can add one in <Link href="/app/settings#slaughterhouses">Settings</Link>.</p>
        )}
        <BoardFilters path="/app/slaughterhouse" tab={tab} values={values} shown={cards.length} total={tabCounts[tab]}
          chips={houses.length > 1 && tab !== 'deliver'
            ? { key: 'house', label: 'Slaughterhouse', options: houses.map((h) => [String(h.id), `${h.name}${h.active ? '' : ' (inactive)'}`]) }
            : null}
          selects={[
            ...(statusOptions.length ? [{ key: 'status', label: 'Status', all: 'Status: all', options: statusOptions }] : []),
            { key: 'product', label: 'Product', all: 'Product: all', options: products.map((p) => [String(p.id), p.name]) },
            { key: 'service', label: 'Service', all: 'Type: all', options: serviceOptions },
            { key: 'when', label: 'Pickup date', all: 'Pickup: any day', options: whenOptions },
          ]}
          placeholder="Search code, customer, phone, tag, booking…" />
        <Board key={JSON.stringify([tab, values])} tab={tab} cards={cards} houses={open} filtered={Object.values(values).some(Boolean)} />
        <PrintSheet business={settings.businessName} title={`Slaughterhouse · ${stages[tab].label}`} day={formatDay(today)}
          range={[whenOptions.find(([k]) => k === values.when)?.[1], timeRangeLabel(values)].filter(Boolean).join(' · ')} groups={printed} />
      </div>
    </>
  );
}
