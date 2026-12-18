// Shown the moment a page is opened, while its data loads on the server. The menu stays put.
// Without it, Next.js keeps the old page on screen until the new one is ready, which feels like a stuck click.
export default function Loading() {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="head">
        <div className="sk sk-title" />
        <div className="sk sk-line" />
      </div>
      <div className="body">
        <div className="sk-grid">
          <div className="sk sk-tile" />
          <div className="sk sk-tile" />
          <div className="sk sk-tile" />
        </div>
        <div className="sk sk-card" />
        <div className="sk sk-card short" />
      </div>
    </div>
  );
}
