import {
  Alert,
  Badge,
  Button,
  Checkbox,
  type BadgeTone,
} from "../../components/ui";
import { Risk, type PolicySettings, type PresetSummary } from "../../lib/bridge";
import { titleCase } from "../../lib/format";

type Props = {
  presets: PresetSummary[];
  policy: PolicySettings | null;
  busy?: boolean;
  error?: string | null;
  onRuleToggle: (presetID: string, ruleID: string, enabled: boolean) => void | Promise<void>;
  onResetRules: () => void | Promise<void>;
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

export default function RulesPage({
  presets,
  policy,
  busy = false,
  error = null,
  onRuleToggle,
  onResetRules,
}: Props) {
  const rules = policy?.rules ?? [];

  return (
    <>
      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Rule-set layer</p>
            <h3>Built-in Regelwerk presets</h3>
          </div>
          <span className="pill">{presets.length} packs</span>
        </div>
        <p className="muted panel-intro">
          Presets are versioned, declarative JSON files. Built-in packs use the same schema that
          community packs will use. Rules cannot contain scripts or commands.
        </p>
        <div className="preset-grid">
          {presets.map((preset) => (
            <article className="preset-card" key={preset.id}>
              <div className="preset-card-head">
                <span className="preset-id">{preset.id}</span>
                <span className="pill">v{preset.version}</span>
              </div>
              <h4>{preset.name}</h4>
              <p>{preset.description}</p>
              <div className="preset-card-foot">
                <span className="muted">{preset.ruleCount} rules</span>
                <span className="pill pill-accent">built-in</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Local policy</p>
            <h3>Rule overrides</h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || !policy || policy.ruleOverrideCount === 0}
            onClick={() => void onResetRules()}
          >
            Reset overrides
          </Button>
        </div>
        <p className="muted panel-intro">
          Enable or disable individual rules. Changes are stored locally and apply to future scans;
          they never grant permission to execute a plan.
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
              return (
                <div className="policy-group" key={preset.id}>
                  <div className="policy-group__head">
                    <span className="preset-id">{preset.id}</span>
                    <span className="muted">
                      {enabledCount}/{presetRules.length} enabled
                    </span>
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
                          label={rule.ruleName}
                          description={rule.description}
                        />
                        <div className="policy-rule__meta">
                          <Badge tone={riskTone(rule.risk)}>{titleCase(rule.risk)}</Badge>
                          {rule.risk !== rule.defaultRisk ? (
                            <span className="muted">
                              raised from {titleCase(rule.defaultRisk)}
                            </span>
                          ) : null}
                          {!rule.defaultEnabled ? (
                            <span className="muted">off by default</span>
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
    </>
  );
}
