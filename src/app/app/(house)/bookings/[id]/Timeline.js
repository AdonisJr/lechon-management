import { formatDay, formatTime, manilaDay } from '@/lib/manila';

const byLabel = { collected: 'released by', payment: 'received by', prep: 'by', photo: 'taken by' };

/** Everything that happened to the booking (from bookingTimeline), by day: time, what, which animals, who, and photos. */
export default function Timeline({ events }) {
  const days = [];
  for (const e of events) {
    const day = manilaDay(e.at);
    if (days.at(-1)?.day !== day) days.push({ day, events: [] });
    days.at(-1).events.push(e);
  }
  return (
    <div className="timeline">
      {days.map((d) => (
        <div key={d.day}>
          <h3>{formatDay(d.day)}</h3>
          <ol>
            {d.events.map((e, n) => (
              <li key={`${e.kind}${n}`} className={`${e.kind}${e.voided ? ' voided' : ''}`}>
                <span className="time">{formatTime(e.at)}</span>
                <span className="what">
                  <b>{e.title}</b>
                  {e.voided && <span className="pill off">Voided</span>}
                  {e.codes.map((c) => <span key={c} className="tag">{c}</span>)}
                  {(e.detail || e.by) && (
                    <span className="muted small"><br />{[e.detail, e.by ? `${byLabel[e.kind] ?? 'by'} ${e.by}` : null].filter(Boolean).join(' · ')}</span>
                  )}
                  {e.photos.length > 0 && (
                    <span className="tlphotos">
                      {e.photos.map((p) => (
                        <a key={p.id} href={`/app/photos/${p.id}`} target="_blank" rel="noopener" title={`Photo taken ${formatTime(p.createdAt)} by ${p.by}`}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/app/photos/${p.id}`} alt={`Who collected ${e.codes.join(', ')}`} loading="lazy" />
                        </a>
                      ))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
