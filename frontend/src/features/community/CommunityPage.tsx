import { Alert, Badge, EmptyState } from "../../components/ui";

export default function CommunityPage() {
  return (
    <div className="community-page">
      <EmptyState
        eyebrow="Reserved window"
        title="Community is not connected yet."
        description="This window is reserved for community Regelwerk packs, updates and shared presets. This build is local-only: it does not download, upload or run community content."
      >
        <Badge tone="warning">Local-only build</Badge>
      </EmptyState>
      <Alert tone="info" title="Security boundary">
        Community features will use the same rule schema, validation, preview, explicit enablement
        and plan confirmation as built-in packs. Presets will remain data only; they cannot contain
        scripts or commands.
      </Alert>
    </div>
  );
}
