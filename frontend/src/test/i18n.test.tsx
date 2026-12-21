import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import settingsSrc from "../features/settings/SettingsPage.tsx?raw";
import overviewSrc from "../features/overview/OverviewPage.tsx?raw";
import rulesSrc from "../features/rules/RulesPage.tsx?raw";
import {
  DEFAULT_LOCALE,
  LOCALE_OPTIONS,
  TRANSLATIONS,
  normalizeLocale,
  translate,
  type Locale,
} from "../lib/i18n";
import { enGB, type TranslationKey } from "../lib/i18n/en-GB";
import { formatDateTime, formatNumber } from "../lib/format";
import { installMockBridge } from "./mockBridge";
import App from "../app/App";

describe("Multilingual UI (i18n)", () => {
  it("keeps complete, non-empty keys across all 5 locales and non-Latin locales translated", () => {
    const keys = Object.keys(enGB) as TranslationKey[];
    expect(LOCALE_OPTIONS.map((o) => o.id)).toEqual([
      "en-GB",
      "en-US",
      "zh-CN",
      "de-DE",
      "ja-JP",
    ]);
    for (const locale of Object.keys(TRANSLATIONS) as Locale[]) {
      for (const key of keys) {
        expect(TRANSLATIONS[locale][key], `${locale}:${key}`).toBeTruthy();
      }
    }
    // Non-Latin locales must differ from en-GB on core UI chrome keys.
    const coreKeys: TranslationKey[] = [
      "nav.overview",
      "nav.history",
      "nav.settings",
      "settings.scope.title",
      "settings.execution.title",
      "rules.presets",
      "storage.title",
    ];
    for (const key of coreKeys) {
      expect(TRANSLATIONS["zh-CN"][key]).not.toBe(enGB[key]);
      expect(TRANSLATIONS["ja-JP"][key]).not.toBe(enGB[key]);
    }
  });

  it("guards Settings, Overview, and Rules pages against unwrapped static h3 headings", () => {
    const guarded: [string, string][] = [
      ["SettingsPage.tsx", settingsSrc],
      ["OverviewPage.tsx", overviewSrc],
      ["RulesPage.tsx", rulesSrc],
    ];
    const staticH3 = /<h3>\s*[A-Za-z][^<{]*<\/h3>/g;
    for (const [name, source] of guarded) {
      const matches = source.match(staticH3) ?? [];
      expect(matches, `Unwrapped <h3> in ${name}: ${matches.join(", ")}`).toEqual([]);
    }
  });

  it("formats dates and numbers with Intl using the active locale", () => {
    expect(formatNumber(12345, "de-DE")).toMatch(/12\.345|12 345/);
    expect(formatDateTime("2026-12-21T08:30:00Z", "en-GB")).not.toBe("—");
    expect(formatDateTime("2026-12-21T08:30:00Z", "ja-JP")).not.toBe("—");
  });

  it("supports BrE default, AmE spelling overrides, aliases, and interpolation", () => {
    expect(normalizeLocale(undefined)).toBe(DEFAULT_LOCALE);
    expect(normalizeLocale("uk")).toBe("en-GB");
    expect(normalizeLocale("us")).toBe("en-US");
    expect(normalizeLocale("zh")).toBe("zh-CN");
    expect(normalizeLocale("de")).toBe("de-DE");
    expect(normalizeLocale("ja")).toBe("ja-JP");

    expect(translate("en-GB", "action.analyse")).toBe("Analyse");
    expect(translate("en-US", "action.analyse")).toBe("Analyze");
    expect(translate("zh-CN", "nav.overview")).toBe("概览");
    expect(translate("de-DE", "nav.overview")).toBe("Übersicht");
    expect(translate("ja-JP", "nav.overview")).toBe("概要");
    expect(translate("en-GB", "msg.languageChanged", { lang: "Deutsch" })).toBe(
      "Language set to Deutsch",
    );
  });

  it("switches UI language from Settings -> Appearance and persists via SetAppearance", async () => {
    window.localStorage.clear();
    const { setAppearanceSpy } = installMockBridge();
    render(<App />);

    await screen.findByRole("button", { name: "Overview" });

    // Open Settings -> Appearance and switch to Deutsch
    fireEvent.click(screen.getByRole("button", { name: /^Settings$/i }));
    const deutschBtn = await screen.findByRole("button", { name: "Deutsch" });
    fireEvent.click(deutschBtn);

    await waitFor(() => {
      expect(document.documentElement.lang).toBe("de-DE");
      expect(screen.getByRole("button", { name: "Übersicht" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Verlauf" })).toBeTruthy();
    });

    expect(setAppearanceSpy).toHaveBeenCalledWith(
      expect.objectContaining({ language: "de-DE" }),
    );
  });
});
