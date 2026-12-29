'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * A search box inside a filter form that searches as you type, after a short pause, by changing `name` in the
 * address and keeping the other filters. Pressing Show still works.
 */
export default function LiveSearch({ name = 'q', value = '', placeholder, label = 'Search' }) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(value);
  const timer = useRef();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (q.trim()) params.set(name, q.trim()); else params.delete(name);
      router.replace(`${path}${params.size ? `?${params}` : ''}`, { scroll: false });
    }, 350);
    return () => clearTimeout(timer.current);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // The address changed some other way (Clear, a day chip): follow it.
  useEffect(() => { setQ(value); first.current = true; }, [value]);

  return (
    <label className="grow">{label}
      <input type="search" name={name} value={q} onChange={(e) => { first.current = false; setQ(e.target.value); }} placeholder={placeholder} autoComplete="off" />
    </label>
  );
}
