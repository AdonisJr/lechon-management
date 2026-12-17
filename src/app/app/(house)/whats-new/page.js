import { changelog } from '@/lib/changelog';
import { formatDay } from '@/lib/manila';
import { requirePage } from '@/server/session';

export const metadata = { title: "What's new" };

export default async function WhatsNew() {
  await requirePage();
  return (
    <>
      <div className="head">
        <h1>What&rsquo;s new</h1>
        <p>Version {changelog[0].version} · what changed in each release</p>
      </div>
      <div className="body">
        {changelog.map((r, n) => (
          <section key={r.version} className="panel release" aria-labelledby={`v${r.version}`}>
            <h2 id={`v${r.version}`}>
              <span className={`pill ${n === 0 ? 'ok' : 'off'}`}>v{r.version}</span> {r.title}
            </h2>
            <p className="muted small" style={{ marginTop: 0 }}>{formatDay(r.date)}{n === 0 ? ' · this version' : ''}</p>
            <ul>{r.changes.map((c) => <li key={c}>{c}</li>)}</ul>
          </section>
        ))}
      </div>
    </>
  );
}
