import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../app/App";
import {
  executeCommandLine,
  filterCommands,
  type PaletteCommand,
} from "../lib/commands";
import { installMockBridge, sampleScanPage } from "./mockBridge";
import { bridge } from "../lib/bridge";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("command engine", () => {
  const sample: PaletteCommand[] = [
    {
      id: "nav.scan",
      syntax: "scan",
      title: "Go to Scan",
      category: "Navigation",
      aliases: ["s"],
      run: () => ({ ok: true, message: "Switched to Scan." }),
    },
    {
      id: "scan.filter",
      syntax: "filter <text>",
      title: "Filter scan candidates",
      category: "Scan & Triage",
      aliases: ["find"],
      run: (args) => ({ ok: true, message: `Filtered: ${args}` }),
    },
  ];

  it("prioritises exact syntax and alias matches", () => {
    const results = filterCommands(sample, "scan");
    expect(results[0]?.id).toBe("nav.scan");
  });

  it("passes trailing arguments to prefix commands", () => {
    const res = executeCommandLine(sample, "filter cache.bin");
    expect(res.ok).toBe(true);
    expect(res.message).toBe("Filtered: cache.bin");
  });
});

describe("bottom Vim command bar and docked Command Console", () => {
  it("opens bottom Vim command bar with / and navigates via command", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "/" });
    const input = await screen.findByLabelText("Vim command input");
    fireEvent.change(input, { target: { value: "rules" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByRole("heading", { name: "Regelwerk rules" })).toBeTruthy();
  });

  it("toggles docked right-side Command Console with Ctrl+` and logs output", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "`", code: "Backquote", ctrlKey: true });
    const consoleInput = await screen.findByLabelText("Command console input");
    fireEvent.change(consoleInput, { target: { value: "status" } });
    fireEvent.keyDown(consoleInput, { key: "Enter" });

    expect(await screen.findByText(/View: Overview/i)).toBeTruthy();

    // Ctrl+` again closes the docked console
    fireEvent.keyDown(window, { key: "`", code: "Backquote", ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByLabelText("Command console input")).toBeNull();
    });
  });

  it("opens anchored CommandSearchBox dropdown on help without forcing open docked console", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    const searchBox = screen.getByRole("combobox", { name: /Search or run command/i });
    fireEvent.focus(searchBox);
    fireEvent.change(searchBox, { target: { value: "help" } });
    fireEvent.keyDown(searchBox, { key: "Enter" });

    expect(await screen.findByRole("listbox")).toBeTruthy();
    expect(screen.queryByLabelText("Command console input")).toBeNull();

    fireEvent.keyDown(searchBox, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
  });

  it("supports Vim g-leader navigation and ? shortcuts cheatsheet", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "h" });
    expect(await screen.findByRole("heading", { name: "History" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "?" });
    expect(await screen.findByRole("heading", { name: "Keyboard controls" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Keyboard controls" })).toBeNull();
    });
  });

  it("does not hijack single-key bindings when typing in an input", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "h" });
    fireEvent.click(await screen.findByRole("tab", { name: /Recent executions/i }));
    const searchInput = await screen.findByLabelText("Search executions");
    searchInput.focus();

    fireEvent.keyDown(searchInput, { key: "/" });
    expect(screen.queryByLabelText("Vim command input")).toBeNull();

    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(document.activeElement).not.toBe(searchInput);
  });

  it("supports live Scan commands (select safe) and Vim row cursor", async () => {
    installMockBridge();
    vi.spyOn(bridge, "getScanPage").mockResolvedValue(sampleScanPage());

    render(<App />);
    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "h" });
    fireEvent.click(await screen.findByRole("button", { name: /Actions for /i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Open scan/i }));

    await screen.findByLabelText(/Select .*cache\.bin/i);

    // Use bottom Vim command bar to select safe candidates
    fireEvent.keyDown(window, { key: "/" });
    const vimInput = await screen.findByLabelText("Vim command input");
    fireEvent.change(vimInput, { target: { value: "select safe" } });
    fireEvent.keyDown(vimInput, { key: "Enter" });

    await waitFor(() => {
      expect(document.querySelector("tr.is-selected")).not.toBeNull();
    });

    // Move Vim row cursor with 'j'
    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() => {
      expect(document.querySelector('tr[data-cursor="true"]')).not.toBeNull();
    });
  });

  it("opens Settings to a specific tab and focuses a named field via command", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "/" });
    const vimInput = await screen.findByLabelText("Vim command input");
    fireEvent.change(vimInput, { target: { value: "focus scope-roots" } });
    fireEvent.keyDown(vimInput, { key: "Enter" });

    const rootsField = await screen.findByLabelText("Scan roots");
    await waitFor(() => {
      expect(document.activeElement).toBe(rootsField);
    });
  });

  it("toggles Scan rule preview and opens New Custom Rule via commands", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    fireEvent.keyDown(window, { key: "/" });
    const vimInput = await screen.findByLabelText("Vim command input");
    fireEvent.change(vimInput, { target: { value: "scan preview" } });
    fireEvent.keyDown(vimInput, { key: "Enter" });

    expect(await screen.findByText(/User temporary files/i)).toBeTruthy();

    fireEvent.keyDown(window, { key: "/" });
    const vimInput2 = await screen.findByLabelText("Vim command input");
    fireEvent.change(vimInput2, { target: { value: "rules new" } });
    fireEvent.keyDown(vimInput2, { key: "Enter" });

    expect(await screen.findByLabelText(/Rule name/i)).toBeTruthy();
  });

  it("switches active pane with Ctrl+W l / h and g w", async () => {
    installMockBridge();
    render(<App />);

    await screen.findByRole("heading", { name: "Overview" });

    // Open docked Command Console
    fireEvent.keyDown(window, { key: "`", code: "Backquote", ctrlKey: true });
    const consoleInput = await screen.findByLabelText("Command console input");
    consoleInput.blur();

    // Ctrl+W l -> focus console pane
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    fireEvent.keyDown(window, { key: "l" });
    await waitFor(() => {
      expect(document.querySelector(".cmd-console.is-pane-active")).not.toBeNull();
    });

    // g w -> cycle back to main pane
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "w" });
    await waitFor(() => {
      expect(document.querySelector(".main.is-pane-active")).not.toBeNull();
    });
  });

  it("supports row commands without number on focused Scan row and History filter commands", async () => {
    installMockBridge();
    vi.spyOn(bridge, "getScanPage").mockResolvedValue(sampleScanPage());

    render(<App />);
    await screen.findByRole("heading", { name: "Overview" });

    // Open scan from History
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "h" });
    fireEvent.click(await screen.findByRole("button", { name: /Actions for /i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Open scan/i }));
    await screen.findByLabelText(/Select .*cache\.bin/i);

    // Row number column (#) renders "1"
    expect(document.querySelector("td.index-cell")?.textContent).toBe("1");

    // Focus row #1 with 'j', then run 'row open' WITHOUT passing a number
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "/" });
    const vimInput = await screen.findByLabelText("Vim command input");
    fireEvent.change(vimInput, { target: { value: "row open" } });
    fireEvent.keyDown(vimInput, { key: "Enter" });

    expect(await screen.findByText(/Candidate detail/i)).toBeTruthy();

    // Close drawer via 'row close'
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText(/Candidate detail/i)).toBeNull();
    });

    // History filter command
    fireEvent.keyDown(window, { key: "/" });
    const vimInput2 = await screen.findByLabelText("Vim command input");
    fireEvent.change(vimInput2, { target: { value: "history status failed" } });
    fireEvent.keyDown(vimInput2, { key: "Enter" });

    const statusSelect = (await screen.findByLabelText(
      "Execution status filter",
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(statusSelect.value).toBe("failed");
    });
  });
});
