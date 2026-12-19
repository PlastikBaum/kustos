import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CommunityPage from "../features/community/CommunityPage";
import { bridge } from "../lib/bridge";
import {
  samplePolicySettings,
  samplePresets,
  sampleTrustedKey,
  sampleUserPackDiff,
  sampleUserPackPreset,
  sampleUserPackPreview,
  sampleUserPackVersion,
} from "./mockBridge";

describe("community pack import", () => {
  it("previews and imports a local user pack", async () => {
    const user = userEvent.setup();
    vi.spyOn(bridge, "listTrustedKeys").mockResolvedValue([]);
    vi.spyOn(bridge, "listPresets").mockResolvedValue([...samplePresets(), sampleUserPackPreset()]);
    vi.spyOn(bridge, "listUserPackVersions").mockResolvedValue([sampleUserPackVersion()]);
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
    vi.spyOn(bridge, "listPresets").mockResolvedValue([...samplePresets(), sampleUserPackPreset()]);
    vi.spyOn(bridge, "listUserPackVersions").mockResolvedValue([sampleUserPackVersion()]);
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

  it("removes a trusted publisher key after confirmation", async () => {
    const user = userEvent.setup();
    vi.spyOn(bridge, "listTrustedKeys")
      .mockResolvedValueOnce([sampleTrustedKey()])
      .mockResolvedValueOnce([]);
    vi.spyOn(bridge, "listPresets").mockResolvedValue([]);
    const remove = vi.spyOn(bridge, "removeTrustedKey").mockResolvedValue(undefined);

    render(<CommunityPage />);
    expect(await screen.findByText("Example Publisher")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove key" }));

    expect(remove).toHaveBeenCalledWith("publisher.test");
    expect(await screen.findByText("Trusted key removed")).toBeTruthy();
  });

  it("replaces a trusted publisher key", async () => {
    const user = userEvent.setup();
    vi.spyOn(bridge, "listTrustedKeys").mockResolvedValueOnce([sampleTrustedKey()]);
    vi.spyOn(bridge, "listPresets").mockResolvedValue([]);
    const replace = vi
      .spyOn(bridge, "replaceTrustedKey")
      .mockResolvedValue(sampleTrustedKey({ publisher: "New Publisher" }));

    render(<CommunityPage />);
    expect(await screen.findByText("Example Publisher")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Replace" }));
    const dialog = await screen.findByRole("dialog");
    const publisher = within(dialog).getByLabelText("Publisher");
    await user.clear(publisher);
    await user.type(publisher, "New Publisher");
    await user.type(
      within(dialog).getByLabelText("New public key file"),
      "D:\\packs\\publisher-new.pub",
    );
    await user.click(within(dialog).getByRole("button", { name: "Replace key" }));

    expect(replace).toHaveBeenCalledWith(
      "publisher.test",
      "New Publisher",
      "D:\\packs\\publisher-new.pub",
    );
    expect(await screen.findByText("Trusted key replaced")).toBeTruthy();
  });

  it("pins and rolls back a user pack version", async () => {
    const user = userEvent.setup();
    vi.spyOn(bridge, "listTrustedKeys").mockResolvedValue([]);
    vi.spyOn(bridge, "listPresets").mockResolvedValue([...samplePresets(), sampleUserPackPreset()]);
    vi.spyOn(bridge, "listUserPackVersions").mockResolvedValue([
      sampleUserPackVersion(),
      sampleUserPackVersion({ version: "1.0.0", current: false }),
    ]);
    const pin = vi.spyOn(bridge, "setUserPackPinned").mockResolvedValue(undefined);
    const rollback = vi.spyOn(bridge, "rollbackUserPack").mockResolvedValue(samplePolicySettings());
    const diff = vi.spyOn(bridge, "diffUserPackVersions").mockResolvedValue(sampleUserPackDiff());
    const onImported = vi.fn();

    render(<CommunityPage onImported={onImported} />);
    expect(await screen.findByText("User pack versions")).toBeTruthy();
    expect(await screen.findByText("1.0.0")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Roll back" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Changed rules")).toBeTruthy();
    expect(within(dialog).getByText(/risk: safe -> caution/)).toBeTruthy();
    expect(diff).toHaveBeenCalledWith("community.demo", "2.0.0", "1.0.0");
    await user.click(within(dialog).getByRole("button", { name: "Roll back" }));
    expect(rollback).toHaveBeenCalledWith("community.demo", "1.0.0");
    expect(onImported).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Pin pack" }));
    expect(pin).toHaveBeenCalledWith("community.demo", true);
  });
});
