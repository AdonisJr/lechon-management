'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

/**
 * A form that calls a server action and shows its answer in place.
 * Typed values stay put when there is an error. A "do it anyway" answer adds a button to confirm.
 */
export default function Form({ action, submit, children, reset = false, confirm, danger = false, className }) {
  const router = useRouter();
  const [answer, setAnswer] = useState(null);
  const [pending, start] = useTransition();

  function onSubmit(event) {
    event.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const form = event.currentTarget;
    const data = new FormData(form, event.nativeEvent.submitter);
    start(async () => {
      const result = await action(data);
      setAnswer(result);
      if (result?.ok && reset) form.reset();
      if (result?.to) router.push(result.to);
      else if (result?.ok) router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className={className} noValidate={false}>
      {children}
      {answer?.error && <p className="say bad" role="alert">{answer.error}</p>}
      {answer?.ok && answer.message && <p className="say" role="status">{answer.message}</p>}
      {(submit || answer?.confirm) && (
        <div className="actions">
          {submit && <button className={`btn${danger ? ' danger' : ''}`} disabled={pending}>{pending ? 'Saving…' : submit}</button>}
          {answer?.confirm && <button className="btn ghost" name="force" value="1" disabled={pending}>{answer.confirm}</button>}
        </div>
      )}
    </form>
  );
}
