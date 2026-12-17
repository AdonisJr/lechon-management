'use client';

import { useEffect, useState } from 'react';
import Icon from './Icon';

/** The time in Manila, ticking. Shown only after the page loads, so server and browser agree. */
export default function Clock() {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="chip clock" aria-label={now ? `Time in Manila: ${now}` : undefined}>
      <Icon name="clock" size={16} />{now ?? '--:--:--'}
    </span>
  );
}
