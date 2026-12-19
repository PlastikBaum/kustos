import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  ScrollBox,
  type BadgeTone,
} from "../../components/ui";
import { bridge, Risk, type TrustedKeySummary, type UserPackPreview } from "../../lib/bridge";
import { formatDateTime } from "../../lib/format";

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
  const [trustedKeys, setTrustedKeys] = useState<TrustedKeySummary[]>([]);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [keyID, setKeyID] = useState("");
  const [keyPublisher, setKeyPublisher] = useState("");
  const [publicKeyPath, setPublicKeyPath] = useState("");
  const [trusting, setTrusting] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);
  const [trustedKey, setTrustedKey] = useState<TrustedKeySummary | null>(null);

  const loadTrustedKeys = async () => {
    try {
      setKeysError(null);
      setTrustedKeys((await bridge.listTrustedKeys()) ?? []);
    } catch (cause) {
      setKeysError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  useEffect(() => {
    void loadTrustedKeys();
  }, []);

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

  const trustKey = async () => {
    if (keyID.trim() === "" || keyPublisher.trim() === "" || publicKeyPath.trim() === "") {
      return;
    }
    setTrustError(null);
    setTrustedKey(null);
    setTrusting(true);
    try {
      const summary = await bridge.trustPresetKey(
        keyID.trim(),
        keyPublisher.trim(),
        publicKeyPath.trim(),
      );
      setTrustedKey(summary);
      setKeyID("");
      setKeyPublisher("");
      setPublicKeyPath("");
      await loadTrustedKeys();
      if (path.trim() !== "") {
        await previewPack();
      }
    } catch (cause) {
      setTrustError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTrusting(false);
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

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Signature trust</p>
            <h3>Trusted publishers</h3>
          </div>
          <Badge tone="neutral">{trustedKeys.length} keys</Badge>
        </div>
        <p className="muted panel-intro">
          Trust local Ed25519 public key files. Trusted keys let future previews verify signed
          packs. Keys are never downloaded automatically. Fingerprints are SHA-256 of the public
          key.
        </p>
        {keysError ? (
          <Alert tone="danger" title="Trusted key list failed">
            {keysError}
          </Alert>
        ) : null}
        {trustedKeys.length ? (
          <ScrollBox maxHeight={220} className="data-table-wrap" ariaLabel="Trusted publisher keys">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Key ID</th>
                  <th>Publisher</th>
                  <th>Fingerprint</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {trustedKeys.map((key) => (
                  <tr key={key.keyId}>
                    <td className="mono">{key.keyId}</td>
                    <td>{key.publisher}</td>
                    <td className="mono" title={key.fingerprint}>
                      {key.fingerprint.slice(0, 16)}…
                    </td>
                    <td>{formatDateTime(key.addedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        ) : (
          <p className="muted">No trusted publishers yet.</p>
        )}
        <div className="settings-scope">
          <Field label="Key ID" htmlFor="community-key-id" hint="Lower-case key identifier.">
            <Input
              id="community-key-id"
              value={keyID}
              disabled={trusting}
              placeholder="publisher.example"
              onChange={(event) => setKeyID(event.target.value)}
            />
          </Field>
          <Field label="Publisher" htmlFor="community-key-publisher">
            <Input
              id="community-key-publisher"
              value={keyPublisher}
              disabled={trusting}
              placeholder="Example Publisher"
              onChange={(event) => setKeyPublisher(event.target.value)}
            />
          </Field>
          <Field
            label="Public key file"
            htmlFor="community-key-file"
            hint="A base64-encoded 32-byte Ed25519 public key."
          >
            <Input
              id="community-key-file"
              value={publicKeyPath}
              disabled={trusting}
              placeholder="D:\\packs\\publisher.pub"
              onChange={(event) => setPublicKeyPath(event.target.value)}
            />
          </Field>
          <div className="settings-scope__actions">
            <Button
              variant="primary"
              loading={trusting}
              disabled={
                trusting ||
                keyID.trim() === "" ||
                keyPublisher.trim() === "" ||
                publicKeyPath.trim() === ""
              }
              onClick={() => void trustKey()}
            >
              Trust publisher
            </Button>
          </div>
        </div>
        {trustError ? (
          <Alert tone="danger" title="Trusting key failed">
            {trustError}
          </Alert>
        ) : null}
        {trustedKey ? (
          <Alert tone="success" title="Publisher trusted">
            {trustedKey.publisher} ({trustedKey.keyId}) is now trusted for future signature checks.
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
