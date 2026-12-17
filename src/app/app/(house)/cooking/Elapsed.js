'use client';

import { useEffect, useState } from 'react';
import { formatDuration as duration } from '@/lib/manila';


/** How long a slot has been cooking, kept up to date, and whether it is past the usual cooking time. */
export default function Elapsed({ since, usualMinutes }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const ms = now - new Date(since).getTime();
  const over = usualMinutes ? ms - usualMinutes * 60_000 : 0;
  return (
    <div className="elapsed">
      <span className="big">{duration(ms)}</span>
      {over > 0
        ? <span className="pill y">{duration(over)} past the usual {duration(usualMinutes * 60_000)}</span>
        : usualMinutes && <span className="muted small">usually {duration(usualMinutes * 60_000)}</span>}
    </div>
  );
}
