'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { prepStepAction, undoPrepAction } from '../../actions';
import Form from '../../Form';

const empty = {
  waiting: 'Nothing waiting. Animals show up here once they are retrieved from the slaughterhouse or are in storage.',
  preparing: 'Nothing is being prepared.',
  prepared: 'Nothing prepared yet.',
};

/** Who is preparing it: the person recording it, unless they pick someone else. */
function StaffPick({ staff, me, id }) {
  return (
    <>
      <label htmlFor={id}>Prepared by</label>
      <select id={id} name="staffId" defaultValue={me}>
        {staff.map((s) => <option key={s.id} value={s.id}>{s.id === me ? `${s.name} (you)` : s.name}</option>)}
      </select>
    </>
  );
}

function Hidden({ to, ids }) {
  return (
    <>
      <input type="hidden" name="to" value={to} />
      <input type="hidden" name="animalIds" value={JSON.stringify(ids)} />
    </>
  );
}

function Actions({ card, staff, me }) {
  if (card.stage === 'waiting') {
    return (
      <>
        <details className="more step">
          <summary className="btn">Start preparing</summary>
          <Form action={prepStepAction} submit="Start">
            <Hidden to="preparing" ids={[card.id]} />
            <div className="grid2">
              <div><StaffPick staff={staff} me={me} id={`s${card.id}`} /></div>
              <div>
                <label htmlFor={`n${card.id}`}>Note</label>
                <input id={`n${card.id}`} name="notes" maxLength={300} placeholder="Optional, such as thawing" />
              </div>
            </div>
          </Form>
        </details>
        <Form action={prepStepAction} confirm={`Mark ${card.code} prepared? Start and finish are both saved as now, by you.`}>
          <Hidden to="prepared" ids={[card.id]} />
          <button className="btn ghost">Mark prepared</button>
        </Form>
      </>
    );
  }
  if (card.stage === 'preparing') {
    return (
      <Form action={prepStepAction} submit="Finish" className="inline">
        <Hidden to="prepared" ids={[card.id]} />
        <label htmlFor={`n${card.id}`}>Note when finished</label>
        <input id={`n${card.id}`} name="notes" maxLength={300} placeholder="Optional" />
      </Form>
    );
  }
  return null;
}

export default function Board({ tab, cards, staff, me, filtered }) {
  const router = useRouter();
  const [picked, setPicked] = useState([]);
  const [answer, setAnswer] = useState(null);
  const [pending, start] = useTransition();
  const bulkable = tab !== 'prepared';
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  function bulk(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
    data.set('animalIds', JSON.stringify(picked));
    start(async () => {
      const result = await prepStepAction(data);
      setAnswer(result);
      if (result?.ok) { setPicked([]); router.refresh(); }
    });
  }

  if (!cards.length) return <p className="muted">{filtered ? 'Nothing matches these filters.' : empty[tab]}</p>;
  const allPicked = cards.every((c) => picked.includes(c.id));
  return (
    <>
      {bulkable && cards.length > 1 && (
        <label className="check selectall">
          <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? [] : cards.map((c) => c.id))} />
          Select all {cards.length}
        </label>
      )}
      <div className="shboard">
        {cards.map((c) => (
          <article key={c.id} className={`animal sh prep${c.late ? ' late' : ''}${picked.includes(c.id) ? ' picked' : ''}`}>
            <div className="top">
              {bulkable && (
                <label className="pick" title="Select">
                  <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                  <span className="sr-only">Select {c.code}</span>
                </label>
              )}
              <span className="tag">{c.code}</span>
              <span className="what">
                <b>{c.what}</b> <span className={`kind ${c.service === 'ORDER' ? 'order' : ''}`}>{c.service}</span><br />
                <Link href={`/app/bookings/${c.bookingId}`}>{c.customer}</Link> <span className="muted">· {c.number}</span>
              </span>
            </div>
            <div className="facts">
              <span>Pickup <b>{c.pickup}</b></span>
              {c.late && <span className="pill hot">Late: cook by {c.cookBy}</span>}
              {c.dueToday && <span className="pill y">Cook today by {c.cookBy}</span>}
              {!c.late && !c.dueToday && <span className="muted">Cook by {c.cookBy}</span>}
            </div>
            <p className="muted small">
              {c.source}
              {c.tag && <> · Tag <b className="ink">{c.tag}</b></>}
            </p>
            <p className="state"><span className="dot" />{c.status}{c.since && <span className="muted"> · {c.since}</span>}</p>
            {(c.staffName || c.notes) && (
              <p className="small">
                {c.staffName && <>Prepared by <b>{c.staffName}</b></>}
                {c.staffName && c.notes && ' · '}
                {c.notes && <span className="muted">{c.notes}</span>}
              </p>
            )}
            <div className="acts">
              <Actions card={c} staff={staff} me={me} />
              {c.canUndo && (
                <Form action={undoPrepAction} confirm={`Undo the last preparation step on ${c.code}?`}>
                  <input type="hidden" name="id" value={c.id} />
                  <button className="btn ghost">Undo</button>
                </Form>
              )}
            </div>
          </article>
        ))}
      </div>
      {picked.length > 0 && (
        <form className="totalbar bulkbar" onSubmit={bulk}>
          <span><b>{picked.length} selected</b></span>
          {tab === 'waiting' && (
            <select name="staffId" defaultValue={me} aria-label="Prepared by">
              {staff.map((s) => <option key={s.id} value={s.id}>{s.id === me ? `${s.name} (you)` : s.name}</option>)}
            </select>
          )}
          <span className="btns">
            <button type="button" className="btn ghost" onClick={() => { setPicked([]); setAnswer(null); }}>Clear</button>
            {tab === 'waiting' ? (
              <>
                <button className="btn ghost" name="to" value="prepared" disabled={pending}>Mark prepared</button>
                <button className="btn" name="to" value="preparing" disabled={pending}>{pending ? 'Saving…' : `Start (${picked.length})`}</button>
              </>
            ) : (
              <button className="btn" name="to" value="prepared" disabled={pending}>{pending ? 'Saving…' : `Finish (${picked.length})`}</button>
            )}
          </span>
          {answer?.error && <p className="say bad" role="alert" style={{ width: '100%' }}>{answer.error}</p>}
        </form>
      )}
      {answer?.ok && !picked.length && <p className="say" role="status">{answer.message}</p>}
    </>
  );
}
