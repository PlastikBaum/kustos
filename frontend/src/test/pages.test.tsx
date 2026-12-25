import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ScanPage from "../features/scan/ScanPage";
import ReviewPage from "../features/review/ReviewPage";
import RulesPage from "../features/rules/RulesPage";
import { bridge, Risk, ScanStatus, type ExecutionProgress } from "../lib/bridge";
import {
  sampleExecutionSummary,
  samplePlan,
  samplePolicySettings,
  samplePresets,
  sampleScanPage,
} from "./mockBridge";

describe("application pages", () => {
  it("starts a scan, selects a candidate and builds a plan", async () => {
    const user = userEvent.setup();
    const startScan = vi.spyOn(bridge, "startScan").mockResolvedValue({
      scanId: "scan_ui",
      status: ScanStatus.ScanStatusRunning,
    });
    const getScanPage = vi.spyOn(bridge, "getScanPage").mockResolvedValue(sampleScanPage());
    const plan = samplePlan();
    const buildPlan = vi.spyOn(bridge, "buildPlan").mockResolvedValue(plan);
    const onPlanBuilt = vi.fn();

    render(<ScanPage presets={samplePresets()} onPlanBuilt={onPlanBuilt} />);
    await user.click(screen.getByRole("button", { name: "Start read-only scan" }));

    const candidateCheckbox = await screen.findByRole("checkbox", { name: /Select/ });
    await user.click(candidateCheckbox);
    await user.click(screen.getByRole("button", { name: "Build plan (1)" }));

    expect(startScan).toHaveBeenCalledWith({ presetIds: ["builtin.core"] });
    expect(getScanPage).toHaveBeenCalledWith({ scanId: "scan_ui", offset: 0, limit: 100 });
    expect(buildPlan).toHaveBeenCalledWith({ scanId: "scan_ui", selected: ["cand_test_1"] });
    expect(onPlanBuilt).toHaveBeenCalledWith(plan);
  });

  it("filters scan result items by search query, risk, rule and size", async () => {
    const user = userEvent.setup();
    const basePage = sampleScanPage();
    const first = basePage.candidates![0];
    const second = {
      ...first,
      id: "cand_test_2",
      path: "C:\\Users\\alice\\AppData\\Local\\npm-cache\\large.tgz",
      risk: Risk.RiskCaution,
      size: 15 * 1024 * 1024,
      ruleIds: ["dev.npm-cache"],
    };
    vi.spyOn(bridge, "getScanPage").mockResolvedValue({
      ...basePage,
      total: 2,
      candidates: [first, second],
      breakdown: {
        byRule: [
          { ruleId: "dev.npm-cache", domain: "developer", candidates: 1, bytes: 15 * 1024 * 1024, risk: Risk.RiskCaution },
          { ruleId: "core.temp", domain: "system", candidates: 1, bytes: 1024, risk: Risk.RiskSafe },
        ],
        riskSafeBytes: 1024,
        riskCautionBytes: 15 * 1024 * 1024,
        riskDangerousBytes: 0,
        riskProtectedBytes: 0,
      },
    });

    render(<ScanPage presets={samplePresets()} initialScanId="scan_ui" onPlanBuilt={vi.fn()} />);
    expect(await screen.findByRole("checkbox", { name: /large\.tgz/ })).toBeTruthy();

    await user.click(screen.getByLabelText("Filter by risk"));
    await user.click(document.querySelector(`[role="option"][data-value="${Risk.RiskSafe}"]`) as HTMLElement);
    expect(screen.getByRole("checkbox", { name: /cache\.bin/ })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /large\.tgz/ })).toBeNull();

    // Clicking a Caution rule in the Breakdown sidebar automatically clears the conflicting Safe risk filter.
    await user.click(screen.getByRole("button", { name: /dev\.npm-cache/ }));
    expect(screen.getByRole("checkbox", { name: /large\.tgz/ })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /cache\.bin/ })).toBeNull();

    await user.click(screen.getByLabelText("Minimum size"));
    await user.click(document.querySelector(`[role="option"][data-value="${100 * 1024 * 1024}"]`) as HTMLElement);
    expect(screen.getByText("No items match these filters.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Remove minimum size filter" }));
    expect(screen.getByRole("checkbox", { name: /large\.tgz/ })).toBeTruthy();

    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]);
    expect(screen.getByRole("checkbox", { name: /cache\.bin/ })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /large\.tgz/ })).toBeTruthy();
  });

  it("confirms the exact phrase and quarantines the plan", async () => {
    const user = userEvent.setup();
    const plan = samplePlan();
    const challenge = "CONFIRM plan_ui abcdef012345";
    const planChallenge = vi.spyOn(bridge, "planChallenge").mockResolvedValue(challenge);
    const confirmPlan = vi.spyOn(bridge, "confirmPlan").mockResolvedValue("tok_test");
    const executePlan = vi.spyOn(bridge, "executePlan").mockResolvedValue(sampleExecutionSummary());
    vi.spyOn(bridge, "onExecutionProgress").mockReturnValue(() => {});
    const onOpenScan = vi.fn();
    const onOpenHistory = vi.fn();

    render(<ReviewPage plan={plan} onOpenScan={onOpenScan} onOpenHistory={onOpenHistory} />);
    await user.click(screen.getByRole("button", { name: "Review confirmation…" }));
    await user.click(screen.getByRole("button", { name: "Request confirmation phrase" }));

    expect(await screen.findByText(challenge)).toBeTruthy();
    const input = screen.getByLabelText("Confirmation phrase");
    await user.type(input, challenge);
    await user.click(screen.getByRole("button", { name: "Confirm plan" }));

    expect(planChallenge).toHaveBeenCalledWith("plan_ui");
    expect(confirmPlan).toHaveBeenCalledWith("plan_ui", challenge);
    expect(screen.getByText("Confirmation token issued")).toBeTruthy();
    expect(screen.getByText("Quarantine strategy")).toBeTruthy();
    expect(onOpenScan).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Quarantine 1 item" }));
    expect(executePlan).toHaveBeenCalledWith("plan_ui", "tok_test");
    expect(await screen.findByText("Quarantine completed")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open execution history" }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it("uses an explicit Recycle Bin action when that strategy is selected", async () => {
    const user = userEvent.setup();
    const plan = samplePlan();
    const challenge = "CONFIRM plan_ui abcdef012345";
    vi.spyOn(bridge, "planChallenge").mockResolvedValue(challenge);
    vi.spyOn(bridge, "confirmPlan").mockResolvedValue("tok_recycle");
    vi.spyOn(bridge, "onExecutionProgress").mockReturnValue(() => {});
    const executePlan = vi
      .spyOn(bridge, "executePlan")
      .mockResolvedValue(sampleExecutionSummary({ strategy: "recycle-bin", recycled: 1, restorable: 0 }));

    render(<ReviewPage plan={plan} executionStrategy="recycle-bin" onOpenScan={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Review confirmation…" }));
    await user.click(screen.getByRole("button", { name: "Request confirmation phrase" }));
    const input = await screen.findByLabelText("Confirmation phrase");
    await user.type(input, challenge);
    await user.click(screen.getByRole("button", { name: "Confirm plan" }));

    expect(screen.getByText("Recycle Bin strategy")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Recycle 1 item" }));
    expect(executePlan).toHaveBeenCalledWith("plan_ui", "tok_recycle");
    expect(await screen.findByText("Recycle completed")).toBeTruthy();
  });

  it("shows quarantine progress while execution is pending", async () => {
    const user = userEvent.setup();
    const plan = samplePlan();
    const challenge = "CONFIRM plan_ui abcdef012345";
    vi.spyOn(bridge, "planChallenge").mockResolvedValue(challenge);
    vi.spyOn(bridge, "confirmPlan").mockResolvedValue("tok_progress");
    let progressHandler: ((progress: ExecutionProgress) => void) | undefined;
    vi.spyOn(bridge, "onExecutionProgress").mockImplementation((handler) => {
      progressHandler = handler;
      return () => {};
    });
    let release: ((value: ReturnType<typeof sampleExecutionSummary>) => void) | undefined;
    const executePlan = vi.spyOn(bridge, "executePlan").mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }) as unknown as ReturnType<typeof bridge.executePlan>,
    );

    render(<ReviewPage plan={plan} onOpenScan={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Review confirmation…" }));
    await user.click(screen.getByRole("button", { name: "Request confirmation phrase" }));
    const input = await screen.findByLabelText("Confirmation phrase");
    await user.type(input, challenge);
    await user.click(screen.getByRole("button", { name: "Confirm plan" }));
    await user.click(screen.getByRole("button", { name: "Quarantine 1 item" }));

    expect(executePlan).toHaveBeenCalledWith("plan_ui", "tok_progress");
    expect(await screen.findByRole("progressbar", { name: "Quarantine progress" })).toBeTruthy();
    expect(screen.getByText(/0 \/ 1 · Starting quarantine/)).toBeTruthy();

    await act(async () => {
      progressHandler?.({ processed: 1, total: 1, current: "C:\\temp\\cache.bin", message: "quarantined" });
    });
    expect(screen.getByText(/1 \/ 1 · Quarantined/)).toBeTruthy();

    await act(async () => {
      release?.(sampleExecutionSummary());
    });
    expect(await screen.findByText("Quarantine completed")).toBeTruthy();
  });

  it("prepares an elevation job after confirming a privileged plan", async () => {
    const user = userEvent.setup();
    const plan = samplePlan({ requiresRoot: true });
    const challenge = "I CONFIRM DANGEROUS plan_ui abcdef012345";
    vi.spyOn(bridge, "planChallenge").mockResolvedValue(challenge);
    vi.spyOn(bridge, "confirmPlan").mockResolvedValue("tok_elev");
    vi.spyOn(bridge, "onExecutionProgress").mockReturnValue(() => {});
    const prepare = vi.spyOn(bridge, "prepareElevationJob").mockResolvedValue("job_ui");
    const launch = vi.spyOn(bridge, "launchElevationJob").mockResolvedValue(undefined);
    const onOpenHistory = vi.fn();

    render(
      <ReviewPage
        plan={plan}
        onOpenScan={vi.fn()}
        elevated={false}
        onOpenHistory={onOpenHistory}
      />,
    );
    expect(await screen.findByText("Elevation required")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Review confirmation…" }));
    await user.click(screen.getByRole("button", { name: "Request confirmation phrase" }));
    const input = await screen.findByLabelText("Confirmation phrase");
    await user.type(input, challenge);
    await user.click(screen.getByRole("button", { name: "Confirm plan" }));
    expect(screen.getByText("Elevation helper")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Run elevated" }));

    expect(prepare).toHaveBeenCalledWith("plan_ui", "tok_elev");
    expect(launch).toHaveBeenCalledWith("job_ui");
    expect(await screen.findByRole("heading", { name: "Elevation requested" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open execution history" }));
    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it("shows an empty review state without a plan", async () => {
    const user = userEvent.setup();
    const onOpenScan = vi.fn();
    render(<ReviewPage plan={null} onOpenScan={onOpenScan} />);
    expect(screen.getByText("No plan is awaiting review.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open scan" }));
    expect(onOpenScan).toHaveBeenCalledTimes(1);
  });

  it("toggles a local rule override and resets overrides", async () => {
    const user = userEvent.setup();
    const onRuleToggle = vi.fn();
    const onRuleRisk = vi.fn();
    const onPackToggle = vi.fn();
    const onResetRules = vi.fn();
    const policy = { ...samplePolicySettings(), ruleOverrideCount: 1 };

    render(
      <RulesPage
        presets={samplePresets()}
        policy={policy}
        onRuleToggle={onRuleToggle}
        onRuleRisk={onRuleRisk}
        onPackToggle={onPackToggle}
        onResetRules={onResetRules}
      />,
    );

    const checkbox = await screen.findByRole("checkbox", { name: /User temporary files/ });
    await user.click(checkbox);
    expect(onRuleToggle).toHaveBeenCalledWith("builtin.core", "core.user-temp", false);

    await user.click(screen.getByLabelText("User temporary files risk"));
    await user.click(document.querySelector(`[role="option"][data-value="${Risk.RiskDangerous}"]`) as HTMLElement);
    expect(onRuleRisk).toHaveBeenCalledWith("builtin.core", "core.user-temp", Risk.RiskDangerous);

    await user.click(screen.getByRole("button", { name: "Disable all" }));
    expect(onPackToggle).toHaveBeenCalledWith("builtin.core", false);

    await user.click(screen.getByRole("button", { name: "Reset overrides" }));
    expect(onResetRules).toHaveBeenCalledTimes(1);
  });
});
