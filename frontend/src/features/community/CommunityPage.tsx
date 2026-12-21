import { useEffect, useState } from "react";
import { useI18n } from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Field,
  Input,
  ScrollBox,
  Select,
  type BadgeTone,
} from "../../components/ui";
import {
  bridge,
  Risk,
  type PresetSummary,
  type TrustedKeySummary,
  type UserPackDiff,
  type UserPackPreview,
  type UserPackVersion,
} from "../../lib/bridge";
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
  const { t } = useI18n();
  const [imported, setImported] = useState(false);
  const [trustedKeys, setTrustedKeys] = useState<TrustedKeySummary[]>([]);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [keyID, setKeyID] = useState("");
  const [keyPublisher, setKeyPublisher] = useState("");
  const [publicKeyPath, setPublicKeyPath] = useState("");
  const [trusting, setTrusting] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);
  const [trustedKey, setTrustedKey] = useState<TrustedKeySummary | null>(null);
  const [keyToRemove, setKeyToRemove] = useState<TrustedKeySummary | null>(null);
  const [removingKey, setRemovingKey] = useState(false);
  const [keyNotice, setKeyNotice] = useState<string | null>(null);
  const [keyToReplace, setKeyToReplace] = useState<TrustedKeySummary | null>(null);
  const [replacePublisher, setReplacePublisher] = useState("");
  const [replacePublicKeyPath, setReplacePublicKeyPath] = useState("");
  const [replacingKey, setReplacingKey] = useState(false);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const [userPacks, setUserPacks] = useState<PresetSummary[]>([]);
  const [selectedPack, setSelectedPack] = useState("");
  const [versions, setVersions] = useState<UserPackVersion[]>([]);
  const [versionsBusy, setVersionsBusy] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [versionMessage, setVersionMessage] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<UserPackVersion | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [rollbackDiff, setRollbackDiff] = useState<UserPackDiff | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const loadTrustedKeys = async () => {
    try {
      setKeysError(null);
      setTrustedKeys((await bridge.listTrustedKeys()) ?? []);
    } catch (cause) {
      setKeysError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const loadVersions = async (packID: string) => {
    if (packID === "") {
      setVersions([]);
      return;
    }
    setVersionsBusy(true);
    setVersionsError(null);
    try {
      setVersions((await bridge.listUserPackVersions(packID)) ?? []);
    } catch (cause) {
      setVersionsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setVersionsBusy(false);
    }
  };

  const loadUserPacks = async () => {
    try {
      const all = await bridge.listPresets();
      const user = (all ?? []).filter((preset) => !preset.id.startsWith("builtin."));
      setUserPacks(user);
      setSelectedPack((previous) =>
        previous !== "" && user.some((preset) => preset.id === previous)
          ? previous
          : user[0]?.id ?? "",
      );
    } catch (cause) {
      setVersionsError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  useEffect(() => {
    void loadTrustedKeys();
    void loadUserPacks();
  }, []);

  useEffect(() => {
    void loadVersions(selectedPack);
  }, [selectedPack]);

  useEffect(() => {
    const current = versions.find((version) => version.current);
    if (!rollbackTarget || selectedPack === "" || !current) {
      setRollbackDiff(null);
      setDiffError(null);
      setDiffBusy(false);
      return;
    }
    let cancelled = false;
    setDiffBusy(true);
    setDiffError(null);
    void bridge
      .diffUserPackVersions(selectedPack, current.version, rollbackTarget.version)
      .then((diff) => {
        if (!cancelled) {
          setRollbackDiff(diff);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          setRollbackDiff(null);
          setDiffError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDiffBusy(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [rollbackTarget, selectedPack, versions]);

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

  const replaceKey = async () => {
    if (
      !keyToReplace ||
      replacePublisher.trim() === "" ||
      replacePublicKeyPath.trim() === ""
    ) {
      return;
    }
    setReplacingKey(true);
    setReplaceError(null);
    setKeyNotice(null);
    try {
      await bridge.replaceTrustedKey(
        keyToReplace.keyId,
        replacePublisher.trim(),
        replacePublicKeyPath.trim(),
      );
      setKeyNotice(`Replaced trusted key ${keyToReplace.keyId}.`);
      setKeyToReplace(null);
      await loadTrustedKeys();
      if (path.trim() !== "") {
        await previewPack();
      }
    } catch (cause) {
      setReplaceError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReplacingKey(false);
    }
  };

  const removeKey = async () => {
    if (!keyToRemove) {
      return;
    }
    setRemovingKey(true);
    setTrustError(null);
    setKeyNotice(null);
    try {
      await bridge.removeTrustedKey(keyToRemove.keyId);
      setKeyNotice(`Removed trusted key ${keyToRemove.keyId}.`);
      setKeyToRemove(null);
      await loadTrustedKeys();
      if (path.trim() !== "") {
        await previewPack();
      }
    } catch (cause) {
      setTrustError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRemovingKey(false);
    }
  };

  const pinPack = async (pinned: boolean) => {
    if (selectedPack === "") {
      return;
    }
    setPinBusy(true);
    setVersionsError(null);
    setVersionMessage(null);
    try {
      await bridge.setUserPackPinned(selectedPack, pinned);
      setVersionMessage(pinned ? "Pack pinned against updates and rollback." : "Pack unpinned.");
      await loadVersions(selectedPack);
    } catch (cause) {
      setVersionsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPinBusy(false);
    }
  };

  const rollbackPack = async () => {
    if (!rollbackTarget || selectedPack === "") {
      return;
    }
    setRollingBack(true);
    setVersionsError(null);
    setVersionMessage(null);
    try {
      await bridge.rollbackUserPack(selectedPack, rollbackTarget.version);
      setVersionMessage(`Rolled back ${selectedPack} to version ${rollbackTarget.version}.`);
      setRollbackTarget(null);
      await loadVersions(selectedPack);
      await loadUserPacks();
      await onImported?.();
    } catch (cause) {
      setVersionsError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRollingBack(false);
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
      await loadUserPacks();
      await onImported?.();
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setImporting(false);
    }
  };

  const currentVersion = versions.find((version) => version.current);
  const selectedPackInfo = userPacks.find((preset) => preset.id === selectedPack);

  return (
    <div className="community-page">
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("community.kicker.packs")}</p>
            <h3>{t("community.importPack")}</h3>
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
            <div className="input-with-browse">
              <Input
                id="community-preset-path"
                value={path}
                disabled={previewBusy || importing}
                placeholder="D:\\packs\\community\\preset.json"
                onChange={(event) => setPath(event.target.value)}
              />
              <Button
                disabled={previewBusy || importing}
                onClick={() => {
                  void bridge
                    .pickFile("Choose Regelwerk preset file", "JSON files (*.json)", "*.json")
                    .then((picked) => {
                      if (picked) {
                        setPath(picked);
                      }
                    });
                }}
              >
                Browse…
              </Button>
            </div>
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
            <p className="eyebrow">{t("community.kicker.trust")}</p>
            <h3>{t("community.trustedPublishers")}</h3>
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
                  <th>Action</th>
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
                    <td>
                      <div className="settings-scope__actions">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={removingKey || replacingKey}
                          onClick={() => {
                            setKeyToReplace(key);
                            setReplacePublisher(key.publisher);
                            setReplacePublicKeyPath("");
                            setReplaceError(null);
                          }}
                        >
                          Replace
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={removingKey || replacingKey}
                          onClick={() => setKeyToRemove(key)}
                        >
                          Remove
                        </Button>
                      </div>
                    </td>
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
            <div className="input-with-browse">
              <Input
                id="community-key-file"
                value={publicKeyPath}
                disabled={trusting}
                placeholder="D:\\packs\\publisher.pub"
                onChange={(event) => setPublicKeyPath(event.target.value)}
              />
              <Button
                disabled={trusting}
                onClick={() => {
                  void bridge
                    .pickFile("Choose Ed25519 public key file", "Public key files (*.pub;*.txt)", "*.pub;*.txt")
                    .then((picked) => {
                      if (picked) {
                        setPublicKeyPath(picked);
                      }
                    });
                }}
              >
                Browse…
              </Button>
            </div>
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
        {keyNotice ? (
          <Alert
            tone="success"
            title={keyNotice.startsWith("Replaced") ? "Trusted key replaced" : "Trusted key removed"}
          >
            {keyNotice} Existing signed packs using this key will now show as unverified.
          </Alert>
        ) : null}
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t("community.kicker.history")}</p>
            <h3>{t("community.packVersions")}</h3>
          </div>
          {selectedPackInfo ? (
            <Badge tone={currentVersion?.pinned ? "warning" : "neutral"}>
              {currentVersion?.pinned ? "Pinned" : "Unpinned"}
            </Badge>
          ) : null}
        </div>
        <p className="muted panel-intro">
          Imported packs retain previous versions locally. Pinning blocks updates and rollback.
          Rolling back reloads the live policy and makes existing plans stale.
        </p>
        {userPacks.length === 0 ? (
          <p className="muted">No imported user packs yet.</p>
        ) : (
          <>
            <div className="settings-scope">
              <Field label="User pack" htmlFor="community-version-pack">
                <Select
                  id="community-version-pack"
                  value={selectedPack}
                  disabled={versionsBusy || rollingBack}
                  options={userPacks.map((preset) => ({
                    value: preset.id,
                    label: `${preset.name} (${preset.id})`,
                  }))}
                  onChange={(event) => setSelectedPack(event.target.value)}
                />
              </Field>
              <div className="settings-scope__actions">
                <Button
                  variant="primary"
                  loading={pinBusy}
                  disabled={!currentVersion || pinBusy || rollingBack}
                  onClick={() => void pinPack(!currentVersion?.pinned)}
                >
                  {currentVersion?.pinned ? "Unpin pack" : "Pin pack"}
                </Button>
              </div>
            </div>
            {versionsError ? (
              <Alert tone="danger" title="User pack versions failed">
                {versionsError}
              </Alert>
            ) : null}
            {versionMessage ? (
              <Alert tone="success" title="User pack updated">
                {versionMessage}
              </Alert>
            ) : null}
            {versionsBusy ? (
              <p className="muted">Loading versions…</p>
            ) : (
              <ScrollBox maxHeight={260} className="data-table-wrap" ariaLabel="User pack versions">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Version</th>
                      <th>Status</th>
                      <th>Rules</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {versions.map((version) => (
                      <tr key={version.version}>
                        <td className="mono">{version.version}</td>
                        <td>
                          <Badge tone={version.current ? "success" : "neutral"}>
                            {version.current ? "Current" : "History"}
                          </Badge>
                        </td>
                        <td>{version.ruleCount}</td>
                        <td>
                          {version.current ? (
                            <span className="muted">Active</span>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={version.pinned || rollingBack}
                              onClick={() => setRollbackTarget(version)}
                            >
                              Roll back
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollBox>
            )}
          </>
        )}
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

      <Dialog
        open={rollbackTarget !== null}
        onOpenChange={(open) => {
          if (!open && !rollingBack) {
            setRollbackTarget(null);
          }
        }}
        title="Roll back user pack"
        description="This changes the active rule policy. Existing plans become stale."
        footer={
          <>
            <Button disabled={rollingBack} onClick={() => setRollbackTarget(null)}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={rollingBack}
              disabled={rollingBack || diffBusy}
              onClick={() => void rollbackPack()}
            >
              Roll back
            </Button>
          </>
        }
      >
        <p>
          Roll back <span className="mono">{selectedPack}</span> to version{" "}
          <span className="mono">{rollbackTarget?.version}</span>?
        </p>
        <p className="muted">
          The current version is kept in history, so this can be reversed from the version list.
          Imported rules that are enabled through local overrides remain subject to the new
          version's rule IDs.
        </p>
        {diffBusy ? <p className="muted">Comparing versions…</p> : null}
        {diffError ? (
          <Alert tone="danger" title="Version diff failed">
            {diffError}
          </Alert>
        ) : null}
        {rollbackDiff ? (
          <div className="pack-diff">
            <h4>Changes from {rollbackDiff.fromVersion} to {rollbackDiff.toVersion}</h4>
            {rollbackDiff.packChanges?.length ? (
              <ul className="pack-diff__list">
                {rollbackDiff.packChanges.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            ) : null}
            {rollbackDiff.added?.length ? (
              <>
                <h4>Added rules</h4>
                <ul className="pack-diff__list">
                  {rollbackDiff.added.map((rule) => (
                    <li key={rule.ruleId}>
                      <span className="mono">{rule.ruleId}</span> · {rule.name} ({rule.risk})
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {rollbackDiff.removed?.length ? (
              <>
                <h4>Removed rules</h4>
                <ul className="pack-diff__list">
                  {rollbackDiff.removed.map((rule) => (
                    <li key={rule.ruleId}>
                      <span className="mono">{rule.ruleId}</span> · {rule.name} ({rule.risk})
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {rollbackDiff.changed?.length ? (
              <>
                <h4>Changed rules</h4>
                <ul className="pack-diff__list">
                  {rollbackDiff.changed.map((rule) => (
                    <li key={rule.ruleId}>
                      <span className="mono">{rule.ruleId}</span> · {rule.name}
                      <ul className="pack-diff__changes">
                        {(rule.changes ?? []).map((change) => (
                          <li key={change}>{change}</li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {!rollbackDiff.packChanges?.length &&
            !rollbackDiff.added?.length &&
            !rollbackDiff.removed?.length &&
            !rollbackDiff.changed?.length ? (
              <p className="muted">No rule or pack fields changed.</p>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={keyToReplace !== null}
        onOpenChange={(open) => {
          if (!open && !replacingKey) {
            setKeyToReplace(null);
          }
        }}
        title="Replace trusted publisher key"
        description="Existing signatures using the old key material become unverifiable."
        footer={
          <>
            <Button disabled={replacingKey} onClick={() => setKeyToReplace(null)}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={replacingKey}
              disabled={
                replacingKey ||
                replacePublisher.trim() === "" ||
                replacePublicKeyPath.trim() === ""
              }
              onClick={() => void replaceKey()}
            >
              Replace key
            </Button>
          </>
        }
      >
        <p>
          Replace key <span className="mono">{keyToReplace?.keyId}</span> with a new Ed25519 public
          key. The key ID stays the same.
        </p>
        <div className="settings-scope">
          <Field label="Publisher" htmlFor="community-replace-publisher">
            <Input
              id="community-replace-publisher"
              value={replacePublisher}
              disabled={replacingKey}
              onChange={(event) => setReplacePublisher(event.target.value)}
            />
          </Field>
          <Field
            label="New public key file"
            htmlFor="community-replace-key-file"
            hint="A base64-encoded 32-byte Ed25519 public key."
          >
            <Input
              id="community-replace-key-file"
              value={replacePublicKeyPath}
              disabled={replacingKey}
              placeholder="D:\\packs\\publisher-new.pub"
              onChange={(event) => setReplacePublicKeyPath(event.target.value)}
            />
          </Field>
        </div>
        {replaceError ? (
          <Alert tone="danger" title="Key replacement failed">
            {replaceError}
          </Alert>
        ) : null}
        <p className="muted">
          The replacement is atomic: the old material is overwritten under the same key ID. Re-import
          or re-preview signed packs after rotating.
        </p>
      </Dialog>

      <Dialog
        open={keyToRemove !== null}
        onOpenChange={(open) => {
          if (!open && !removingKey) {
            setKeyToRemove(null);
          }
        }}
        title="Remove trusted publisher"
        description="Existing signatures using this key will become unverifiable."
        footer={
          <>
            <Button disabled={removingKey} onClick={() => setKeyToRemove(null)}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={removingKey}
              disabled={removingKey}
              onClick={() => void removeKey()}
            >
              Remove key
            </Button>
          </>
        }
      >
        <p>
          Remove trusted key <span className="mono">{keyToRemove?.keyId}</span> published by{" "}
          {keyToRemove?.publisher}?
        </p>
        <p className="muted">
          The key material is deleted locally. Signed packs that depend on it will not verify until
          the key is trusted again. This does not delete or change any installed pack.
        </p>
      </Dialog>
    </div>
  );
}
