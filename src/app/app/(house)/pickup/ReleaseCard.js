'use client';

import Link from 'next/link';
import { useState } from 'react';
import { noticeAction, recordPaymentAction, releaseAction } from '../../actions';
import Form from '../../Form';
import PhotoField from '../../PhotoField';

const tone = { ready_for_pickup: 'ok', cooked: 'y', cooking: 'hot', collected: 'off' };

/**
 * One booking at the pickup counter: who, when, what is owed, and each animal.
 * Animals ready for pickup can be ticked and released; the others show how far along they are.
 */
export default function ReleaseCard({ book, methods = [], canPay = false }) {
  const ready = book.animals.filter((a) => a.status === 'ready_for_pickup').map((a) => a.id);
  const [ticked, setPicked] = useState(ready);
  const picked = ticked.filter((id) => ready.includes(id)); // an animal just released is no longer ready
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const owed = book.balance > 0;
  return (
    <article className={`card pickcard${book.late ? ' late' : ''}`}>
      <div className="pickhead">
        <div>
          <Link href={`/app/bookings/${book.id}`} className="who">{book.customerName}</Link>
          <span className="muted small"> · {book.number}</span><br />
          {book.customerPhone && <a className="small" href={`tel:${book.customerPhone}`}>{book.customerPhone}</a>}
        </div>
        <div className="when">
          <b>{book.pickup}</b>
          {book.late ? <span className="pill hot">Late</span> : book.dueToday ? <span className="pill y">Today</span> : <span className="pill off">Later</span>}
        </div>
      </div>

      <p className={`money small ${owed ? 'owed' : ''}`}>
        {owed ? <><b>{book.owed} still owed</b> · paid {book.paid} of {book.total}</> : <>{book.payment} · {book.total}</>}
        {book.extras && <><br /><span className="muted">{book.extras}</span></>}
      </p>

      {owed && canPay && (
        <details className="more pay" open={book.readyCount > 0}>
          <summary>Take payment</summary>
          {/* keyed by the balance so the amount refills with what is still owed after each payment */}
          <Form key={book.balance} action={recordPaymentAction} submit="Save payment" className="moveform">
            <input type="hidden" name="bookingId" value={book.id} />
            <label htmlFor={`pa${book.id}`}>Payment, ₱</label>
            <input id={`pa${book.id}`} name="amount" inputMode="decimal" defaultValue={book.owedInput} required />
            <label htmlFor={`pm${book.id}`}>Paid by</label>
            <select id={`pm${book.id}`} name="methodId" required defaultValue="">
              <option value="" disabled>Pick one</option>
              {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <label htmlFor={`pr${book.id}`}>Reference</label>
            <input id={`pr${book.id}`} name="reference" maxLength={80} placeholder="Optional, such as a GCash number" />
          </Form>
        </details>
      )}
      {owed && !canPay && <p className="muted small" style={{ margin: 0 }}>Ask someone who records payments to take it on the <Link href={`/app/bookings/${book.id}#payments`}>booking</Link>.</p>}

      <ul className="pickanimals">
        {book.animals.map((a) => (
          <li key={a.id}>
            {a.status === 'ready_for_pickup' ? (
              <label className="check">
                <input type="checkbox" checked={picked.includes(a.id)} onChange={() => toggle(a.id)} />
                <span className="tag">{a.code}</span> {a.what}
              </label>
            ) : (
              <span className="row"><span className="tag">{a.code}</span> {a.what}</span>
            )}
            <span className={`pill ${tone[a.status] ?? 'off'}`}>{a.label}</span>
          </li>
        ))}
      </ul>

      {ready.length > 0 && (
        <Form action={releaseAction} submit={picked.length ? `Release ${picked.length}` : 'Pick animals to release'} className="releaseform" reset>
          <input type="hidden" name="bookingId" value={book.id} />
          <input type="hidden" name="animalIds" value={JSON.stringify(picked)} />
          <label htmlFor={`cb${book.id}`}>Collected by</label>
          <input id={`cb${book.id}`} name="collectedBy" maxLength={80} placeholder={`Optional, if not ${book.customerName}`} />
          <PhotoField />
          <details className="more earlier">
            <summary>Add a note</summary>
            <label htmlFor={`rn${book.id}`}>Note</label>
            <input id={`rn${book.id}`} name="notes" maxLength={300} placeholder="Optional" />
          </details>
        </Form>
      )}

      <div className="notices">
        {book.notices.map((n) => (
          <p key={n.id} className="muted small">{n.label} {n.at}{n.by ? ` by ${n.by}` : ''}{n.notes ? ` · ${n.notes}` : ''}</p>
        ))}
        <details className="more move">
          <summary>{book.notices.length ? 'Told again' : 'Customer told'}</summary>
          <Form action={noticeAction} submit="Save" className="moveform" reset>
            <input type="hidden" name="bookingId" value={book.id} />
            <label htmlFor={`nm${book.id}`}>How</label>
            <select id={`nm${book.id}`} name="method" defaultValue="call">
              <option value="call">Called</option>
              <option value="text">Texted</option>
              <option value="chat">Messaged</option>
              <option value="in_person">Told in person</option>
            </select>
            <label htmlFor={`nn${book.id}`}>Note</label>
            <input id={`nn${book.id}`} name="notes" maxLength={300} placeholder="Optional, such as 'no answer'" />
          </Form>
        </details>
      </div>
    </article>
  );
}
