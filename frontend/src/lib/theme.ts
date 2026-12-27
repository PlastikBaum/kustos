import { DEFAULT_LOCALE, normalizeLocale, type Locale } from "./i18n";

export type ThemeMode = "light" | "blush" | "dark";
export type FontSizePreset = "compact" | "default" | "large" | "xlarge";
export type UIMode = "everyday" | "power";
export type ControlStyle = "sharp" | "soft" | "flat";
export type DensityPreset = "compact" | "standard";
export type SafeCleanupMode = "direct" | "quarantine";

export type ShortcutMap = {
  focusCmd: string;
  toggleConsole: string;
  newScan: string;
  toggleRail: string;
  openSettings: string;
  refresh: string;
};

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  focusCmd: "Ctrl+Shift+P",
  toggleConsole: "Ctrl+`",
  newScan: "Ctrl+T",
  toggleRail: "Ctrl+B",
  openSettings: "Ctrl+,",
  refresh: "Ctrl+R",
};

export function parseShortcuts(raw?: string): ShortcutMap {
  if (!raw || !raw.trim()) {
    return { ...DEFAULT_SHORTCUTS };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    return {
      focusCmd: typeof parsed.focusCmd === "string" && parsed.focusCmd.trim() ? parsed.focusCmd.trim() : DEFAULT_SHORTCUTS.focusCmd,
      toggleConsole: typeof parsed.toggleConsole === "string" && parsed.toggleConsole.trim() ? parsed.toggleConsole.trim() : DEFAULT_SHORTCUTS.toggleConsole,
      newScan: typeof parsed.newScan === "string" && parsed.newScan.trim() ? parsed.newScan.trim() : DEFAULT_SHORTCUTS.newScan,
      toggleRail: typeof parsed.toggleRail === "string" && parsed.toggleRail.trim() ? parsed.toggleRail.trim() : DEFAULT_SHORTCUTS.toggleRail,
      openSettings: typeof parsed.openSettings === "string" && parsed.openSettings.trim() ? parsed.openSettings.trim() : DEFAULT_SHORTCUTS.openSettings,
      refresh: typeof parsed.refresh === "string" && parsed.refresh.trim() ? parsed.refresh.trim() : DEFAULT_SHORTCUTS.refresh,
    };
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function formatKeyCombo(event: KeyboardEvent | React.KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");

  let key = event.key;
  if (event.code === "Backquote") {
    key = "`";
  } else if (event.code && /^Key([A-Z])$/.test(event.code)) {
    key = event.code.slice(3);
  } else if (event.code && /^Digit([0-9])$/.test(event.code)) {
    key = event.code.slice(5);
  } else if (key.length === 1) {
    key = key.toUpperCase();
  }
  parts.push(key);
  return parts.join("+");
}

export function matchesShortcut(event: KeyboardEvent, binding: string): boolean {
  const combo = formatKeyCombo(event);
  return combo !== null && combo.toLowerCase() === binding.trim().toLowerCase();
}

export type ThemeConfig = {
  mode: ThemeMode;
  fontSize: FontSizePreset;
  accent: string;
  language: Locale;
  wallpaperDataUrl: string | null;
  wallpaperName: string | null;
  wallpaperScrim: number; // 0.40 to 0.92
  wallpaperBlur: number; // 0 to 18 px
  uiMode: UIMode;
  modeChosen: boolean;
  controlStyle: ControlStyle;
  density: DensityPreset;
  safeCleanupMode: SafeCleanupMode;
  dockLayout: string;
  shortcuts: string;
  activityBarHidden: boolean;
};

export type AccentPreset = {
  id: string;
  label: string;
  hex: string;
};

export const THEME_MODES: { id: ThemeMode; label: string; previewBg: string; previewBorder: string }[] = [
  { id: "light", label: "Light", previewBg: "#f7f8fa", previewBorder: "#cdd4df" },
  { id: "blush", label: "Blush", previewBg: "#fdf5f7", previewBorder: "#e8cfd6" },
  { id: "dark", label: "Dark", previewBg: "#1c1f25", previewBorder: "#3b4352" },
];

export const FONT_SIZE_PRESETS: { id: FontSizePreset; label: string; px: number }[] = [
  { id: "compact", label: "Compact", px: 13.5 },
  { id: "default", label: "Default", px: 15 },
  { id: "large", label: "Large", px: 16.5 },
  { id: "xlarge", label: "Extra large", px: 18 },
];

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "steel", label: "Cobalt Blue", hex: "#2563eb" },
  { id: "prussian", label: "Prussian Indigo", hex: "#274c77" },
  { id: "rose", label: "Blush Rose", hex: "#d4547c" },
  { id: "sage", label: "Sage", hex: "#2f855a" },
  { id: "violet", label: "Iris", hex: "#6d5ce7" },
  { id: "ochre", label: "Amber", hex: "#b87424" },
  { id: "slate", label: "Graphite", hex: "#475569" },
];

