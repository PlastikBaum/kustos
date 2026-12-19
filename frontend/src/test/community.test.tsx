import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CommunityPage from "../features/community/CommunityPage";
import { bridge } from "../lib/bridge";
import { sampleUserPackPreview } from "./mockBridge";

describe("community pack import", () => {
  it("previews and imports a local user pack", async () => {
    const user = userEvent.setup();
    const preview = vi.spyOn(bridge, "previewUserPreset").mockResolvedValue(sampleUserPackPreview());
    const importPack = vi.spyOn(bridge, "importUserPreset").mockResolvedValue(sampleUserPackPreview());
    const onImported = vi.fn();

    render(<CommunityPage onImported={onImported} />);
    await user.type(screen.getByLabelText("Preset file path"), "D:\\packs\\community\\preset.json");
    await user.click(screen.getByRole("button", { name: "Preview pack" }));

    expect(preview).toHaveBeenCalledWith("D:\\packs\\community\\preset.json");
    expect(await screen.findByRole("heading", { name: "Community Demo" })).toBeTruthy();
    expect(screen.getByText("Ready to import")).toBeTruthy();
    expect(screen.getByText("unsigned — signature verification is not implemented")).toBeTruthy();
    expect(screen.getByText(/has not been marked reviewed/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Import pack" }));
    expect(importPack).toHaveBeenCalledWith("D:\\packs\\community\\preset.json");
    expect(await screen.findByText("Preset imported")).toBeTruthy();
    expect(onImported).toHaveBeenCalledTimes(1);
  });
});
