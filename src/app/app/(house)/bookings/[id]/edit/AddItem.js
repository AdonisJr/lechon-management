'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { addItemAction } from '../../../../actions';
import ItemFields from '../../ItemFields';

const blank = () => ({ key: Date.now(), productId: '', service: 'ORDER', packageId: '', kilos: '', price: '', notes: '' });

export default function AddItem({ bookingId, products, rates }) {
  const router = useRouter();
  const [item, setItem] = useState(blank);
  const [answer, setAnswer] = useState(null);
  const [pending, start] = useTransition();

  function submit(event) {
    event.preventDefault();
    const data = new FormData();
    data.set('bookingId', bookingId);
    for (const [k, v] of Object.entries(item)) if (k !== 'key') data.set(k, String(v));
    start(async () => {
      const result = await addItemAction(data);
      setAnswer(result);
      if (result?.ok) { setItem(blank()); router.refresh(); }
    });
  }

  return (
    <form onSubmit={submit}>
      <ItemFields item={item} index={0} products={products} rates={rates} onChange={setItem} />
      {answer?.error && <p className="say bad" role="alert">{answer.error}</p>}
      {answer?.ok && <p className="say" role="status">{answer.message}</p>}
      <div className="actions"><button className="btn" disabled={pending}>{pending ? 'Saving…' : 'Add to booking'}</button></div>
    </form>
  );
}
