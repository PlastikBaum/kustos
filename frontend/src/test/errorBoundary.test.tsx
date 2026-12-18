import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AppErrorBoundary from "../components/AppErrorBoundary";

function Broken(): null {
  throw new Error("boom");
}

describe("app error boundary", () => {
  it("renders a recoverable message instead of a blank window", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <AppErrorBoundary>
        <Broken />
      </AppErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Something went wrong while rendering.")).toBeTruthy();
    expect(screen.getByText("boom")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload Kustos" })).toBeTruthy();
    spy.mockRestore();
  });
});
