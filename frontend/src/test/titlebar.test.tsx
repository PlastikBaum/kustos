import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import TitleBar from "../app/TitleBar";

describe("owned window title bar", () => {
  it("contains the persistent Options trigger and window controls", () => {
    render(<TitleBar options={[]} />);

    expect(screen.getByRole("button", { name: "Options" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Minimize" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Maximize or restore" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});
