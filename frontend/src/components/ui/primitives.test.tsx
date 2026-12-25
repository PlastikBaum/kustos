import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Kbd,
  Menu,
  PathDisplay,
  Progress,
  ScrollBox,
  Select,
  Textarea,
  VirtualList,
} from "./index";

function CheckboxHarness() {
  const [checked, setChecked] = useState(false);
  return <Checkbox checked={checked} onCheckedChange={setChecked} label="Include item" description="Not an authorization" />;
}

describe("owned UI primitives", () => {
  it("Button fires clicks and exposes disabled/loading states", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Run scan</Button>);
    await user.click(screen.getByRole("button", { name: "Run scan" }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(<Button loading onClick={onClick}>Run scan</Button>);
    const button = screen.getByRole("button", { name: "Run scan" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("Checkbox toggles through its label and stays disabled when requested", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<CheckboxHarness />);
    const checkbox = screen.getByRole("checkbox", { name: /Include item/ }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    await user.click(screen.getByText("Include item"));
    expect(checkbox.checked).toBe(true);
    await user.click(checkbox);
    expect(checkbox.checked).toBe(false);

    rerender(<Checkbox checked={false} label="Locked" disabled />);
    const locked = screen.getByRole("checkbox", { name: "Locked" }) as HTMLInputElement;
    expect(locked.disabled).toBe(true);
    await user.click(locked);
    expect(locked.checked).toBe(false);
  });

  it("Select renders options and reports value changes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select
        aria-label="Profile"
        defaultValue="both"
        options={[
          { value: "both", label: "Both" },
          { value: "office", label: "Office" },
        ]}
        onChange={onChange}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Profile" });
    await user.click(select);
    await user.click(screen.getByRole("option", { name: "Office" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(select.getAttribute("data-value")).toBe("office");
  });

  it("Textarea accepts multiline input", async () => {
    const user = userEvent.setup();
    render(<Textarea aria-label="Notes" />);
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    await user.type(textarea, "line one{enter}line two");
    expect(textarea.value).toBe("line one\nline two");
  });

  it("Badge, Kbd and PathDisplay render semantic content", () => {
    render(
      <div>
        <Badge tone="caution">Caution</Badge>
        <Kbd>Ctrl</Kbd>
        <PathDisplay path={"C:\\Users\\demo\\AppData\\Local\\Temp"} />
      </div>,
    );
    expect(screen.getByText("Caution").className).toContain("k-badge--caution");
    expect(screen.getByText("Ctrl").tagName).toBe("KBD");
    expect(screen.getByText(/AppData/).getAttribute("title")).toContain("C:\\Users");
  });

  it("Progress exposes determinate and indeterminate semantics", () => {
    const { rerender } = render(<Progress value={40} label="Scanning" />);
    let bar = screen.getByRole("progressbar", { name: "Scanning" });
    expect(bar.getAttribute("aria-valuenow")).toBe("40");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");

    rerender(<Progress indeterminate label="Scanning" />);
    bar = screen.getByRole("progressbar", { name: "Scanning" });
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
  });

  it("Input honours read-only and invalid states", () => {
    render(<Input aria-label="Protected path" readOnly invalid />);
    const input = screen.getByRole("textbox", { name: "Protected path" });
    expect((input as HTMLInputElement).readOnly).toBe(true);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("Field connects its label and reports an error", () => {
    render(
      <Field label="Scan root" htmlFor="scan-root" error="A root is required">
        <Input id="scan-root" invalid />
      </Field>,
    );
    const input = screen.getByLabelText("Scan root");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("A root is required");
  });

  it("ScrollBox exposes a labelled scroll region", () => {
    render(
      <ScrollBox maxHeight={120} ariaLabel="Warnings">
        <p>First warning</p>
      </ScrollBox>,
    );
    expect(screen.getByRole("region", { name: "Warnings" }).textContent).toContain("First warning");
  });

  it("VirtualList renders only its visible window", () => {
    const items = Array.from({ length: 100 }, (_, index) => `warning ${index}`);
    render(
      <VirtualList
        items={items}
        itemHeight={24}
        maxHeight={120}
        ariaLabel="Virtual warnings"
        renderItem={(item) => <span>{item}</span>}
      />,
    );
    expect(screen.getByText("warning 0")).toBeTruthy();
    expect(screen.queryByText("warning 99")).toBeNull();
    expect(screen.getByRole("region", { name: "Virtual warnings" })).toBeTruthy();
  });

  it("Menu opens from its trigger and selects an item", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Menu
        label="Options"
        ariaLabel="Options"
        items={[{ id: "settings", label: "Settings", onSelect }]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Options" });
    await user.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Alert uses alert semantics for danger and status for info", () => {
    const { rerender } = render(<Alert tone="danger" title="Warning">Unsafe path</Alert>);
    expect(screen.getByRole("alert").textContent).toContain("Unsafe path");
    rerender(<Alert tone="info" title="Read only">No files are changed</Alert>);
    expect(screen.getByRole("status").textContent).toContain("No files are changed");
  });

  it("EmptyState carries a heading and action slot", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(
      <EmptyState eyebrow="Phase 1" title="Scanning is not wired yet" description="Start with a read-only scan.">
        <Button onClick={onAction}>Start scan</Button>
      </EmptyState>,
    );
    expect(screen.getByRole("heading", { name: "Scanning is not wired yet" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Start scan" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});
