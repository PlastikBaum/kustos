import { useEffect, useState } from "react";
import {
  translatePresetDesc,
  translatePresetName,
  translateRisk,
  translateRuleDesc,
  translateRuleName,
  useI18n,
} from "../../lib/i18n";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Select,
  Textarea,
  type BadgeTone,
} from "../../components/ui";
import {
  bridge,
  Risk,
  Scope,
  type CustomRuleInput,
  type CustomRuleTestResult,
  type PolicySettings,
  type PresetSummary,
} from "../../lib/bridge";
import { formatBytes, titleCase } from "../../lib/format";
import CommunityPage from "../community/CommunityPage";

type Props = {
  presets: PresetSummary[];
  policy: PolicySettings | null;
  busy?: boolean;
  error?: string | null;
  onRuleToggle: (presetID: string, ruleID: string, enabled: boolean) => void | Promise<void>;
  onRuleRisk: (presetID: string, ruleID: string, risk: Risk) => void | Promise<void>;
  onPackToggle: (presetID: string, enabled: boolean) => void | Promise<void>;
  onResetRules: () => void | Promise<void>;
  onPresetImported?: () => void | Promise<void>;
};

const RISK_ORDER: Risk[] = [
  Risk.RiskSafe,
  Risk.RiskCaution,
  Risk.RiskDangerous,
  Risk.RiskProtected,
];

function riskOptions(defaultRisk: Risk) {
  const start = RISK_ORDER.indexOf(defaultRisk);
  return RISK_ORDER.slice(start < 0 ? 0 : start).map((risk) => ({
    value: risk,
    label: titleCase(risk),
  }));
}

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

type CustomRuleFormState = {
  id: string;
  name: string;
  description: string;
  scope: Scope;
  pathsText: string;
  excludeText: string;
  minAge: string;
  extensionsText: string;
  appClosedText: string;
  risk: Risk;
  enabled: boolean;
};

function emptyForm(): CustomRuleFormState {
  return {
    id: "",
    name: "",
    description: "",
    scope: Scope.ScopeFile,
    pathsText: "",
    excludeText: "",
    minAge: "",
    extensionsText: "",
    appClosedText: "",
    risk: Risk.RiskCaution,
    enabled: true,
  };
}

