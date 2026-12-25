import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../app/App";
import { installMockBridge, sampleExecutionDetail, sampleExecutionSummary } from "./mockBridge";

describe("Kustos shell", () => {
  it("loads its summary and preset list through the bridge facade", async () => {
    installMockBridge();
    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Local cleanup workspace" }),
    ).toBeTruthy();
    expect(screen.getByText("Storage free")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open scan" })).toBeTruthy();
    expect(screen.getByText("C:\\")).toBeTruthy();
  });

  it("opens Settings from the sidebar button and supports Ctrl+, shortcut", async () => {
    const user = userEvent.setup();
    const {
      profileSpy,
      confirmationSpy,
      strategySpy,
      retentionSpy,
      previewCleanupSpy,
      purgeCleanupSpy,
      scopeSpy,
      openDataFolderSpy,
      analyseVolumeSpy,
    } = installMockBridge();
    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });
    expect(screen.getByText("Disk storage")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Analyse" }));
    expect(await screen.findByRole("heading", { name: "Disk Storage Analysis" })).toBeTruthy();
    expect(analyseVolumeSpy).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Analyse drive" }));
    expect(analyseVolumeSpy).toHaveBeenCalledWith("C:\\");
    expect(await screen.findByText("Executables & Libraries")).toBeTruthy();
    await user.click(screen.getByLabelText("Breakdown mode"));
    await user.click(document.querySelector('[role="option"][data-value="extension"]') as HTMLElement);
    expect(await screen.findByText(".dll")).toBeTruthy();
    await user.click(screen.getByLabelText("Breakdown mode"));
    await user.click(document.querySelector('[role="option"][data-value="domain"]') as HTMLElement);
    expect(await screen.findByText("Apps & Programmes")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back" }));

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "Open data folder" }));
    expect(openDataFolderSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Profile" }));
    await user.click(screen.getByLabelText("Default scan profile"));
    await user.click(document.querySelector('[role="option"][data-value="office"]') as HTMLElement);
    expect(profileSpy).toHaveBeenCalledWith("office");

    await user.click(screen.getByRole("tab", { name: "Execution" }));
    await user.click(screen.getByLabelText("Confirmation level"));
    await user.click(document.querySelector('[role="option"][data-value="strict"]') as HTMLElement);
    expect(confirmationSpy).toHaveBeenCalledWith("strict");

    await user.click(screen.getByLabelText("Execution strategy"));
    await user.click(document.querySelector('[role="option"][data-value="recycle-bin"]') as HTMLElement);
    expect(strategySpy).toHaveBeenCalledWith("recycle-bin");

    await user.click(screen.getByLabelText("Quarantine retention"));
    await user.click(document.querySelector('[role="option"][data-value="30"]') as HTMLElement);
    expect(retentionSpy).toHaveBeenCalledWith(30);

    await user.click(screen.getByRole("button", { name: "Preview quarantine cleanup" }));
    expect(previewCleanupSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("heading", { name: "Cleanup expired quarantine" })).toBeTruthy();
    await user.type(
      screen.getByLabelText("Cleanup confirmation phrase"),
      "DELETE QUARANTINE 1 abcdef012345",
    );
    await user.click(screen.getByRole("button", { name: "Delete 1 item permanently" }));
    expect(purgeCleanupSpy).toHaveBeenCalledWith("DELETE QUARANTINE 1 abcdef012345");
    expect(await screen.findByText("Quarantine cleanup complete")).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Scan scope" }));
    await user.type(screen.getByLabelText("Scan roots"), "%TEMP%");
    await user.type(screen.getByLabelText("Protected extensions"), ".docx");
    await user.click(screen.getByRole("button", { name: "Save scope" }));
    expect(scopeSpy).toHaveBeenCalledWith(["%TEMP%"], [".docx"]);

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: "Local cleanup workspace" })).toBeTruthy();
  });

  it("opens scan as a task and returns through the page back button", async () => {
    const user = userEvent.setup();
    installMockBridge();
    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });

    const navigation = screen.getByRole("navigation", { name: "Main navigation" });
    expect(navigation.textContent).not.toContain("Scan");
    expect(navigation.textContent).not.toContain("Review");

    await user.click(screen.getByRole("button", { name: "Open scan" }));
    expect(await screen.findByText("Read-only discovery")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Back" }) as HTMLButtonElement).disabled).toBe(false);

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: "Local cleanup workspace" })).toBeTruthy();
  });

  it("shows execution history and restores quarantined items", async () => {
    const user = userEvent.setup();
    const { undoExecutionSpy } = installMockBridge();
    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "History" }));
    await user.click(await screen.findByRole("tab", { name: /Recent executions/i }));
    expect(await screen.findByRole("heading", { name: "Recent executions" })).toBeTruthy();
    expect(screen.getByText("exec_ui")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open execution" }));
    expect(await screen.findByRole("heading", { name: "Execution exec_ui" })).toBeTruthy();
    expect(screen.getAllByText("cand_test_1").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("tab", { name: /Audit log/i }));
    expect(screen.getByLabelText("Execution audit events")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Restore 1 item" }));
    expect(undoExecutionSpy).toHaveBeenCalledWith("exec_ui");
    expect(await screen.findByText(/1 restored/)).toBeTruthy();
  });

  it("filters executions by strategy and search text", async () => {
    const user = userEvent.setup();
    const { listExecutionsSpy } = installMockBridge();
    const quarantine = sampleExecutionSummary({ id: "exec_keep" });
    const recycled = sampleExecutionSummary({ id: "exec_recycle", strategy: "recycle-bin", recycled: 1, restorable: 0 });
    listExecutionsSpy.mockResolvedValue([quarantine, recycled]);

    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });
    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "History" }));
    await user.click(await screen.findByRole("tab", { name: /Recent executions/i }));
    await screen.findByText("exec_keep");
    expect(screen.getByText("exec_recycle")).toBeTruthy();

    await user.click(screen.getByLabelText("Execution strategy filter"));
    await user.click(document.querySelector('[role="option"][data-value="recycle-bin"]') as HTMLElement);
    expect(screen.queryByText("exec_keep")).toBeNull();
    expect(screen.getByText("exec_recycle")).toBeTruthy();

    await user.type(screen.getByLabelText("Search executions"), "missing");
    expect(await screen.findByText("No executions match these filters.")).toBeTruthy();
  });

  it("shows Recycle Bin executions without a Kustos restore action", async () => {
    const user = userEvent.setup();
    const { listExecutionsSpy, getExecutionSpy } = installMockBridge();
    const recycled = sampleExecutionSummary({ strategy: "recycle-bin", recycled: 1, restorable: 0 });
    listExecutionsSpy.mockResolvedValue([recycled]);
    getExecutionSpy.mockResolvedValue(sampleExecutionDetail({ strategy: "recycle-bin", recycled: 1, restorable: 0 }));

    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });
    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "History" }));
    await user.click(await screen.findByRole("tab", { name: /Recent executions/i }));
    await screen.findByRole("heading", { name: "Recent executions" });
    await user.click(await screen.findByRole("button", { name: "Open execution" }));
    expect(await screen.findByText("Managed by Windows")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Restore/ })).toBeNull();
  });

  it("lists persisted scans and plans and opens a persisted plan", async () => {
    const user = userEvent.setup();
    installMockBridge();
    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "History" }));
    expect(await screen.findByRole("heading", { name: "Recent scans" })).toBeTruthy();
    expect(screen.getByText("scan_ui")).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: /Recent plans/i }));
    expect(screen.getByRole("heading", { name: "Recent plans" })).toBeTruthy();
    expect(screen.getByText("plan_ui")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open plan" }));
    expect(await screen.findByRole("heading", { name: "Review plan_ui" })).toBeTruthy();
  });
});
