import Link from 'next/link';
import { kindOf } from '@/lib/animals';
import { formatDuration, formatTime, manilaDay } from '@/lib/manila';
import {
  finishAnimalAction, finishCookingAction, moveAnimalAction, startCookingAction, undoStartAction, unloadAction,
} from '../../actions';
import Form from '../../Form';
import AddToSlot from './AddToSlot';
import Elapsed from './Elapsed';

const label = { free: 'Free', loading: 'Loading', cooking: 'Cooking' };
const tone = { free: 'ok', loading: 'y', cooking: 'hot' };

/** A typed time for when someone forgot to tap, otherwise now. */
function EarlierTime({ id, what }) {
  return (
    <details className="more earlier">
      <summary>{what} earlier?</summary>
      <label htmlFor={id}>Time today</label>
      <input id={id} name="time" type="time" />
    </details>
  );
}

/**
 * Move one animal to another slot. Waiting animals go to free or loading slots;
 * cooking ones to free slots (which start cooking from the move) or slots already cooking.
 */
function Move({ item, slot, targets }) {
  const fits = targets.filter((t) => t.id !== slot.id && t.room > 0 && (t.state === 'free' || t.state === slot.state));
  if (!fits.length) return null;
  return (
    <details className="more move">
      <summary>Move</summary>
      <Form action={moveAnimalAction} submit={`Move ${item.code}`} className="moveform">
        <input type="hidden" name="animalId" value={item.animalId} />
        <label htmlFor={`mv${item.animalId}`}>To</label>
        <select id={`mv${item.animalId}`} name="toSlotId" required defaultValue="">
          <option value="" disabled>Pick a slot</option>
          {fits.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.state === 'free' ? (slot.state === 'cooking' ? 'free, keeps cooking there' : 'free') : `${t.state}, room for ${t.room}`}
            </option>
          ))}
        </select>
      </Form>
    </details>
  );
}

