import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TitleBar from "../app/TitleBar";

describe("owned window title bar", () => {
  it("exposes the brand as home and renders the window controls", async () => {
    const user = userEvent.setup();
    const onHome = vi.fn();
    render(<TitleBar onHome={onHome} />);

    expect(screen.getByRole("button", { name: "Minimize" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Maximize or restore" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Kustos home" }));
    expect(onHome).toHaveBeenCalledTimes(1);
  });
});
