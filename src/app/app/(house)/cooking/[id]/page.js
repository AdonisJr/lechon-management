import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDb } from '@/server/db/client';
import { cookingHistory, slotBoard } from '@/server/services/cooking';
import { requirePage } from '@/server/session';
import RunList from '../RunList';
import SlotCard from '../SlotCard';

export const metadata = { title: 'Slot history' };

export default async function SlotHistory({ params }) {
  await requirePage('cooking.manage');
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) notFound();
  const db = getDb();
  const [slots, runs] = await Promise.all([slotBoard(db), cookingHistory(db, { slotId: id, limit: 100 })]);
  const slot = slots.find((s) => s.id === id);
  if (!slot && !runs.length) notFound();
  const name = slot?.name ?? runs[0].slotName;
  return (
    <>
      <div className="head">
        <p className="muted small" style={{ margin: 0 }}><Link href="/app/cooking">Cooking</Link> ›</p>
        <h1>{name}</h1>
        <p>Everything cooked in this slot, newest first{runs.length === 100 ? ' (last 100)' : ''}</p>
      </div>
      <div className="body">
        {slot && <div className="slotgrid one"><SlotCard slot={slot} /></div>}
        <section className="panel">
          <h2>History <span className="count">{runs.length}</span></h2>
          <RunList runs={runs} showSlot={false} />
        </section>
      </div>
    </>
  );
}
