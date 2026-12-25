import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { enGB, type TranslationKey, type TranslationMap } from "./en-GB";
import { enUS } from "./en-US";
import { zhCN } from "./zh-CN";
import { deDE } from "./de-DE";
import { jaJP } from "./ja-JP";
import { DEFAULT_LOCALE, LOCALE_OPTIONS, normalizeLocale, type Locale } from "./types";

export { DEFAULT_LOCALE, LOCALE_OPTIONS, isValidLocaleInput, normalizeLocale, type Locale, type LocaleOption } from "./types";
export type { TranslationKey, TranslationMap } from "./en-GB";
export { translateCategory, translateRelocation, translateRisk, translateStatus, translateStrategy } from "./enums";
export { translatePresetDesc, translatePresetName, translateRuleDesc, translateRuleName } from "./rules";

export const TRANSLATIONS: Record<Locale, TranslationMap> = {
  "en-GB": enGB,
  "en-US": enUS,
  "zh-CN": zhCN,
  "de-DE": deDE,
  "ja-JP": jaJP,
};

export function translate(
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const dict = TRANSLATIONS[locale] ?? enGB;
  let text = dict[key] ?? enGB[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return text;
}

export function localeDisplayName(locale: Locale): string {
  const found = LOCALE_OPTIONS.find((opt) => opt.id === locale);
  return found ? found.nativeLabel : locale;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key, vars) => translate(DEFAULT_LOCALE, key, vars),
});

export function I18nProvider({
  locale,
  onLocaleChange,
  children,
}: {
  locale: Locale;
  onLocaleChange: (next: Locale) => void;
  children: ReactNode;
}) {
  const safeLocale = normalizeLocale(locale);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = safeLocale;
    }
  }, [safeLocale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale: safeLocale,
      setLocale: onLocaleChange,
      t: (key, vars) => translate(safeLocale, key, vars),
    }),
    [safeLocale, onLocaleChange],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