export const DEFAULT_THEME: ThemeConfig = {
  mode: "light",
  fontSize: "default",
  accent: "#2563eb",
  language: DEFAULT_LOCALE,
  wallpaperDataUrl: null,
  wallpaperName: null,
  wallpaperScrim: 0.72,
  wallpaperBlur: 0,
  uiMode: "everyday",
  modeChosen: false,
  controlStyle: "sharp",
  density: "compact",
  safeCleanupMode: "direct",
  dockLayout: "",
  shortcuts: "",
  activityBarHidden: false,
};

const STORAGE_KEY = "kustos.theme.v2";

export function detectSystemLocale(): Locale {
  try {
    const candidates =
      typeof navigator !== "undefined"
        ? [...(navigator.languages ?? []), navigator.language].filter(Boolean)
        : [];
    for (const raw of candidates) {
      const lower = raw.trim().toLowerCase();
      if (lower.startsWith("zh")) return "zh-CN";
      if (lower.startsWith("de")) return "de-DE";
      if (lower.startsWith("ja")) return "ja-JP";
      if (lower === "en-us") return "en-US";
      if (lower.startsWith("en")) return "en-GB";
    }
  } catch {
    // Fallback to default locale.
  }
  return DEFAULT_LOCALE;
}

export function detectSystemThemeMode(): ThemeMode {
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        return "dark";
      }
    }
  } catch {
    // Fallback to light mode.
  }
  return "light";
}

export function hasStoredTheme(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [37, 99, 235];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((channel) => clampByte(channel).toString(16).padStart(2, "0"))
      .join("")
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weight: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * weight,
    a[1] + (b[1] - a[1]) * weight,
    a[2] + (b[2] - a[2]) * weight,
  ];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const linear = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function isValidMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "blush" || value === "dark";
}

function isValidFontSize(value: unknown): value is FontSizePreset {
  return value === "compact" || value === "default" || value === "large" || value === "xlarge";
}

function isValidUIMode(value: unknown): value is UIMode {
  return value === "everyday" || value === "power";
}

function isValidControlStyle(value: unknown): value is ControlStyle {
  return value === "sharp" || value === "soft" || value === "flat";
}

function isValidDensity(value: unknown): value is DensityPreset {
  return value === "compact" || value === "standard";
}

function isValidSafeCleanupMode(value: unknown): value is SafeCleanupMode {
  return value === "direct" || value === "quarantine";
}

