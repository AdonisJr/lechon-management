'use client';

import { useEffect, useState } from 'react';
import { scheduleAction, slotFitsAction } from '../../actions';
import Form from '../../Form';

const hours = (m) => (m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

/**
 * Pick when an animal cooks and in which slot. Slots are checked when the form opens, when the time changes
 * and after the page refreshes (`checked` changes), so usage stays current; full ones cannot be picked.
 */
export default function ScheduleForm({ card, checked }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(card.day);
  const [time, setTime] = useState(card.time);
  const [minutes, setMinutes] = useState(card.minutes);
  const [slots, setSlots] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    const timer = setTimeout(async () => {
      const fd = new FormData();
      Object.entries({ day, time, minutes: String(minutes), animalId: String(card.id) }).forEach(([k, v]) => fd.set(k, v));
      const answer = await slotFitsAction(fd);
      if (!current) return;
      setProblem(answer.error ?? null);
      setSlots(answer.slots ?? null);
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [open, checked, day, time, minutes, card.id]);

  const free = slots?.filter((s) => s.fits) ?? [];
  return (
    <details className="more step" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn">Schedule</summary>
      <Form action={scheduleAction} submit="Schedule">
        <input type="hidden" name="animalId" value={card.id} />
        <div className="grid3">
          <div>
            <label htmlFor={`d${card.id}`}>Start date</label>
            <input id={`d${card.id}`} name="day" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
          </div>
          <div>
            <label htmlFor={`t${card.id}`}>Start time</label>
            <input id={`t${card.id}`} name="time" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} required />
          </div>
          <div>
            <label htmlFor={`m${card.id}`}>Cooking time (minutes)</label>
            <input id={`m${card.id}`} name="minutes" type="number" min={15} max={1440} step={15} value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value) || 0)} required />
            <span className="muted small">{minutes >= 15 ? hours(minutes) : ''}{minutes !== card.minutes ? ` · usually ${hours(card.minutes)}` : ''}</span>
          </div>
        </div>
        <fieldset className="slotpick">
          <legend>Slot {slots && <span className="muted small">· {free.length} of {slots.length} free for this time</span>}</legend>
          {problem && <p className="say bad">{problem}</p>}
          {!slots && !problem && <p className="muted small">Checking slots…</p>}
          {slots && !slots.length && <p className="say">No slots are set up yet. An admin can add them in Settings.</p>}
          {slots?.map((s) => (
            <label key={s.id} className={`slotopt${s.fits ? '' : ' full'}`}>
              <input type="radio" name="slotId" value={s.id} disabled={!s.fits} required />
              <b>{s.name}</b>
              <span className="muted small">{s.size === 'small' ? 'Small' : 'Large'}</span>
              <span className={`pill ${s.fits ? (s.used ? 'y' : 'ok') : 'hot'}`}>{s.fits ? `${s.used} of ${s.capacity} used` : 'Full'}</span>
            </label>
          ))}
        </fieldset>
      </Form>
    </details>
  );
}
