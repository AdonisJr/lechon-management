'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Icon from '../../Icon';

/** Filters for the board. They live in the address, so a refresh or a shared link keeps them. */
export default function Filters({ tab, values, houses, statusOptions, whenOptions, shown, total }) {
  const router = useRouter();
  const [q, setQ] = useState(values.q ?? '');
  const timer = useRef();
  const first = useRef(true);

  const href = (patch) => {
    const params = new URLSearchParams(Object.entries({ stage: tab, ...values, ...patch }).filter(([, v]) => v));
    return `/app/slaughterhouse?${params}`;
  };
  const go = (patch) => router.replace(href(patch), { scroll: false });

  // Search as you type, after a short pause.
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ q: q.trim() }), 350);
    return () => clearTimeout(timer.current);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = Boolean(values.house || values.status || values.service || values.when || values.q);
  return (
    <section className="filterbar" aria-label="Filters">
      {houses.length > 1 && tab !== 'deliver' && (
        <div className="chips" role="group" aria-label="Slaughterhouse">
          <span className="lbl">Slaughterhouse</span>
          <Link href={href({ house: '' })} aria-current={!values.house ? 'true' : undefined} scroll={false}>All</Link>
          {houses.map((h) => (
            <Link key={h.id} href={href({ house: String(h.id) })} aria-current={values.house === String(h.id) ? 'true' : undefined} scroll={false}>
              {h.name}{!h.active && ' (inactive)'}
            </Link>
          ))}
        </div>
      )}
      <div className="fgrid">
        {statusOptions.length > 0 && (
          <label className="sel"><span className="sr-only">Status</span>
            <select value={values.status ?? ''} onChange={(e) => go({ status: e.target.value })}>
              <option value="">Status: all</option>
              {statusOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        )}
        <label className="sel"><span className="sr-only">Service</span>
          <select value={values.service ?? ''} onChange={(e) => go({ service: e.target.value })}>
            <option value="">Type: all</option>
            <option value="ORDER">ORDER only</option>
            <option value="LABOR">LABOR only</option>
          </select>
        </label>
        <label className="sel"><span className="sr-only">Pickup date</span>
          <select value={values.when ?? ''} onChange={(e) => go({ when: e.target.value })}>
            <option value="">Pickup: any day</option>
            {whenOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="search">
          <Icon name="search" size={16} />
          <span className="sr-only">Search</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code, customer, phone, tag, booking…" />
        </label>
      </div>
      {filtered && (
        <p className="muted small fnote">
          Showing {shown} of {total} in this tab ·{' '}
          <button type="button" className="more-link linkbtn" onClick={() => {
            clearTimeout(timer.current);
            first.current = true; // the search box empties without searching again
            setQ('');
            router.replace(`/app/slaughterhouse?stage=${tab}`, { scroll: false });
          }}>Clear filters</button>
        </p>
      )}
    </section>
  );
}
