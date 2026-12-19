import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CommunityPage from "../features/community/CommunityPage";
import { bridge } from "../lib/bridge";
import { sampleTrustedKey, sampleUserPackPreview } from "./mockBridge";

describe("community pack import", () => {
  it("previews and imports a local user pack", async () => {
    const user = userEvent.setup();
    vi.spyOn(bridge, "listTrustedKeys").mockResolvedValue([]);
    const preview = vi.spyOn(bridge, "previewUserPreset").mockResolvedValue(sampleUserPackPreview());
    const importPack = vi.spyOn(bridge, "importUserPreset").mockResolvedValue(sampleUserPackPreview());
    const onImported = vi.fn();

    render(<CommunityPage onImported={onImported} />);
    await user.type(screen.getByLabelText("Preset file path"), "D:\\packs\\community\\preset.json");
    await user.click(screen.getByRole("button", { name: "Preview pack" }));

    expect(preview).toHaveBeenCalledWith("D:\\packs\\community\\preset.json");
    expect(await screen.findByRole("heading", { name: "Community Demo" })).toBeTruthy();
    expect(screen.getByText("Ready to import")).toBeTruthy();
    expect(screen.getByText("unsigned — no publisher signature")).toBeTruthy();
    expect(screen.getByText(/has not been marked reviewed/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Import pack" }));
    expect(importPack).toHaveBeenCalledWith("D:\\packs\\community\\preset.json");
    expect(await screen.findByText("Preset imported")).toBeTruthy();
    expect(onImported).toHaveBeenCalledTimes(1);
  });

  it("lists and trusts a local publisher key", async () => {
    const user = userEvent.setup();
    vi.spyOn(bridge, "listTrustedKeys")
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([sampleTrustedKey()]);
    const trust = vi.spyOn(bridge, "trustPresetKey").mockResolvedValue(sampleTrustedKey());

    render(<CommunityPage />);
    expect(await screen.findByText("No trusted publishers yet.")).toBeTruthy();
    await user.type(screen.getByLabelText("Key ID"), "publisher.test");
    await user.type(screen.getByLabelText("Publisher"), "Example Publisher");
    await user.type(screen.getByLabelText("Public key file"), "D:\\packs\\publisher.pub");
    await user.click(screen.getByRole("button", { name: "Trust publisher" }));

    expect(trust).toHaveBeenCalledWith(
      "publisher.test",
      "Example Publisher",
      "D:\\packs\\publisher.pub",
    );
    expect(await screen.findByText("Publisher trusted")).toBeTruthy();
    expect(await screen.findByText("Example Publisher")).toBeTruthy();
  });
});
