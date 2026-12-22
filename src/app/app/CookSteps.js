import { formatDuration } from '@/lib/manila';

/**
 * One animal's cooking, slot by slot (from cookingSteps): when it went in, started, was moved, and finished, and by whom.
 * Rounds are numbered when it was cooked more than once. `when` formats a moment for the page.
 */
export default function CookSteps({ steps, when }) {
  if (!steps.length) return null;
  const rounds = steps.at(-1).round > 1;
  return (
    <ol className="cooksteps">
      {steps.map((s) => (
        <li key={s.id} className={s.state}>
          {rounds && <span className="round">Round {s.round}</span>}
          <b>{s.slot}</b>{s.fromSlot && <span className="muted"> (moved from {s.fromSlot})</span>}
          {' · '}
          {s.state === 'waiting' && <>in the slot since {when(s.addedAt)}, waiting to start</>}
          {s.state === 'cooking' && <>cooking since {when(s.inAt)}</>}
          {s.state === 'moved' && <>{s.inAt ? `${when(s.inAt)} to ${when(s.movedAt)}` : `waited until ${when(s.movedAt)}`}, moved to {s.movedTo}</>}
          {s.state === 'done' && <>{when(s.inAt)} to {when(s.finishedAt)} <span className="muted">({formatDuration(s.finishedAt - s.startedAt)}{s.fromSlot ? ' in all' : ''})</span></>}
          <span className="muted small">
            {s.startedByName && !s.fromSlot && <> · started by {s.startedByName}</>}
            {s.movedByName && s.state === 'moved' && <> · moved by {s.movedByName}</>}
            {s.finishedByName && s.state === 'done' && <> · finished by {s.finishedByName}</>}
          </span>
        </li>
      ))}
    </ol>
  );
}
