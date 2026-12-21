export type Locale = "en-GB" | "en-US" | "zh-CN" | "de-DE" | "ja-JP";

export interface LocaleOption {
  id: Locale;
  label: string;
  nativeLabel: string;
  shortAliases: string[];
}

export const DEFAULT_LOCALE: Locale = "en-GB";

export const LOCALE_OPTIONS: LocaleOption[] = [
  { id: "en-GB", label: "English (UK)", nativeLabel: "English (UK)", shortAliases: ["uk", "gb", "en-gb", "bre"] },
  { id: "en-US", label: "English (US)", nativeLabel: "English (US)", shortAliases: ["us", "en-us", "ame"] },
  { id: "zh-CN", label: "Simplified Chinese", nativeLabel: "简体中文", shortAliases: ["zh", "cn", "zh-cn", "chinese"] },
  { id: "de-DE", label: "German", nativeLabel: "Deutsch", shortAliases: ["de", "de-de", "german", "deutsch"] },
  { id: "ja-JP", label: "Japanese", nativeLabel: "日本語", shortAliases: ["ja", "jp", "ja-jp", "japanese"] },
];

export function normalizeLocale(input: unknown): Locale {
  if (typeof input !== "string") {
    return DEFAULT_LOCALE;
  }
  const clean = input.trim().toLowerCase();
  for (const opt of LOCALE_OPTIONS) {
    if (opt.id.toLowerCase() === clean || opt.shortAliases.includes(clean)) {
      return opt.id;
    }
  }
  return DEFAULT_LOCALE;
}

export function isValidLocaleInput(input: string): boolean {
  const clean = input.trim().toLowerCase();
  return LOCALE_OPTIONS.some(
    (opt) => opt.id.toLowerCase() === clean || opt.shortAliases.includes(clean),
  );
}
