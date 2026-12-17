import Link from 'next/link';
import { formatTime, manilaDay } from '@/lib/manila';
import { finishCookingAction, startCookingAction, undoStartAction, unloadAction } from '../../actions';
import Form from '../../Form';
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

/** One slot: what is in it, and the next thing to do with it. */
export default function SlotCard({ slot }) {
  const today = manilaDay();
  const { state, run, items } = slot;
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
            Started {manilaDay(run.startedAt) === today ? '' : 'yesterday, '}{formatTime(run.startedAt)}{run.startedByName ? ` by ${run.startedByName}` : ''}
          </p>
        </>
      )}
      {state === 'free' && (
        <p className="muted small" style={{ margin: 0 }}>
          {slot.lastFinishedAt ? `Last cooking finished ${manilaDay(slot.lastFinishedAt) === today ? '' : 'on another day, '}${formatTime(slot.lastFinishedAt)}.` : 'Not used yet.'}
          {' '}Tick prepared animals above to put them here.
        </p>
      )}

      {items.length > 0 && (
        <ul className="inslot">
          {items.map((i) => (
            <li key={i.animalId}>
              <span className="tag">{i.code}</span>
              <span>
                {i.productName}{i.quantity > 1 ? `, ${i.unitNumber} of ${i.quantity}` : ''}{i.size ? ` · ${i.size}` : ''}{i.kilos ? ` · ${i.kilos} kg` : ''}<br />
                <Link href={`/app/bookings/${i.bookingId}`}>{i.customerName}</Link>
                <span className="muted small"> · pickup {formatTime(i.pickupAt)}{manilaDay(i.pickupAt) === today ? '' : ' (another day)'}</span>
              </span>
              {state === 'loading' && (
                <Form action={unloadAction} className="out">
                  <input type="hidden" name="id" value={i.animalId} />
                  <button className="btn ghost small">Take out</button>
                </Form>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="acts">
        {state === 'loading' && (
          <Form action={startCookingAction} submit={`Start cooking (${items.length})`}>
            <input type="hidden" name="slotId" value={slot.id} />
            <EarlierTime id={`st${slot.id}`} what="Started" />
          </Form>
        )}
        {state === 'cooking' && (
          <Form action={finishCookingAction} submit="Finish cooking" confirm={`Finish cooking in ${slot.name}? Its ${items.length} animal${items.length === 1 ? ' is' : 's are'} marked cooked and the slot becomes free.`}>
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
