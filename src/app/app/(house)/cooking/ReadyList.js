'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { loadSlotAction } from '../../actions';
import { matches } from './search';

/** Prepared animals, searchable and scrolling in their own box. Tick some, pick a slot that is not cooking, and put them in. */
export default function ReadyList({ cards, slots }) {
  const router = useRouter();
  const [picked, setPicked] = useState([]);
  const [slotId, setSlotId] = useState('');
  const [answer, setAnswer] = useState(null);
  const [pending, start] = useTransition();
  const [q, setQ] = useState('');
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const open = slots.filter((s) => s.room > 0);

  function put(event) {
    event.preventDefault();
    const fd = new FormData();
    fd.set('slotId', slotId);
    fd.set('animalIds', JSON.stringify(picked));
    start(async () => {
      const result = await loadSlotAction(fd);
      setAnswer(result);
      if (result?.ok) { setPicked([]); setSlotId(''); router.refresh(); }
    });
  }

  if (!cards.length) return <p className="muted">Nothing prepared and waiting. Animals show up here once they are marked prepared.</p>;
  const shown = cards.filter((c) => matches(c, q));
  const all = shown.length > 0 && shown.every((c) => picked.includes(c.id));
  return (
    <>
      <div className="readytools">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, tag, code, kilos…" aria-label="Search prepared animals" />
        {shown.length > 1 && (
          <label className="check selectall">
            <input type="checkbox" checked={all} onChange={() => setPicked(all ? picked.filter((id) => !shown.some((c) => c.id === id)) : [...new Set([...picked, ...shown.map((c) => c.id)])])} />
            Select all {shown.length}
          </label>
        )}
      </div>
      {!shown.length && <p className="muted">Nothing prepared matches “{q}”.</p>}
      <div className="shboard readyscroll">
        {shown.map((c) => (
          <article key={c.id} className={`animal sh${c.late ? ' late' : ''}${picked.includes(c.id) ? ' picked' : ''}`}>
            <div className="top">
              <label className="pick" title="Select">
                <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                <span className="sr-only">Select {c.code}</span>
              </label>
              <span className="tag">{c.code}</span>
              <span className="what">
                <b>{c.what}</b> <span className={`kind ${c.service === 'ORDER' ? 'order' : ''}`}>{c.service}</span><br />
                <Link href={`/app/bookings/${c.bookingId}`}>{c.customer}</Link> <span className="muted">· {c.number}</span>
              </span>
            </div>
            <div className="facts">
              <span>Pickup <b>{c.pickup}</b></span>
              {c.late ? <span className="pill hot">Late: cook by {c.cookBy}</span> : <span className="muted">Cook by {c.cookBy}</span>}
            </div>
            {c.tag && <p className="muted small">Tag <b className="ink">{c.tag}</b></p>}
          </article>
        ))}
      </div>
      {answer?.ok && !picked.length && <p className="say" role="status">{answer.message}</p>}
      {picked.length > 0 && (
        <form className="totalbar bulkbar" onSubmit={put}>
          <span><b>{picked.length} selected</b></span>
          <select value={slotId} onChange={(e) => setSlotId(e.target.value)} required aria-label="Slot">
            <option value="" disabled>{open.length ? 'Pick a slot' : 'No slot is free'}</option>
            {open.map((s) => (
              <option key={s.id} value={s.id} disabled={s.room < picked.length}>
                {s.name} · {s.state === 'free' ? `free, holds ${s.capacity}` : `${s.used} in, room for ${s.room}`}
              </option>
            ))}
          </select>
          <span className="btns">
            <button type="button" className="btn ghost" onClick={() => { setPicked([]); setAnswer(null); }}>Clear</button>
            <button className="btn" disabled={pending || !slotId}>{pending ? 'Saving…' : 'Put in slot'}</button>
          </span>
          {answer?.error && <p className="say bad" role="alert" style={{ width: '100%' }}>{answer.error}</p>}
        </form>
      )}
    </>
  );
}
