export default function ScanPage() {
  return (
    <section className="card empty-card">
      <p className="eyebrow">Phase 1</p>
      <h2>Scanning is not wired yet.</h2>
      <p className="muted">
        The next milestone adds a streaming, read-only scan of the installed Regelwerk presets.
        Candidate lists will be paged, and no file will be touched from this screen.
      </p>
      <div className="empty-actions">
        <button className="button" type="button" disabled>Start scan</button>
        <span className="muted">Read-only foundation build</span>
      </div>
    </section>
  );
}
