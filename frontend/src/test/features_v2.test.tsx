import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../app/App";
import { installMockBridge } from "./mockBridge";

describe("Storage Analysis window, Test rule, single-item Restore, and Profile Export/Import", () => {
  it("opens floating Storage Analysis window and hands off a folder to New Custom Rule + Test rule", async () => {
    const user = userEvent.setup();
    const { testCustomRuleSpy } = installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Local cleanup workspace" });
    await user.click(screen.getByRole("button", { name: "Analyse" }));

    expect(await screen.findByRole("heading", { name: "Disk Storage Analysis" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Analyse drive" }));
    expect(await screen.findByText("Program Files")).toBeTruthy();

    // Hand off folder to Regelwerk -> Custom rules -> New rule
    await user.click(screen.getByRole("button", { name: "Actions for Program Files" }));
    await user.click(screen.getByRole("menuitem", { name: "Rule" }));
    expect(await screen.findByRole("heading", { name: "Regelwerk rules" })).toBeTruthy();

    const testBtn = await screen.findByRole("button", { name: "Test rule (read-only)" });
    await user.click(testBtn);
    expect(testCustomRuleSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Dry-run matched 3 items/i)).toBeTruthy();
  });

  it("restores a single quarantined item from History Execution Detail", async () => {
    const user = userEvent.setup();
    const { undoExecutionItemSpy } = installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Local cleanup workspace" });
    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "History" }));
    await user.click(await screen.findByRole("tab", { name: /Recent executions/i }));
    await user.click(await screen.findByRole("button", { name: "Open execution" }));

    const restoreBtn = await screen.findByRole("button", { name: "Restore" });
    await user.click(restoreBtn);
    expect(undoExecutionItemSpy).toHaveBeenCalledWith("exec_ui", "cand_test_1");
  });

  it("exports and imports offline profile bundles from Settings -> Profile", async () => {
    const user = userEvent.setup();
    const {
      pickSaveFileSpy,
      pickFileSpy,
      exportProfileBundleSpy,
      importProfileBundleSpy,
    } = installMockBridge();
    pickSaveFileSpy.mockResolvedValue("C:\\Users\\test\\kustos-profile.json");
    pickFileSpy.mockResolvedValue("C:\\Users\\test\\kustos-profile.json");

    render(<App />);
    await screen.findByRole("heading", { name: "Local cleanup workspace" });

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));
    await user.click(screen.getByRole("tab", { name: "Profile" }));

    await user.click(screen.getByRole("button", { name: "Export profile…" }));
    expect(exportProfileBundleSpy).toHaveBeenCalledWith("C:\\Users\\test\\kustos-profile.json");
    expect(await screen.findByText(/Exported profile/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Import profile…" }));
    expect(importProfileBundleSpy).toHaveBeenCalledWith("C:\\Users\\test\\kustos-profile.json");
    expect(await screen.findByText(/Imported profile/i)).toBeTruthy();
  });

  it("supports single-file Inspect and Rule actions inside Largest Files", async () => {
    const user = userEvent.setup();
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Local cleanup workspace" });
    await user.click(screen.getByRole("button", { name: "Analyse" }));
    await user.click(await screen.findByRole("button", { name: "Analyse drive" }));
    await screen.findByText("Executables & Libraries");

    await user.click(screen.getByRole("tab", { name: /Largest Files/i }));
    await user.click(screen.getAllByRole("button", { name: /^Actions for /i })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Inspect" }));
    expect(await screen.findByText("Exact size")).toBeTruthy();

    await user.click(screen.getAllByRole("button", { name: /^Actions for /i })[0]);
    await user.click(screen.getByRole("menuitem", { name: "Rule" }));
    expect(await screen.findByRole("heading", { name: "Regelwerk rules" })).toBeTruthy();
    expect(await screen.findByLabelText(/Rule name/i)).toBeTruthy();
  });
});
