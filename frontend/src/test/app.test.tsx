import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../app/App";
import { installMockBridge } from "./mockBridge";

describe("Kustos shell", () => {
  it("loads its summary and preset list through the bridge facade", async () => {
    installMockBridge();
    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Local cleanup workspace" }),
    ).toBeTruthy();
    expect(screen.getByText("Core")).toBeTruthy();
    expect(screen.getByText("builtin.core")).toBeTruthy();
  });

  it("opens Settings from the topbar Options menu", async () => {
    const user = userEvent.setup();
    const { profileSpy, confirmationSpy, scopeSpy } = installMockBridge();
    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();

    await user.selectOptions(screen.getByLabelText("Default scan profile"), "office");
    expect(profileSpy).toHaveBeenCalledWith("office");

    await user.selectOptions(screen.getByLabelText("Confirmation level"), "strict");
    expect(confirmationSpy).toHaveBeenCalledWith("strict");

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

    await user.click(screen.getByRole("button", { name: "History" }));
    expect(await screen.findByRole("heading", { name: "Recent executions" })).toBeTruthy();
    expect(screen.getByText("exec_ui")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open execution" }));
    expect(await screen.findByRole("heading", { name: "Execution exec_ui" })).toBeTruthy();
    expect(screen.getByText("cand_test_1")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Restore 1 item" }));
    expect(undoExecutionSpy).toHaveBeenCalledWith("exec_ui");
    expect(await screen.findByText(/1 restored/)).toBeTruthy();
  });

  it("lists persisted scans and plans and opens a persisted plan", async () => {
    const user = userEvent.setup();
    installMockBridge();
    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });

    await user.click(screen.getByRole("button", { name: "History" }));
    expect(await screen.findByRole("heading", { name: "Recent scans" })).toBeTruthy();
    expect(screen.getByText("scan_ui")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Recent plans" })).toBeTruthy();
    expect(screen.getByText("plan_ui")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Open plan" }));
    expect(await screen.findByRole("heading", { name: "Review plan_ui" })).toBeTruthy();
  });
});
