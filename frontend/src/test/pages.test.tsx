import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ScanPage from "../features/scan/ScanPage";
import ReviewPage from "../features/review/ReviewPage";
import RulesPage from "../features/rules/RulesPage";
import { bridge, Risk, ScanStatus } from "../lib/bridge";
import {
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
    expect(getScanPage).toHaveBeenCalledWith({ scanId: "scan_ui", offset: 0, limit: 20 });
    expect(buildPlan).toHaveBeenCalledWith({ scanId: "scan_ui", selected: ["cand_test_1"] });
    expect(onPlanBuilt).toHaveBeenCalledWith(plan);
  });

  it("requests a challenge and confirms the exact phrase", async () => {
    const user = userEvent.setup();
    const plan = samplePlan();
    const challenge = "CONFIRM plan_ui abcdef012345";
    const planChallenge = vi.spyOn(bridge, "planChallenge").mockResolvedValue(challenge);
    const confirmPlan = vi.spyOn(bridge, "confirmPlan").mockResolvedValue("tok_test");
    const onOpenScan = vi.fn();

    render(<ReviewPage plan={plan} onOpenScan={onOpenScan} />);
    await user.click(screen.getByRole("button", { name: "Review confirmation…" }));
    await user.click(screen.getByRole("button", { name: "Request confirmation phrase" }));

    expect(await screen.findByText(challenge)).toBeTruthy();
    const input = screen.getByLabelText("Confirmation phrase");
    await user.type(input, challenge);
    await user.click(screen.getByRole("button", { name: "Confirm plan" }));

    expect(planChallenge).toHaveBeenCalledWith("plan_ui");
    expect(confirmPlan).toHaveBeenCalledWith("plan_ui", challenge);
    expect(screen.getByText("Confirmation token issued")).toBeTruthy();
    expect(onOpenScan).not.toHaveBeenCalled();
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
    const onResetRules = vi.fn();
    const policy = { ...samplePolicySettings(), ruleOverrideCount: 1 };

    render(
      <RulesPage
        presets={samplePresets()}
        policy={policy}
        onRuleToggle={onRuleToggle}
        onRuleRisk={onRuleRisk}
        onResetRules={onResetRules}
      />,
    );

    const checkbox = await screen.findByRole("checkbox", { name: /User temporary files/ });
    await user.click(checkbox);
    expect(onRuleToggle).toHaveBeenCalledWith("builtin.core", "core.user-temp", false);

    await user.selectOptions(screen.getByLabelText("User temporary files risk"), Risk.RiskDangerous);
    expect(onRuleRisk).toHaveBeenCalledWith("builtin.core", "core.user-temp", Risk.RiskDangerous);

    await user.click(screen.getByRole("button", { name: "Reset overrides" }));
    expect(onResetRules).toHaveBeenCalledTimes(1);
  });
});