export function loadTheme(): ThemeConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_THEME };
    }
    const parsed = JSON.parse(raw) as Partial<ThemeConfig>;
    return {
      mode: isValidMode(parsed.mode) ? parsed.mode : DEFAULT_THEME.mode,
      fontSize: isValidFontSize(parsed.fontSize) ? parsed.fontSize : DEFAULT_THEME.fontSize,
      accent:
        typeof parsed.accent === "string" && /^#[0-9a-fA-F]{3,6}$/.test(parsed.accent)
          ? parsed.accent
          : DEFAULT_THEME.accent,
      language: normalizeLocale(parsed.language),
      wallpaperDataUrl:
        typeof parsed.wallpaperDataUrl === "string" && parsed.wallpaperDataUrl.startsWith("data:image/")
          ? parsed.wallpaperDataUrl
          : null,
      wallpaperName: typeof parsed.wallpaperName === "string" ? parsed.wallpaperName : null,
      wallpaperScrim:
        typeof parsed.wallpaperScrim === "number" && Number.isFinite(parsed.wallpaperScrim)
          ? Math.max(0.4, Math.min(0.92, parsed.wallpaperScrim))
          : DEFAULT_THEME.wallpaperScrim,
      wallpaperBlur:
        typeof parsed.wallpaperBlur === "number" && Number.isFinite(parsed.wallpaperBlur)
          ? Math.max(0, Math.min(18, parsed.wallpaperBlur))
          : DEFAULT_THEME.wallpaperBlur,
      uiMode: isValidUIMode(parsed.uiMode) ? parsed.uiMode : DEFAULT_THEME.uiMode,
      modeChosen: Boolean(parsed.modeChosen),
      controlStyle: isValidControlStyle(parsed.controlStyle) ? parsed.controlStyle : DEFAULT_THEME.controlStyle,
      density: isValidDensity(parsed.density) ? parsed.density : DEFAULT_THEME.density,
      safeCleanupMode: isValidSafeCleanupMode(parsed.safeCleanupMode)
        ? parsed.safeCleanupMode
        : DEFAULT_THEME.safeCleanupMode,
      dockLayout: typeof parsed.dockLayout === "string" ? parsed.dockLayout : "",
      shortcuts: typeof parsed.shortcuts === "string" ? parsed.shortcuts : "",
      activityBarHidden: Boolean(parsed.activityBarHidden),
    };
  } catch {
    return { ...DEFAULT_THEME };
  }
}

export function saveTheme(theme: ThemeConfig): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
    return true;
  } catch {
    return false;
  }
}

export function normalizeTheme(partial: {
  mode?: string;
  fontSize?: string;
  accent?: string;
  language?: string;
  wallpaperDataUrl?: string | null;
  wallpaperName?: string | null;
  wallpaperScrim?: number;
  wallpaperBlur?: number;
  uiMode?: string;
  modeChosen?: boolean;
  controlStyle?: string;
  density?: string;
  safeCleanupMode?: string;
  dockLayout?: string;
  shortcuts?: string;
  activityBarHidden?: boolean;
}): ThemeConfig {
  return {
    mode: isValidMode(partial.mode) ? partial.mode : DEFAULT_THEME.mode,
    fontSize: isValidFontSize(partial.fontSize) ? partial.fontSize : DEFAULT_THEME.fontSize,
    accent:
      typeof partial.accent === "string" && /^#[0-9a-fA-F]{3,6}$/.test(partial.accent)
        ? partial.accent
        : DEFAULT_THEME.accent,
    language: normalizeLocale(partial.language),
    wallpaperDataUrl:
      typeof partial.wallpaperDataUrl === "string" && partial.wallpaperDataUrl.startsWith("data:image/")
        ? partial.wallpaperDataUrl
        : null,
    wallpaperName:
      typeof partial.wallpaperName === "string" && partial.wallpaperName.trim().length > 0
        ? partial.wallpaperName
        : null,
    wallpaperScrim:
      typeof partial.wallpaperScrim === "number" && Number.isFinite(partial.wallpaperScrim)
        ? Math.max(0.4, Math.min(0.92, partial.wallpaperScrim))
        : DEFAULT_THEME.wallpaperScrim,
    wallpaperBlur:
      typeof partial.wallpaperBlur === "number" && Number.isFinite(partial.wallpaperBlur)
        ? Math.max(0, Math.min(18, partial.wallpaperBlur))
        : DEFAULT_THEME.wallpaperBlur,
    uiMode: isValidUIMode(partial.uiMode) ? partial.uiMode : DEFAULT_THEME.uiMode,
    modeChosen: Boolean(partial.modeChosen),
    controlStyle: isValidControlStyle(partial.controlStyle) ? partial.controlStyle : DEFAULT_THEME.controlStyle,
    density: isValidDensity(partial.density) ? partial.density : DEFAULT_THEME.density,
    safeCleanupMode: isValidSafeCleanupMode(partial.safeCleanupMode)
      ? partial.safeCleanupMode
      : DEFAULT_THEME.safeCleanupMode,
    dockLayout: typeof partial.dockLayout === "string" ? partial.dockLayout : "",
    shortcuts: typeof partial.shortcuts === "string" ? partial.shortcuts : "",
    activityBarHidden: Boolean(partial.activityBarHidden),
  };
}

