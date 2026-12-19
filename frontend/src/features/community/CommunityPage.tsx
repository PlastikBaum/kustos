import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  ScrollBox,
  type BadgeTone,
} from "../../components/ui";
import { bridge, Risk, type UserPackPreview } from "../../lib/bridge";

type Props = {
  onImported?: () => void | Promise<void>;
};

function riskTone(risk: Risk): BadgeTone {
  switch (risk) {
    case Risk.RiskSafe:
      return "safe";
    case Risk.RiskCaution:
      return "caution";
    case Risk.RiskDangerous:
      return "dangerous";
    case Risk.RiskProtected:
      return "protected";
    default:
      return "neutral";
  }
}

export default function CommunityPage({ onImported }: Props) {
  const [path, setPath] = useState("");
  const [preview, setPreview] = useState<UserPackPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [imported, setImported] = useState(false);

  const previewPack = async () => {
    const value = path.trim();
    if (!value) {
      return;
    }
    setPreviewError(null);
    setImportError(null);
    setImported(false);
    setPreviewBusy(true);
    try {
      setPreview(await bridge.previewUserPreset(value));
    } catch (cause) {
      setPreviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPreviewBusy(false);
    }
  };

  const importPack = async () => {
    const value = path.trim();
    if (!value || !preview?.canImport) {
      return;
    }
    setImportError(null);
    setImporting(true);
    try {
      setPreview(await bridge.importUserPreset(value));
      setImported(true);
      await onImported?.();
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="community-page">
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Local Regelwerk packs</p>
            <h3>Import a pack</h3>
          </div>
          <Badge tone="warning">Local only</Badge>
        </div>
        <p className="muted panel-intro">
          Paste a local preset JSON path, preview its validation result, then import it. Kustos
          never downloads or uploads community content. Imported rules start disabled; enable
          individual rules in Regelwerk.
        </p>
        <div className="settings-scope">
          <Field
            label="Preset file path"
            htmlFor="community-preset-path"
            hint="A single preset.json file. Licenses are required; the builtin.* namespace is reserved."
          >
            <Input
              id="community-preset-path"
              value={path}
              disabled={previewBusy || importing}
              placeholder="D:\\packs\\community\\preset.json"
              onChange={(event) => setPath(event.target.value)}
            />
          </Field>
          <div className="settings-scope__actions">
            <Button
              variant="primary"
              loading={previewBusy}
              disabled={path.trim() === "" || importing}
              onClick={() => void previewPack()}
            >
              Preview pack
            </Button>
          </div>
        </div>
        {previewError ? (
          <Alert tone="danger" title="Preset preview failed">
            {previewError}
          </Alert>
        ) : null}
        {importError ? (
          <Alert tone="danger" title="Preset import failed">
            {importError}
          </Alert>
        ) : null}
        {imported ? (
          <Alert tone="success" title="Preset imported">
            The pack was stored locally. Its rules are disabled by default; restart or reload the
            workspace to see them in Regelwerk.
          </Alert>
        ) : null}
      </section>

      {preview ? (
        <section className="section">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Import preview</p>
              <h3>{preview.name}</h3>
            </div>
            <Badge tone={preview.canImport ? "success" : "warning"}>
              {preview.canImport ? "Ready to import" : "Blocked"}
            </Badge>
          </div>
          <dl className="detail-grid">
            <div>
              <dt>ID</dt>
              <dd className="mono">{preview.id}</dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd>{preview.version}</dd>
            </div>
            <div>
              <dt>License</dt>
              <dd>{preview.license || "—"}</dd>
            </div>
            <div>
              <dt>Rules</dt>
              <dd>{preview.ruleCount}</dd>
            </div>
            <div>
              <dt>Signature</dt>
              <dd>{preview.signatureStatus}</dd>
            </div>
            {preview.publisher ? (
              <div>
                <dt>Publisher</dt>
                <dd>{preview.publisher}</dd>
              </div>
            ) : null}
            <div>
              <dt>Source</dt>
              <dd>Local file</dd>
            </div>
          </dl>
          {preview.description ? <p className="muted panel-intro">{preview.description}</p> : null}
          {preview.warnings?.length ? (
            <Alert tone="warning" title={`${preview.warnings.length} import warning${preview.warnings.length === 1 ? "" : "s"}`}>
              <ul className="warning-list">
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          <ScrollBox maxHeight={300} className="data-table-wrap" ariaLabel="Imported pack rules">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Risk</th>
                  <th>Scope</th>
                  <th>Category</th>
                  <th>Source</th>
                  <th>Default</th>
                </tr>
              </thead>
              <tbody>
                {(preview.rules ?? []).map((rule) => (
                  <tr key={rule.id}>
                    <td>
                      <span className="mono">{rule.id}</span>
                      <span className="muted"> · {rule.name}</span>
                    </td>
                    <td>
                      <Badge tone={riskTone(rule.risk)}>{rule.risk}</Badge>
                    </td>
                    <td>{rule.scope}</td>
                    <td>{rule.category || "—"}</td>
                    <td>
                      {rule.sourceKind || "—"}
                      {rule.sourceReviewed ? "" : " (unreviewed)"}
                    </td>
                    <td>{rule.enabledByDefault ? "Enabled" : "Disabled"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>

          <div className="settings-scope__actions">
            <Button
              variant="primary"
              loading={importing}
              disabled={!preview.canImport || imported}
              onClick={() => void importPack()}
            >
              {imported ? "Imported" : "Import pack"}
            </Button>
          </div>
        </section>
      ) : null}

      <Alert tone="info" title="Security boundary">
        Community packs are data only. They cannot contain scripts, commands, or execution rights.
        Validation, explicit enablement and plan confirmation remain mandatory. Publisher
        signatures are verified against locally trusted Ed25519 keys when present; unsigned packs
        are allowed with a warning, and no automatic key trust or network download exists.
      </Alert>
    </div>
  );
}