/** One slot: what is in it, and the next thing to do with it. `cards` are the prepared animals that can go in. */
export default function SlotCard({ slot, targets = [], cards = [] }) {
  const today = manilaDay();
  const { state, run, items } = slot;
  const room = slot.capacity - items.length;
  const canAdd = slot.active && state !== 'cooking' && room > 0 && cards.length > 0;
  const at = (moment) => `${manilaDay(moment) === today ? '' : 'yesterday, '}${formatTime(moment)}`;
  return (
    <article className={`slot ${state}`}>
      <div className="slothead">
        <div>
          <b className="slotname">{slot.name}</b>
          <span className="muted small"> · {slot.size === 'small' ? 'Small' : 'Large'}{slot.active ? '' : ' · inactive'}</span>
        </div>
        <span className={`pill ${tone[state]}`}>{label[state]} · {items.length} of {slot.capacity}</span>
      </div>

      {state === 'cooking' && (
        <>
          <Elapsed since={run.startedAt.toISOString()} usualMinutes={slot.usualMinutes} />
          <p className="muted small" style={{ margin: 0 }}>
            Started {at(run.startedAt)}{run.startedByName ? ` by ${run.startedByName}` : ''}
          </p>
        </>
      )}
      {state === 'free' && (
        <p className="muted small" style={{ margin: 0 }}>
          {slot.lastFinishedAt ? `Last cooking finished ${manilaDay(slot.lastFinishedAt) === today ? '' : 'on another day, '}${formatTime(slot.lastFinishedAt)}.` : 'Not used yet.'}
          {cards.length ? ' Add prepared animals below.' : ' Nothing prepared to put in yet.'}
        </p>
      )}

      {items.length > 0 && (
        <ul className="inslot">
          {items.map((i) => {
            const ownClock = Boolean(i.item.startedAt && run.startedAt && i.item.startedAt.getTime() !== run.startedAt.getTime());
            return (
              <li key={i.animalId}>
                <div className="row1">
                  <span className="tag">{i.code}</span>
                  <span className="who">
                    {i.productName}{i.quantity > 1 ? `, ${i.unitNumber} of ${i.quantity}` : ''}{i.size ? ` · ${i.size}` : ''} · {kindOf(i.service, i.kilos)}<br />
                    <Link href={`/app/bookings/${i.bookingId}`}>{i.customerName}</Link>
                    <span className="muted small"> · pickup {formatTime(i.pickupAt)}{manilaDay(i.pickupAt) === today ? '' : ' (another day)'}{i.tag && <> · <span style={{ whiteSpace: 'nowrap' }}>Tag <b className="ink">{i.tag}</b></span></>}</span>
                    {i.again && <span className="pill y again">Cooking again</span>}
                    {(i.movedFrom || ownClock) && (
                      <span className="muted small"><br />
                        {i.movedFrom ? `From ${i.movedFrom}` : ''}{i.movedFrom && ownClock ? ' · ' : ''}
                        {ownClock ? `cooking since ${at(i.item.startedAt)}` : ''}
                      </span>
                    )}
                  </span>
                </div>
                <div className="itemacts">
                  {state === 'loading' && (
                    <Form action={unloadAction}>
                      <input type="hidden" name="id" value={i.animalId} />
                      <button className="btn ghost small">Take out</button>
                    </Form>
                  )}
                  {state === 'cooking' && items.length > 1 && (
                    <Form action={finishAnimalAction} confirm={`Mark ${i.code} cooked and ready for pickup, and take it out of ${slot.name}? The others keep cooking.`}>
                      <input type="hidden" name="id" value={i.animalId} />
                      <button className="btn ghost small">Done</button>
                    </Form>
                  )}
                  <Move item={i} slot={slot} targets={targets} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {slot.left.length > 0 && (
        <p className="muted small leftlist">
          {slot.left.map((l, n) => (
            <span key={l.item.id}>
              {n > 0 && ' · '}
              <b className="ink">{l.code}</b>{' '}
              {l.state === 'done' ? `done ${formatTime(l.item.finishedAt)} (${formatDuration(l.item.finishedAt - l.item.startedAt)})` : `moved to ${l.movedTo}`}
            </span>
          ))}
        </p>
      )}

      <div className="acts">
        {canAdd && <AddToSlot slot={{ id: slot.id, name: slot.name, room }} cards={cards} />}
        {state === 'loading' && (
          <Form action={startCookingAction} submit={`Start cooking (${items.length})`}>
            <input type="hidden" name="slotId" value={slot.id} />
            <EarlierTime id={`st${slot.id}`} what="Started" />
          </Form>
        )}
        {state === 'cooking' && (
          <Form action={finishCookingAction} submit={items.length > 1 ? `Finish all (${items.length})` : 'Finish cooking'}
            confirm={`Finish cooking in ${slot.name}? ${items.length === 1 ? 'Its animal is' : `All ${items.length} animals are`} marked cooked and ready for pickup, and the slot becomes free.`}>
            <input type="hidden" name="slotId" value={slot.id} />
            <details className="more earlier">
              <summary>Add a note or an earlier time</summary>
              <label htmlFor={`fn${slot.id}`}>Note</label>
              <input id={`fn${slot.id}`} name="notes" maxLength={300} placeholder="Optional" />
              <label htmlFor={`ft${slot.id}`}>Finished earlier today at</label>
              <input id={`ft${slot.id}`} name="time" type="time" />
            </details>
          </Form>
        )}
      </div>
      <div className="minor">
        {state === 'cooking' && (
          <Form action={undoStartAction} confirm={`Undo the start in ${slot.name}? The animals wait in the slot again and the timer is cleared.`}>
            <input type="hidden" name="slotId" value={slot.id} />
            <button className="btn ghost small">Undo start</button>
          </Form>
        )}
        <Link className="more-link" href={`/app/cooking/${slot.id}`}>History</Link>
      </div>
    </article>
  );
}
