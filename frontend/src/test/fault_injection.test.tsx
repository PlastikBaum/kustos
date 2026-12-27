import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../app/App";
import ScanPage from "../features/scan/ScanPage";
import { bridge, Risk, ScanStatus, type Candidate } from "../lib/bridge";
import {
  installMockBridge,
  sampleCandidate,
  samplePresets,
  sampleScanListEntry,
  sampleScanPage,
} from "./mockBridge";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const sampleCandidates: Candidate[] = [
  {
    ...sampleCandidate(),
    id: "cand_safe_old",
    path: "C:\\Users\\demo\\AppData\\Local\\Temp\\old-cache.bin",
    size: 25 * 1024 * 1024,
    files: 1,
    modified: "2025-01-10T08:00:00Z",
    risk: Risk.RiskSafe,
    ruleIds: ["core.user-temp"],
    evidence: ["temp cache"],
  },
  {
    ...sampleCandidate(),
    id: "cand_caution_recent",
    path: "C:\\Users\\demo\\AppData\\Local\\npm-cache\\recent.tgz",
    size: 60 * 1024 * 1024,
    files: 1,
    modified: new Date().toISOString(),
    risk: Risk.RiskCaution,
    ruleIds: ["dev.npm-cache"],
    evidence: ["npm cache"],
  },
];

describe("Beta.2 fault injection & UI resilience", () => {
  it("surfaces a recovery banner when the previous scan was interrupted before shutdown", async () => {
    const user = userEvent.setup();
    installMockBridge();
    vi.spyOn(bridge, "listScans").mockResolvedValue([
      {
        ...sampleScanListEntry(),
        scanId: "scan_interrupted_1",
        status: ScanStatus.ScanStatusFailed,
        error: "scan was interrupted before Kustos closed",
        total: 14,
      },
    ]);

    render(<App />);
    expect(
      await screen.findByText("Previous scan was interrupted before Kustos closed"),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(
      screen.queryByText("Previous scan was interrupted before Kustos closed"),
    ).toBeNull();
  });

  it("shows actionable partial-failure recovery when quick cleanup hits locked files", async () => {
    const user = userEvent.setup();
    installMockBridge();
    vi.spyOn(bridge, "getScanPage").mockResolvedValue(
      sampleScanPage({
        scanId: "scan_partial",
        candidates: sampleCandidates,
        total: sampleCandidates.length,
        breakdown: {
          byRule: [
            { ruleId: "core.user-temp", domain: "system", risk: Risk.RiskSafe, candidates: 1, bytes: 25 * 1024 * 1024 },
            { ruleId: "dev.npm-cache", domain: "developer", risk: Risk.RiskCaution, candidates: 1, bytes: 60 * 1024 * 1024 },
          ],
          riskSafeBytes: 25 * 1024 * 1024,
          riskCautionBytes: 60 * 1024 * 1024,
          riskDangerousBytes: 0,
          riskProtectedBytes: 0,
        },
      }),
    );
    vi.spyOn(bridge, "selectScanCandidates").mockResolvedValue({
      ids: ["cand_safe_old"],
      count: 1,
      bytes: 25 * 1024 * 1024,
    });
    vi.spyOn(bridge, "quickCleanSafeCandidates").mockResolvedValue({
      cleaned: 3,
      failed: 2,
      bytes: 15 * 1024 * 1024,
      mode: "direct",
      errors: ["sharing violation"],
    });

    render(
      <ScanPage
        presets={samplePresets()}
        initialScanId="scan_partial"
        uiMode="everyday"
        safeCleanupMode="direct"
        onPlanBuilt={vi.fn()}
      />,
    );

    const cleanBtn = await screen.findByRole("button", { name: /Free safe caches/i });
    await user.click(cleanBtn);

    expect(
      await screen.findByText("Cleanup finished with 2 skipped item(s)"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry failed items" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Keep cleaned & dismiss" }));
    expect(screen.queryByText("Cleanup finished with 2 skipped item(s)")).toBeNull();
  });

  it("renders the Filter Popover via portal into document.body and filters by Selected only", async () => {
    const user = userEvent.setup();
    installMockBridge();
    vi.spyOn(bridge, "getScanPage").mockResolvedValue(
      sampleScanPage({
        scanId: "scan_filter_portal",
        candidates: sampleCandidates,
        total: sampleCandidates.length,
      }),
    );

    render(
      <ScanPage
        presets={samplePresets()}
        initialScanId="scan_filter_portal"
        onPlanBuilt={vi.fn()}
      />,
    );

    const oldCheckbox = await screen.findByRole("checkbox", { name: /old-cache\.bin/ });
    await user.click(oldCheckbox);

    await user.click(screen.getByRole("button", { name: /Filters/ }));
    const popover = screen.getByRole("dialog", { name: "Filters" });
    expect(popover.parentElement).toBe(document.body);

    await user.click(screen.getByRole("button", { name: /Selected only/ }));
    expect(screen.getByRole("checkbox", { name: /old-cache\.bin/ })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /recent\.tgz/ })).toBeNull();
  });
});
