'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { loadSlotAction } from '../../actions';
import { matches } from './search';

/**
 * On a free or loading slot: a search box with a dropdown of the prepared animals. Typing narrows it (customer,
 * tag, code, kilos…); tapping one adds it to the picked list, then one tap puts them all in this slot.
 */
export default function AddToSlot({ slot, cards }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState([]);
  const [answer, setAnswer] = useState(null);
  const [pending, start] = useTransition();
  const full = picked.length >= slot.room;
  const found = cards.filter((c) => !picked.includes(c.id) && matches(c, q)).slice(0, 30);
  const shown = open && !full;
  const list = `slot${slot.id}-matches`;

  const add = (c) => { setPicked([...picked, c.id]); setQ(''); setActive(-1); setAnswer(null); setOpen(false); };
  function keys(event) {
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); return; } // close, without clearing the search
    if (!shown || !found.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((active + 1) % found.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((active - 1 + found.length) % found.length); }
    else if (event.key === 'Enter') { event.preventDefault(); add(found[Math.max(active, 0)]); }
  }

  function put() {
    const fd = new FormData();
    fd.set('slotId', String(slot.id));
    fd.set('animalIds', JSON.stringify(picked));
    start(async () => {
      const result = await loadSlotAction(fd);
      setAnswer(result);
      if (result?.ok) { setPicked([]); setQ(''); router.refresh(); }
    });
  }

  return (
    <div className="slotpick">
      <div className="suggestwrap">
        <label htmlFor={`add${slot.id}`} className="small">Add to {slot.name} <span className="muted">· room for {slot.room - picked.length}</span></label>
        <input id={`add${slot.id}`} type="search" value={q} autoComplete="off" disabled={full}
          placeholder={full ? `${slot.name} is full with these` : 'Type customer, tag, code, kilos…'}
          role="combobox" aria-expanded={shown} aria-controls={list}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); }}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys} />
        {shown && (
          <ul className="suggest picks" role="listbox" id={list}>
            {found.map((c, i) => (
              <li key={c.id} role="option" aria-selected={i === active} className={i === active ? 'on' : undefined}
                onMouseDown={(e) => e.preventDefault()} onClick={() => add(c)}>
                <b>{c.code}</b>{c.tag ? <> · tag <b>{c.tag}</b></> : null} · {c.what}
                {c.late && <span className="pill hot">Late</span>}<br />
                <span className="muted small">{c.customer} · pickup {c.pickup}</span>
              </li>
            ))}
            {!found.length && <li className="muted small">{q ? `Nothing prepared matches “${q}”.` : 'Every prepared animal is picked.'}</li>}
          </ul>
        )}
      </div>
      {picked.length > 0 && (
        <>
          <ul className="chosenlist">
            {picked.map((id) => {
              const c = cards.find((x) => x.id === id);
              return (
                <li key={id}>
                  <span><b>{c.code}</b>{c.tag ? ` · tag ${c.tag}` : ''} · {c.customer}</span>
                  <button type="button" className="linkbtn more-link" onClick={() => setPicked(picked.filter((x) => x !== id))} aria-label={`Remove ${c.code}`}>Remove</button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn" disabled={pending} onClick={put}>
            {pending ? 'Saving…' : `Put ${picked.length} in ${slot.name}`}
          </button>
        </>
      )}
      {answer?.error && <p className="say bad" role="alert" style={{ margin: 0 }}>{answer.error}</p>}
    </div>
  );
}
