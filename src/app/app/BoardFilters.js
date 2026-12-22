'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import PrintButton from './PrintButton';

/**
 * Filters for a board. They live in the address, so a refresh or a shared link keeps them.
 * chips: an optional { key, label, options: [[value, text]] } shown as buttons.
 * selects: [{ key, label, all, options: [[value, text]] }], where `all` is the text for no filter.
 * values.after and values.before are the pickup time window (both optional), shown as two time fields with Print.
 */
export default function BoardFilters({ path, tab, values, chips, selects, placeholder, shown, total }) {
  const router = useRouter();
  const [q, setQ] = useState(values.q ?? '');
  const timer = useRef();
  const first = useRef(true);

  const href = (patch) => {
    const params = new URLSearchParams(Object.entries({ stage: tab, ...values, ...patch }).filter(([, v]) => v));
    return `${path}?${params}`;
  };
  const go = (patch) => router.replace(href(patch), { scroll: false });

  // Search as you type, after a short pause.
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go({ q: q.trim() }), 350);
    return () => clearTimeout(timer.current);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = Object.values(values).some(Boolean);
  return (
    <section className="filterbar" aria-label="Filters">
      {chips && (
        <div className="chips" role="group" aria-label={chips.label}>
          <span className="lbl">{chips.label}</span>
          <Link href={href({ [chips.key]: '' })} aria-current={!values[chips.key] ? 'true' : undefined} scroll={false}>All</Link>
          {chips.options.map(([value, text]) => (
            <Link key={value} href={href({ [chips.key]: value })} aria-current={values[chips.key] === value ? 'true' : undefined} scroll={false}>
              {text}
            </Link>
          ))}
        </div>
      )}
      <div className="fgrid">
        {selects.map((s) => (
          <label key={s.key} className="sel"><span className="sr-only">{s.label}</span>
            <select value={values[s.key] ?? ''} onChange={(e) => go({ [s.key]: e.target.value })}>
              <option value="">{s.all}</option>
              {s.options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        ))}
        <label className="search">
          <Icon name="search" size={16} />
          <span className="sr-only">Search</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
        </label>
      </div>
      <div className="timerow">
        <label>Pickup from
          <input key={`a${values.after ?? ''}`} type="time" step={900} defaultValue={values.after ?? ''} onChange={(e) => go({ after: e.target.value })} />
        </label>
        <label>Pickup to
          <input key={`b${values.before ?? ''}`} type="time" step={900} defaultValue={values.before ?? ''} onChange={(e) => go({ before: e.target.value })} />
        </label>
        <PrintButton label="Print list" className="btn ghost" />
      </div>
      {filtered && (
        <p className="muted small fnote">
          Showing {shown} of {total} in this tab ·{' '}
          <button type="button" className="more-link linkbtn" onClick={() => {
            clearTimeout(timer.current);
            first.current = true; // the search box empties without searching again
            setQ('');
            router.replace(`${path}?stage=${tab}`, { scroll: false });
          }}>Clear filters</button>
        </p>
      )}
    </section>
  );
}
