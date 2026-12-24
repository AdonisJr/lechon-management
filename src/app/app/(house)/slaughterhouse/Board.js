'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { slaughterStepAction, undoStepAction } from '../../actions';
import Form from '../../Form';

const empty = {
  deliver: 'Nothing waiting for delivery.',
  at: 'No animals at the slaughterhouse.',
  retrieved: 'Nothing retrieved yet today.',
};

/** Pick a slaughterhouse when there is more than one; with one, it is used without asking. */
function HousePick({ houses, id }) {
  if (houses.length < 2) return null;
  return (
    <>
      <label htmlFor={id}>Slaughterhouse</label>
      <select id={id} name="slaughterhouseId" required defaultValue="">
        <option value="" disabled>Pick one</option>
        {houses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </>
  );
}

function Step({ card, houses }) {
  const { next } = card;
  const hidden = (
    <>
      <input type="hidden" name="to" value={next.to} />
      <input type="hidden" name="animalIds" value={JSON.stringify([card.id])} />
    </>
  );
  if (next.to === 'delivered') {
    return (
      <details className="more step">
        <summary className="btn">{next.action}</summary>
        <Form action={slaughterStepAction} submit="Save delivery">
          {hidden}
          <HousePick houses={houses} id={`h${card.id}`} />
          <div className="grid2">
            <div>
              <label htmlFor={`d${card.id}`}>Delivered by</label>
              <input id={`d${card.id}`} name="deliveredByName" maxLength={80} placeholder={card.service === 'ORDER' ? 'You' : card.customer} />
            </div>
            <div>
              <label htmlFor={`t${card.id}`}>Tag number, if given now</label>
              <input id={`t${card.id}`} name="tagNumber" maxLength={30} autoComplete="off" placeholder="Optional" />
            </div>
          </div>
        </Form>
      </details>
    );
  }
  if (next.to === 'retrieved' && !card.tag) {
    // No tag was typed at delivery: it can be added while retrieving.
    return (
      <Form action={slaughterStepAction} submit={next.action} className="inline">
        {hidden}
        <label htmlFor={`t${card.id}`}>Tag number</label>
        <input id={`t${card.id}`} name="tagNumber" maxLength={30} autoComplete="off" placeholder="Optional" />
      </Form>
    );
  }
  return <Form action={slaughterStepAction} submit={next.action}>{hidden}</Form>;
}

export default function Board({ tab, cards, houses, filtered }) {
  const router = useRouter();
  const [picked, setPicked] = useState([]);
  const [answer, setAnswer] = useState(null);
  const [pending, start] = useTransition();

  // Several animals at the same step can be moved together; tags are typed one card at a time.
  const bulkable = (c) => !!c.next;
  const chosen = cards.filter((c) => picked.includes(c.id));
  const to = chosen[0]?.next.to;
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  function bulk(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    data.set('to', to);
    data.set('animalIds', JSON.stringify(picked));
    start(async () => {
      const result = await slaughterStepAction(data);
      setAnswer(result);
      if (result?.ok) { setPicked([]); router.refresh(); }
    });
  }

  if (!cards.length) return <p className="muted">{filtered ? 'Nothing matches these filters.' : empty[tab]}</p>;
  // Select all: every card at the same step as the first one that can be moved together.
  const lead = cards.find(bulkable);
  const group = lead ? cards.filter((c) => bulkable(c) && c.next.to === lead.next.to) : [];
  const allPicked = group.length > 0 && group.every((c) => picked.includes(c.id));
  return (
    <>
      {group.length > 1 && (
        <label className="check selectall">
          <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? [] : group.map((c) => c.id))} />
          Select all {group.length} for “{lead.next.action}”
        </label>
      )}
      <div className="shboard">
        {cards.map((c) => {
          const canPick = bulkable(c) && (!to || c.next.to === to);
          return (
            <article key={c.id} className={`animal sh${c.late ? ' late' : ''}${picked.includes(c.id) ? ' picked' : ''}`}>
              <div className="top">
                {bulkable(c) && (
                  <label className="pick" title={canPick ? 'Select' : 'Only animals at the same step can be selected together'}>
                    <input type="checkbox" checked={picked.includes(c.id)} disabled={!canPick} onChange={() => toggle(c.id)} />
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
                {c.late && <span className="pill hot">Late: deliver by {c.deliverBy}</span>}
                {c.dueToday && <span className="pill y">Deliver today</span>}
                {!c.late && !c.dueToday && c.urgent && tab !== 'deliver' && <span className="pill hot">Pickup soon</span>}
                {c.deliverBy && !c.late && !c.dueToday && tab === 'deliver' && <span className="muted">Deliver by {c.deliverBy}</span>}
              </div>
              <p className="muted small">
                {c.who}
                {c.house && <> · {c.house}</>}
                {c.tag && <> · Tag <b className="ink">{c.tag}</b></>}
                {c.deliveredBy && <> · brought by {c.deliveredBy}</>}
              </p>
              {tab !== 'deliver' && <p className="state"><span className="dot" />{c.status}{c.since && <span className="muted"> · {c.since}</span>}</p>}
              <div className="acts">
                {c.next && <Step card={c} houses={houses} />}
                {c.canUndo && (
                  <Form action={undoStepAction} confirm={`Undo the last step on ${c.code}? It goes back to the step before.`}>
                    <input type="hidden" name="id" value={c.id} />
                    <button className="btn ghost">Undo</button>
                  </Form>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {picked.length > 0 && (
        <form className="totalbar bulkbar" onSubmit={bulk}>
          <span><b>{picked.length} selected</b><br /><span className="small">{chosen[0].next.action}</span></span>
          {to === 'delivered' && houses.length > 1 && (
            <select name="slaughterhouseId" required defaultValue="" aria-label="Slaughterhouse">
              <option value="" disabled>Slaughterhouse</option>
              {houses.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          )}
          <span className="btns">
            <button type="button" className="btn ghost" onClick={() => { setPicked([]); setAnswer(null); }}>Clear</button>
            <button className="btn" disabled={pending}>{pending ? 'Saving…' : `${chosen[0].next.action} (${picked.length})`}</button>
          </span>
          {answer?.error && <p className="say bad" role="alert" style={{ width: '100%' }}>{answer.error}</p>}
        </form>
      )}
      {answer?.ok && !picked.length && <p className="say" role="status">{answer.message}</p>}
    </>
  );
}
