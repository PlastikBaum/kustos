import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button, Dialog, Drawer, Tooltip } from "./index";

function DialogHarness({ onChange }: { onChange: (open: boolean) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onChange(next);
        setOpen(next);
      }}
      title="Review plan"
      description="Nothing is executed until you confirm."
    >
      <p>Plan summary</p>
    </Dialog>
  );
}

describe("owned overlay primitives", () => {
  it("Dialog closes with Escape and through the close button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DialogHarness onChange={onChange} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(onChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Drawer closes with Escape", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <Drawer open onOpenChange={onChange} title="Candidate details">
        <p>Details</p>
      </Drawer>,
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(onChange).toHaveBeenCalledWith(false);

    rerender(
      <Drawer open={false} onOpenChange={onChange} title="Candidate details">
        <p>Details</p>
      </Drawer>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Dialog close button invokes the controlled callback", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Dialog open onOpenChange={onChange} title="Review plan"><p>Body</p></Dialog>);
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("Tooltip appears on focus and disappears on blur", () => {
    render(
      <Tooltip content="Reveal the target path">
        <Button>Reveal</Button>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "Reveal" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.focus(trigger);
    expect(screen.getByRole("tooltip").textContent).toContain("Reveal the target path");
    fireEvent.blur(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
