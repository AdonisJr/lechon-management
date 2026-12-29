'use client';

import Link from 'next/link';
import { useState } from 'react';
import { kindOf } from '@/lib/animals';
import { formatTime, manilaDay } from '@/lib/manila';
import { cookAgainAction, readyAction, undoReadyAction } from '../../actions';
import Form from '../../Form';
import { matches } from './search';

/** Put a cooked animal back in a slot when checking shows it needs more time. */
function CookAgain({ row, targets }) {
  const fits = targets.filter((t) => t.room > 0);
  if (!fits.length) return null;
  return (
    <details className="more move">
      <summary>Cook again</summary>
      <Form action={cookAgainAction} submit={`Cook ${row.code} again`} className="moveform">
        <input type="hidden" name="animalId" value={row.animalId} />
        <label htmlFor={`ca${row.animalId}`}>In</label>
        <select id={`ca${row.animalId}`} name="toSlotId" required defaultValue="">
          <option value="" disabled>Pick a slot</option>
          {fits.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.state === 'free' ? 'free, starts now' : t.state === 'cooking' ? `cooking, room for ${t.room}` : `loading, waits for start, room for ${t.room}`}
            </option>
          ))}
        </select>
      </Form>
    </details>
  );
}

/**
 * Animals out of the slots: ready for the customer (finishing cooking makes them ready), or put back as not ready
 * yet. A search box narrows the list, which scrolls in its own box.
 */
export default function PickupList({ rows, targets, status }) {
  const [q, setQ] = useState('');
  if (!rows.length) {
    return <p className="muted">{status === 'cooked' ? 'Nothing waiting.' : 'Nothing ready for pickup yet. Animals show up here when they finish cooking.'}</p>;
  }
  const today = manilaDay();
  const shown = rows.filter((r) => matches({
    code: r.code, tag: r.tag, customer: r.customerName, number: r.number, service: r.service,
    what: [r.productName, r.size, r.kilos ? `${r.kilos} kg` : null, ...(r.slots ?? [])].filter(Boolean).join(' '),
  }, q));
  return (
    <>
    {rows.length > 3 && (
      <div className="readytools">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, tag, code, kilos, slot…" aria-label="Search this list" />
        {q && <span className="muted small">{shown.length} of {rows.length}</span>}
      </div>
    )}
    {!shown.length && <p className="muted">Nothing here matches “{q}”.</p>}
    <ul className="inslot pickups readyscroll">
      {shown.map((r) => (
        <li key={r.animalId}>
          <div className="row1">
            <span className="tag">{r.code}</span>
            <span className="who">
              {r.productName}{r.quantity > 1 ? `, ${r.unitNumber} of ${r.quantity}` : ''}{r.size ? ` · ${r.size}` : ''} · {kindOf(r.service, r.kilos)}<br />
              <Link href={`/app/bookings/${r.bookingId}`}>{r.customerName}</Link>
              <span className="muted small"> · pickup {manilaDay(r.pickupAt) === today ? '' : 'another day, '}{formatTime(r.pickupAt)}{r.tag ? ` · tag ${r.tag}` : ''}</span>
              {r.finishedAt && (
                <span className="muted small"><br />
                  Cooked in {r.slots.join(', ')} · done {formatTime(r.finishedAt)} · {r.took}{r.rounds > 1 ? ` over ${r.rounds} rounds` : ''}
                </span>
              )}
            </span>
          </div>
          <div className="itemacts">
            {status === 'cooked' && (
              <Form action={readyAction}>
                <input type="hidden" name="id" value={r.animalId} />
                <button className="btn small">Ready for pickup</button>
              </Form>
            )}
            {status === 'ready_for_pickup' && (
              <Form action={undoReadyAction} confirm={`Mark ${r.code} as not ready yet?`}>
                <input type="hidden" name="id" value={r.animalId} />
                <button className="btn ghost small">Not ready yet</button>
              </Form>
            )}
            <CookAgain row={r} targets={targets} />
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}