function formFromRule(rule: CustomRuleInput): CustomRuleFormState {
  return {
    id: rule.id,
    name: rule.name,
    description: rule.description ?? "",
    scope: rule.scope,
    pathsText: (rule.paths ?? []).join("\n"),
    excludeText: (rule.exclude ?? []).join("\n"),
    minAge: rule.minAge ?? "",
    extensionsText: (rule.extensions ?? []).join(", "),
    appClosedText: (rule.appClosed ?? []).join(", "),
    risk: rule.risk,
    enabled: rule.enabled,
  };
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitTokens(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function RulesPage({
  presets,
  policy,
  busy = false,
  error = null,
  onRuleToggle,
  onRuleRisk,
  onPackToggle,
  onResetRules,
  onPresetImported,
}: Props) {
  const { locale, t } = useI18n();
  const localizedRiskOptions = (defaultRisk: Risk) =>
    riskOptions(defaultRisk).map((opt) => ({
      ...opt,
      label: translateRisk(locale, opt.value),
    }));
  const [subTab, setSubTab] = useState<"rules" | "custom" | "packs">("rules");
  const [presetsModalOpen, setPresetsModalOpen] = useState(false);
  const [customRules, setCustomRules] = useState<CustomRuleInput[]>([]);
  const [customBusy, setCustomBusy] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<CustomRuleFormState>(() => emptyForm());
  const [touchedFields, setTouchedFields] = useState<Set<string>>(new Set());
  const [autoTags, setAutoTags] = useState<Set<string>>(new Set());
  const [autoNotes, setAutoNotes] = useState<string[]>([]);
  const [rawJson, setRawJson] = useState<string>("");
  const [showRawJson, setShowRawJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [testingRule, setTestingRule] = useState(false);
  const [testResult, setTestResult] = useState<CustomRuleTestResult | null>(null);

  const markEdited = (field: string) => {
    setTouchedFields((prev) => {
      const next = new Set(prev);
      next.add(field);
      return next;
    });
    setAutoTags((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  };

  const rules = policy?.rules ?? [];

  const loadCustomRules = async () => {
    try {
      setCustomRules((await bridge.listCustomRules()) ?? []);
    } catch {
      // Ignore if running in a test mock without custom rules.
    }
  };

  useEffect(() => {
    if (subTab === "custom") {
      void loadCustomRules();
    }
  }, [subTab, policy?.version]);

  useEffect(() => {
    const onRulesCmd = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          action: string;
          value?: string;
          reply?: (msg: string, ok?: boolean) => void;
        }>
      ).detail;
      if (!detail) {
        return;
      }
      const reply = detail.reply ?? (() => {});
      if (detail.action === "tab") {
        const target = (detail.value ?? "rules").trim().toLowerCase();
        if (target === "rules" || target === "builtin" || target === "all") {
          setSubTab("rules");
          reply("Opened Regelwerk built-in & active rules.", true);
        } else if (target === "custom") {
          setSubTab("custom");
          reply("Opened Regelwerk custom rules.", true);
        } else if (target === "packs" || target === "community" || target === "trust") {
          setSubTab("packs");
          reply("Opened Regelwerk user packs & trust.", true);
        } else {
          reply("Expected tab: builtin, custom, or packs.", false);
        }
      } else if (detail.action === "new") {
        setSubTab("custom");
        openNewRule();
        reply("Opened New Custom Rule editor.", true);
      } else if (detail.action === "new-for-path" && detail.value) {
        const folderPath = detail.value;
        setSubTab("custom");
        setCustomError(null);
        setTestResult(null);
        setForm({ ...emptyForm(), pathsText: folderPath });
        setTouchedFields(new Set());
        setAutoTags(new Set());
        setAutoNotes([]);
        setRawJson("");
        setShowRawJson(false);
        setEditorOpen(true);
        void bridge
          .generateCustomRuleDraft({
            id: "",
            name: "",
            description: "",
            category: "",
            scope: "" as Scope,
            paths: [folderPath],
            exclude: [],
            minAge: "",
            minSize: 0,
            extensions: [],
            risk: "" as Risk,
            appClosed: [],
            elevation: false,
            enabled: true,
          })
          .then((draft) => {
            setForm(formFromRule(draft.rule));
            setAutoTags(new Set(draft.autoTags ?? []));
            setAutoNotes(draft.notes ?? []);
            setRawJson(draft.rawJson ?? "");
          })
          .catch(() => {});
        reply(`Opened New Custom Rule for ${folderPath}.`, true);
      } else if (detail.action === "new-for-file" && detail.value) {
        let folderPath = detail.value;
        let ext = "";
        try {
          const parsed = JSON.parse(detail.value) as { folder?: string; ext?: string };
          folderPath = parsed.folder ?? folderPath;
          ext = parsed.ext ?? "";
        } catch {
          // fallback to plain path
        }
        const extList = ext && ext !== "(no extension)" ? [ext] : [];
        setSubTab("custom");
        setCustomError(null);
        setTestResult(null);
        setForm({
          ...emptyForm(),
          scope: Scope.ScopeFile,
          pathsText: folderPath,
          extensionsText: extList.join(", "),
        });
        setTouchedFields(new Set(extList.length > 0 ? ["extensions", "scope"] : []));
        setAutoTags(new Set());
        setAutoNotes([]);
        setRawJson("");
        setShowRawJson(false);
        setEditorOpen(true);
        void bridge
          .generateCustomRuleDraft({
            id: "",
            name: "",
            description: "",
            category: "",
            scope: Scope.ScopeFile,
            paths: [folderPath],
            exclude: [],
            minAge: "",
            minSize: 0,
            extensions: extList,
            risk: "" as Risk,
            appClosed: [],
            elevation: false,
            enabled: true,
          })
          .then((draft) => {
            setForm(formFromRule(draft.rule));
            setAutoTags(new Set(draft.autoTags ?? []));
            setAutoNotes(draft.notes ?? []);
            setRawJson(draft.rawJson ?? "");
          })
          .catch(() => {});
        reply(`Opened New Custom Rule for ${folderPath}${ext ? ` (${ext})` : ""}.`, true);
      }
    };

    window.addEventListener("kustos:rules-cmd", onRulesCmd);
    return () => window.removeEventListener("kustos:rules-cmd", onRulesCmd);
  }, []);

  const openNewRule = () => {
    setCustomError(null);
    setTestResult(null);
    setForm(emptyForm());
    setTouchedFields(new Set());
    setAutoTags(new Set());
    setAutoNotes([]);
    setRawJson("");
    setShowRawJson(false);
    setEditorOpen(true);
  };

  const openEditRule = (rule: CustomRuleInput) => {
    setCustomError(null);
    setTestResult(null);
    setForm(formFromRule(rule));
    const existingAuto = new Set(rule.autoTags ?? []);
    const allFields = ["name", "description", "scope", "risk", "paths", "minAge", "extensions"];
    setTouchedFields(new Set(allFields.filter((f) => !existingAuto.has(f))));
    setAutoTags(existingAuto);
    setAutoNotes([]);
    setRawJson("");
    setShowRawJson(false);
    setEditorOpen(true);
  };

  const autoFillRule = async () => {
    setCustomError(null);
    setGenerating(true);
    try {
      const inferableFields = ["name", "description", "scope", "risk", "minAge", "extensions"];
      const allManuallyLocked = inferableFields.every((f) => touchedFields.has(f));
      const keepField = (field: string) => !allManuallyLocked && touchedFields.has(field);

      const draft = await bridge.generateCustomRuleDraft({
        id: form.id,
        name: keepField("name") ? form.name.trim() : "",
        description: keepField("description") ? form.description.trim() : "",
        category: "",
        scope: (keepField("scope") ? form.scope : "") as Scope,
        paths: splitLines(form.pathsText),
        exclude: splitLines(form.excludeText),
        minAge: keepField("minAge") ? form.minAge.trim() : "",
        minSize: 0,
        extensions: keepField("extensions") ? splitTokens(form.extensionsText) : [],
        risk: (keepField("risk") ? form.risk : "") as Risk,
        appClosed: splitTokens(form.appClosedText),
        elevation: false,
        enabled: form.enabled,
      });
      setForm(formFromRule(draft.rule));
      if (allManuallyLocked) {
        setTouchedFields(new Set());
      }
      setAutoTags(new Set(draft.autoTags ?? []));
      setAutoNotes(draft.notes ?? []);
      setRawJson(draft.rawJson ?? "");
    } catch (cause) {
      setCustomError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setGenerating(false);
    }
  };

  const runTestRule = async () => {
    setCustomError(null);
    setTestResult(null);
    setTestingRule(true);
    try {
      const res = await bridge.testCustomRule({
        id: form.id,
        name: form.name.trim() || "Draft rule",
        description: form.description.trim(),
        category: "custom",
        scope: form.scope,
        paths: splitLines(form.pathsText),
        exclude: splitLines(form.excludeText),
        minAge: form.minAge.trim(),
        minSize: 0,
        extensions: splitTokens(form.extensionsText),
        risk: form.risk,
        appClosed: splitTokens(form.appClosedText),
        elevation: false,
        enabled: form.enabled,
      });
      setTestResult(res);
    } catch (cause) {
      setCustomError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTestingRule(false);
    }
  };

  const saveRule = async () => {
    setCustomError(null);
    setCustomBusy(true);
    try {
      await bridge.saveCustomRule({
        id: form.id,
        name: form.name.trim(),
        description: form.description.trim(),
        category: "custom",
        scope: form.scope,
        paths: splitLines(form.pathsText),
        exclude: splitLines(form.excludeText),
        minAge: form.minAge.trim(),
        minSize: 0,
        extensions: splitTokens(form.extensionsText),
        risk: form.risk,
        appClosed: splitTokens(form.appClosedText),
        elevation: false,
        enabled: form.enabled,
        autoTags: Array.from(autoTags),
      });
      setEditorOpen(false);
      await loadCustomRules();
      await onPresetImported?.();
    } catch (cause) {
      setCustomError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCustomBusy(false);
    }
  };

  const deleteRule = async (ruleID: string) => {
    setCustomError(null);
    setCustomBusy(true);
    try {
      await bridge.deleteCustomRule(ruleID);
      await loadCustomRules();
      await onPresetImported?.();
    } catch (cause) {
      setCustomError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCustomBusy(false);
    }
  };

  return (
    <>
      <div className="subtabs" role="tablist" aria-label="Regelwerk sections">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "rules"}
          className={`subtab${subTab === "rules" ? " is-active" : ""}`}
          onClick={() => setSubTab("rules")}
        >
          {t("rules.tab.builtin")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "custom"}
          className={`subtab${subTab === "custom" ? " is-active" : ""}`}
          onClick={() => setSubTab("custom")}
        >
          {t("rules.tab.custom")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "packs"}
          className={`subtab${subTab === "packs" ? " is-active" : ""}`}
          onClick={() => setSubTab("packs")}
        >
          {t("rules.tab.packs")}
        </button>
      </div>

      {subTab === "packs" ? (
        <CommunityPage onImported={onPresetImported} />
      ) : subTab === "custom" ? (
        <section className="section">
          <div className="panel-head">
            <div>
              <h3>{t("rules.tab.custom")}</h3>
            </div>
            <Button variant="primary" size="sm" onClick={openNewRule}>
              {t("rules.newRule")}
            </Button>
          </div>
          <p className="muted panel-intro">
            {t("rules.customIntro")}
          </p>

          {customError && !editorOpen ? (
            <Alert tone="danger" title="Custom rule action failed">
              {customError}
            </Alert>
          ) : null}

          {customRules.length === 0 ? (
            <p className="muted">
              {t("rules.customEmpty")}
            </p>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("rules.col.rule")}</th>
                    <th>{t("rules.col.scope")}</th>
                    <th>{t("rules.col.paths")}</th>
                    <th>{t("rules.col.conditions")}</th>
                    <th>{t("rules.col.risk")}</th>
                    <th>{t("rules.col.state")}</th>
                    <th>{t("rules.col.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {customRules.map((rule) => {
                    const conds: string[] = [];
                    if (rule.minAge) conds.push(`age ≥ ${rule.minAge}`);
                    if (rule.extensions?.length) conds.push(rule.extensions.join(", "));
                    return (
                      <tr key={rule.id}>
                        <td>
                          <strong>{rule.name}</strong>
                          <div className="mono muted" style={{ fontSize: "0.78rem" }}>
                            {rule.id}
                          </div>
                          {rule.autoTags?.length ? (
                            <div className="auto-gen-inline" title="Fields filled automatically by the Rule Generator Helper">
                              <span className="muted">Auto-generated:</span>
                              {rule.autoTags.map((tag) => (
                                <span key={tag} className="pill pill-accent">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </td>
                        <td>{titleCase(rule.scope)}</td>
                        <td className="mono">{(rule.paths ?? []).join("; ")}</td>
                        <td className="muted">{conds.join(" · ") || "—"}</td>
                        <td>
                          <Badge tone={riskTone(rule.risk)}>{titleCase(rule.risk)}</Badge>
                        </td>
                        <td>
                          <span className="pill">{rule.enabled ? "Enabled" : "Disabled"}</span>
                        </td>
                        <td>
                          <div className="settings-scope__actions">
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={customBusy}
                              onClick={() => openEditRule(rule)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={customBusy}
                              onClick={() => void deleteRule(rule.id)}
                            >
                              Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Dialog
            open={editorOpen}
            onOpenChange={(open) => {
              if (!open && !customBusy) {
                setEditorOpen(false);
              }
            }}
            title={form.id ? "Edit custom rule" : "New custom rule"}
            description="Declarative rules never run scripts and always respect protected paths."
            footer={
              <>
                <Button disabled={customBusy} onClick={() => setEditorOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={customBusy}
                  disabled={
                    customBusy ||
                    form.name.trim() === "" ||
                    splitLines(form.pathsText).length === 0
                  }
                  onClick={() => void saveRule()}
                >
                  Save rule
                </Button>
              </>
            }
          >
            {customError ? (
              <Alert tone="danger" title="Could not save rule">
                {customError}
              </Alert>
            ) : null}

            <Field
              label={autoTags.has("name") ? `${t("rules.field.name")} (auto)` : t("rules.field.name")}
              htmlFor="custom-rule-name"
              required
            >
              <Input
                id="custom-rule-name"
                data-cmd-field="rule-name"
                value={form.name}
                placeholder="Old project logs"
                onChange={(event) => {
                  markEdited("name");
                  setForm((prev) => ({ ...prev, name: event.target.value }));
                }}
              />
            </Field>

            <Field
              label={autoTags.has("description") ? `${t("rules.field.desc")} (auto)` : t("rules.field.desc")}
              htmlFor="custom-rule-desc"
            >
              <Input
                id="custom-rule-desc"
                value={form.description}
                placeholder="Clean old .log files from D:\Projects\logs"
                onChange={(event) => {
                  markEdited("description");
                  setForm((prev) => ({ ...prev, description: event.target.value }));
                }}
              />
            </Field>

            <Field
              label={autoTags.has("paths") ? `${t("rules.field.paths")} (%VAR%)` : t("rules.field.paths")}
              htmlFor="custom-rule-paths"
              hint="One folder or %VAR% pattern per line. Enter a path and click Auto-fill rule to generate defaults."
              required
            >
              <Textarea
                id="custom-rule-paths"
                data-cmd-field="rule-paths"
                value={form.pathsText}
                placeholder={"D:\\Projects\\logs\n%LOCALAPPDATA%\\MyApp\\Cache"}
                onChange={(event) => {
                  markEdited("paths");
                  setForm((prev) => ({ ...prev, pathsText: event.target.value }));
                }}
              />
            </Field>
            <div className="settings-scope__actions">
              <Button
                size="sm"
                disabled={customBusy || generating}
                onClick={() => {
                  void bridge.pickDirectory("Choose target folder for custom rule").then((picked) => {
                    if (!picked) {
                      return;
                    }
                    setForm((prev) => {
                      const existing = splitLines(prev.pathsText);
                      if (existing.some((p) => p.toLowerCase() === picked.toLowerCase())) {
                        return prev;
                      }
                      return {
                        ...prev,
                        pathsText: existing.length > 0 ? `${prev.pathsText.trimEnd()}\n${picked}` : picked,
                      };
                    });
                  });
                }}
              >
                Add folder…
              </Button>
              <Button
                size="sm"
                loading={generating}
                disabled={customBusy || testingRule || splitLines(form.pathsText).length === 0}
                onClick={() => void autoFillRule()}
              >
                Auto-fill rule
              </Button>
              <Button
                variant="ghost"
                size="sm"
                loading={testingRule}
                disabled={customBusy || generating || splitLines(form.pathsText).length === 0}
                onClick={() => void runTestRule()}
              >
                Test rule (read-only)
              </Button>
              {rawJson ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowRawJson((open) => !open)}
                >
                  {showRawJson ? "Hide raw JSON" : "Show raw JSON"}
                </Button>
              ) : null}
            </div>

            {testResult ? (
              <div className="rule-test-result" role="status" aria-live="polite">
                <div className="rule-test-result__head">
                  <strong>
                    Dry-run matched {testResult.matchedCount} item
                    {testResult.matchedCount === 1 ? "" : "s"} ({formatBytes(testResult.matchedBytes)})
                  </strong>
                  <span className="muted">
                    {testResult.durationMs} ms
                    {testResult.truncated ? " · capped preview" : ""}
                  </span>
                </div>
                {(testResult.samplePaths ?? []).length > 0 ? (
                  <ul className="rule-test-result__samples">
                    {(testResult.samplePaths ?? []).map((p) => (
                      <li key={p} className="mono">
                        {p}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">
                    No files matched these paths and conditions right now.
                  </p>
                )}
                {(testResult.warnings ?? []).length > 0 ? (
                  <p className="muted">
                    Warnings: {(testResult.warnings ?? []).join(" · ")}
                  </p>
                ) : null}
              </div>
            ) : null}

            {autoTags.size > 0 || autoNotes.length > 0 ? (
              <div className="auto-gen-note" role="status" aria-label="Auto-generated rule notes">
                <div className="auto-gen-note__head">
                  <strong>Auto-generated fields</strong>
                  <div className="auto-gen-note__tags">
                    {Array.from(autoTags).map((tag) => (
                      <span key={tag} className="pill pill-accent">
                        {tag}
                      </span>
                    ))}
                  </div>
                  {autoTags.size > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setAutoTags(new Set())}
                    >
                      Mark all reviewed
                    </Button>
                  ) : null}
                </div>
                {autoNotes.length > 0 ? (
                  <ul className="auto-gen-note__list">
                    {autoNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                ) : null}
                <p className="muted auto-gen-note__hint">
                  Editing any field clears its auto-generated tag. Review before saving.
                </p>
              </div>
            ) : null}

            {showRawJson && rawJson ? (
              <div className="raw-json-box">
                <div className="raw-json-box__head">
                  <span className="muted">Generated Regelwerk rule JSON</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(rawJson).then(() => {
                        setCopiedJson(true);
                        window.setTimeout(() => setCopiedJson(false), 1500);
                      });
                    }}
                  >
                    {copiedJson ? "Copied" : "Copy JSON"}
                  </Button>
                </div>
                <pre className="raw-json-box__code mono">{rawJson}</pre>
              </div>
            ) : null}

            <div className="custom-rule-grid">
              <Field
                label={autoTags.has("scope") ? `${t("rules.field.scope")} (auto)` : t("rules.field.scope")}
                htmlFor="custom-rule-scope"
              >
                <Select
                  id="custom-rule-scope"
                  value={form.scope}
                  options={[
                    { value: Scope.ScopeFile, label: "Files inside target folders" },
                    { value: Scope.ScopeTree, label: "Whole folder tree" },
                  ]}
                  onChange={(event) => {
                    markEdited("scope");
                    setForm((prev) => ({ ...prev, scope: event.target.value as Scope }));
                  }}
                />
              </Field>
              <Field
                label={autoTags.has("risk") ? `${t("rules.field.risk")} (auto)` : t("rules.field.risk")}
                htmlFor="custom-rule-risk"
              >
                <Select
                  id="custom-rule-risk"
                  value={form.risk}
                  options={[
                    { value: Risk.RiskSafe, label: "Safe" },
                    { value: Risk.RiskCaution, label: "Caution" },
                    { value: Risk.RiskDangerous, label: "Dangerous" },
                  ]}
                  onChange={(event) => {
                    markEdited("risk");
                    setForm((prev) => ({ ...prev, risk: event.target.value as Risk }));
                  }}
                />
              </Field>
              <Field
                label={autoTags.has("minAge") ? `${t("rules.field.minAge")} (auto)` : t("rules.field.minAge")}
                htmlFor="custom-rule-age"
                hint="Optional, e.g. 24h, 7d, 30d"
              >
                <Input
                  id="custom-rule-age"
                  value={form.minAge}
                  placeholder="7d"
                  onChange={(event) => {
                    markEdited("minAge");
                    setForm((prev) => ({ ...prev, minAge: event.target.value }));
                  }}
                />
              </Field>
              <Field
                label={autoTags.has("extensions") ? `${t("rules.field.extensions")} (auto)` : t("rules.field.extensions")}
                htmlFor="custom-rule-ext"
                hint="Optional, e.g. .log, .tmp"
              >
                <Input
                  id="custom-rule-ext"
                  value={form.extensionsText}
                  placeholder=".log, .tmp"
                  onChange={(event) => {
                    markEdited("extensions");
                    setForm((prev) => ({ ...prev, extensionsText: event.target.value }));
                  }}
                />
              </Field>
            </div>

            <Field
              label={t("rules.field.closedApps")}
              htmlFor="custom-rule-apps"
              hint="Optional executable names separated by commas, e.g. Code.exe"
            >
              <Input
                id="custom-rule-apps"
                value={form.appClosedText}
                placeholder="Code.exe"
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, appClosedText: event.target.value }))
                }
              />
            </Field>

            <Checkbox
              checked={form.enabled}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
              label={t("rules.field.enableNow")}
              description="Enabled rules participate in future scans; execution still requires an explicit plan."
            />
          </Dialog>
        </section>
      ) : (
        <>
          <section className="section">
            <div className="panel-head">
              <h3>{t("rules.overrides")}</h3>
              <div className="action-row" style={{ marginTop: 0 }}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setPresetsModalOpen(true)}
                >
                  {t("rules.presets")} ({presets.length})
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || !policy || policy.ruleOverrideCount === 0}
                  onClick={() => void onResetRules()}
                >
                  {t("rules.resetOverrides")}
                </Button>
              </div>
            </div>
            <p className="muted panel-intro">
              {t("rules.overridesIntro")}
            </p>

            {error ? (
              <Alert tone="danger" title="Policy update failed">
                {error}
              </Alert>
            ) : null}

            {!policy ? (
              <p className="muted">Loading local rule policy…</p>
            ) : (
              <div className="policy-groups">
                {presets.map((preset) => {
                  const presetRules = rules.filter((rule) => rule.presetId === preset.id);
                  const enabledCount = presetRules.filter((rule) => rule.enabled).length;
                  const allEnabled = presetRules.length > 0 && enabledCount === presetRules.length;
                  return (
                    <div className="policy-group" key={preset.id}>
                      <div className="policy-group__head">
                        <span className="preset-id">{preset.id}</span>
                        <div className="policy-group__actions">
                          <span className="muted">
                            {t("rules.enabledCount", { enabled: enabledCount, total: presetRules.length })}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy || presetRules.length === 0}
                            title="Enabling all rules includes elevated-risk rules; plan confirmation still applies."
                            onClick={() => void onPackToggle(preset.id, !allEnabled)}
                          >
                            {allEnabled ? t("rules.disableAll") : t("rules.enableAll")}
                          </Button>
                        </div>
                      </div>
                      <div className="policy-rule-list">
                        {presetRules.map((rule) => (
                          <div className="policy-rule" key={`${rule.presetId}/${rule.ruleId}`}>
                            <Checkbox
                              checked={rule.enabled}
                              disabled={busy}
                              onCheckedChange={(checked) =>
                                void onRuleToggle(rule.presetId, rule.ruleId, checked)
                              }
                              label={translateRuleName(locale, rule.ruleId, rule.ruleName)}
                              description={translateRuleDesc(locale, rule.ruleId, rule.description ?? "")}
                            />
                            <div className="policy-rule__meta">
                              <Select
                                aria-label={`${rule.ruleName} risk`}
                                value={rule.risk}
                                disabled={busy}
                                options={localizedRiskOptions(rule.defaultRisk)}
                                onChange={(event) =>
                                  void onRuleRisk(
                                    rule.presetId,
                                    rule.ruleId,
                                    event.target.value as Risk,
                                  )
                                }
                              />
                              {rule.risk !== rule.defaultRisk ? (
                                <span className="muted">
                                  {t("rules.raisedFrom", { risk: translateRisk(locale, rule.defaultRisk) })}
                                </span>
                              ) : null}
                              {!rule.defaultEnabled ? (
                                <span className="muted">{t("rules.offByDefault")}</span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <Dialog
            open={presetsModalOpen}
            onOpenChange={setPresetsModalOpen}
            title={t("rules.presets")}
            description={t("rules.presetsIntro")}
            footer={
              <Button size="sm" onClick={() => setPresetsModalOpen(false)}>
                {t("action.close")}
              </Button>
            }
          >
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("rules.col.preset")}</th>
                    <th>{t("rules.col.packId")}</th>
                    <th>{t("rules.col.version")}</th>
                    <th className="num">{t("rules.col.rules")}</th>
                    <th>{t("rules.col.source")}</th>
                  </tr>
                </thead>
                <tbody>
                  {presets.map((preset) => (
                    <tr key={preset.id}>
                      <td>
                        <strong>{translatePresetName(locale, preset.id, preset.name)}</strong>
                        {preset.description ? (
                          <div className="muted" style={{ fontSize: "0.82rem", marginTop: "2px" }}>
                            {translatePresetDesc(locale, preset.id, preset.description)}
                          </div>
                        ) : null}
                      </td>
                      <td className="mono">{preset.id}</td>
                      <td className="mono">v{preset.version}</td>
                      <td className="num">{preset.ruleCount}</td>
                      <td>
                        <span className="meta-count">
                          {preset.id.startsWith("builtin.") ? t("rules.source.builtin") : t("rules.source.user")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Dialog>
        </>
      )}
    </>
  );
}
