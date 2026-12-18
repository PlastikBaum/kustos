import { Button, EmptyState } from "../../components/ui";

export default function ScanPage() {
  return (
    <EmptyState
      eyebrow="Phase 1"
      title="Scanning is not wired yet."
      description="The next milestone adds a streaming, read-only scan of the installed Regelwerk presets. Candidate lists will be paged, and no file will be touched from this screen."
    >
      <Button disabled>Start scan</Button>
      <span className="muted">Read-only foundation build</span>
    </EmptyState>
  );
}
