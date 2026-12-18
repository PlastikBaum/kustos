import { vi } from "vitest";
import type { Info, PresetSummary } from "../lib/bridge";
import { bridge } from "../lib/bridge";

export function sampleInfo(): Info {
  return {
    name: "Kustos",
    version: "0.1.0",
    commit: "test",
    buildDate: "2026-12-19",
    description: "A careful custodian for your disk.",
    ruleSystem: "Regelwerk",
    os: "windows",
    arch: "amd64",
    goVersion: "go1.27",
    presetCount: 1,
    ruleCount: 1,
  };
}

export function samplePresets(): PresetSummary[] {
  return [
    {
      id: "builtin.core",
      name: "Core",
      version: "0.1.0",
      description: "Conservative cleanup rules.",
      ruleCount: 4,
    },
  ];
}

export function installMockBridge(info: Info = sampleInfo(), presets: PresetSummary[] = samplePresets()) {
  const infoSpy = vi.spyOn(bridge, "info").mockResolvedValue(info);
  const presetsSpy = vi.spyOn(bridge, "listPresets").mockResolvedValue(presets);
  return { infoSpy, presetsSpy };
}
