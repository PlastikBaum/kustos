export default function HistoryPage() {
  return (
    <section className="card empty-card">
      <p className="eyebrow">Audit trail</p>
      <h2>No history yet.</h2>
      <p className="muted">
        Plans, approvals, executions and restores will be recorded locally. Kustos does not
        upload audit data. The foundation build has no execution path to record.
      </p>
    </section>
  );
}
