import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import App from "../app/App";
import { installMockBridge } from "./mockBridge";

describe("Kustos shell", () => {
  it("loads its summary and preset list through the bridge facade", async () => {
    installMockBridge();
    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "A careful custodian for your disk." }),
    ).toBeTruthy();
    expect(screen.getByText("Core")).toBeTruthy();
    expect(screen.getByText("builtin.core")).toBeTruthy();
  });
});