export function isDefaultTheme(theme: ThemeConfig): boolean {
  return (
    theme.mode === DEFAULT_THEME.mode &&
    theme.fontSize === DEFAULT_THEME.fontSize &&
    theme.accent.toLowerCase() === DEFAULT_THEME.accent.toLowerCase() &&
    theme.language === DEFAULT_THEME.language &&
    theme.wallpaperDataUrl === DEFAULT_THEME.wallpaperDataUrl &&
    theme.wallpaperName === DEFAULT_THEME.wallpaperName &&
    Math.abs(theme.wallpaperScrim - DEFAULT_THEME.wallpaperScrim) < 0.001 &&
    theme.wallpaperBlur === DEFAULT_THEME.wallpaperBlur
  );
}

export function applyTheme(theme: ThemeConfig): void {
  const root = document.documentElement;
  const isDark = theme.mode === "dark";
  const rgb = parseHex(theme.accent);
  const lum = relativeLuminance(rgb[0], rgb[1], rgb[2]);
  const darkAccentRgb =
    isDark && lum < 0.24 ? mixRgb(rgb, [145, 195, 255], 0.32) : rgb;
  const effectiveAccent = isDark ? toHex(...darkAccentRgb) : theme.accent;
  const hoverRgb = isDark
    ? mixRgb(darkAccentRgb, [255, 255, 255], 0.14)
    : mixRgb(rgb, [0, 0, 0], 0.1);
  const textTintRgb = isDark
    ? mixRgb(darkAccentRgb, [255, 255, 255], 0.34)
    : lum > 0.38
      ? mixRgb(rgb, [0, 0, 0], 0.22)
      : rgb;
  const onAccent = lum > 0.45 ? "#111316" : "#ffffff";

  root.dataset.theme = theme.mode;
  root.dataset.uiMode = theme.uiMode;
  root.dataset.style = theme.controlStyle;
  root.dataset.density = theme.density;

  const fontPreset = FONT_SIZE_PRESETS.find((p) => p.id === theme.fontSize) ?? FONT_SIZE_PRESETS[1];
  root.style.setProperty("--font-base", `${fontPreset.px}px`);

  root.style.setProperty("--accent", effectiveAccent);
  root.style.setProperty("--theme-accent", effectiveAccent);
  root.style.setProperty("--accent-hover", toHex(...hoverRgb));
  root.style.setProperty("--accent-text", toHex(...textTintRgb));
  root.style.setProperty("--accent-on", onAccent);
  root.style.setProperty(
    "--accent-soft",
    `rgba(${Math.round(darkAccentRgb[0])}, ${Math.round(darkAccentRgb[1])}, ${Math.round(darkAccentRgb[2])}, ${isDark ? 0.18 : 0.11})`,
  );
  root.style.setProperty(
    "--ui-focus",
    `rgba(${Math.round(darkAccentRgb[0])}, ${Math.round(darkAccentRgb[1])}, ${Math.round(darkAccentRgb[2])}, ${isDark ? 0.56 : 0.42})`,
  );

  if (theme.wallpaperDataUrl) {
    root.dataset.hasWallpaper = "true";
    root.style.setProperty("--wallpaper-image", `url("${theme.wallpaperDataUrl}")`);
    const scrimBase =
      theme.mode === "dark"
        ? "16, 17, 19"
        : theme.mode === "blush"
          ? "253, 245, 247"
          : "252, 253, 255";
    root.style.setProperty(
      "--wallpaper-scrim",
      `rgba(${scrimBase}, ${theme.wallpaperScrim.toFixed(2)})`,
    );
    root.style.setProperty("--wallpaper-blur", `${theme.wallpaperBlur}px`);
  } else {
    delete root.dataset.hasWallpaper;
    root.style.setProperty("--wallpaper-image", "none");
    root.style.setProperty("--wallpaper-scrim", "transparent");
    root.style.setProperty("--wallpaper-blur", "0px");
  }
}

/**
 * Reads an image file and scales it down to fit localStorage safely while
 * preserving visual quality on desktop displays.
 */
export function readWallpaperFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Please choose an image file (PNG, JPG, WebP, etc.)."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image file."));
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl) {
        reject(new Error("Selected image file was empty."));
        return;
      }

      if (file.size <= 1_500_000) {
        resolve(rawUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const maxDim = 1920;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}
