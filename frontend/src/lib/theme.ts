import { DEFAULT_LOCALE, normalizeLocale, type Locale } from "./i18n";

export type ThemeMode = "light" | "blush" | "dark";
export type FontSizePreset = "compact" | "default" | "large" | "xlarge";

export type ThemeConfig = {
  mode: ThemeMode;
  fontSize: FontSizePreset;
  accent: string;
  language: Locale;
  wallpaperDataUrl: string | null;
  wallpaperName: string | null;
  wallpaperScrim: number; // 0.40 to 0.92
  wallpaperBlur: number; // 0 to 18 px
};

export type AccentPreset = {
  id: string;
  label: string;
  hex: string;
};

export const THEME_MODES: { id: ThemeMode; label: string; previewBg: string; previewBorder: string }[] = [
  { id: "light", label: "Light", previewBg: "#ffffff", previewBorder: "#d8d6d0" },
  { id: "blush", label: "Blush", previewBg: "#fdf5f7", previewBorder: "#e8cfd6" },
  { id: "dark", label: "Dark", previewBg: "#111318", previewBorder: "#272c38" },
];

export const FONT_SIZE_PRESETS: { id: FontSizePreset; label: string; px: number }[] = [
  { id: "compact", label: "Compact", px: 13.5 },
  { id: "default", label: "Default", px: 15 },
  { id: "large", label: "Large", px: 16.5 },
  { id: "xlarge", label: "Extra large", px: 18 },
];

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "prussian", label: "Prussian Indigo", hex: "#274c77" },
  { id: "steel", label: "Steel Blue", hex: "#2563eb" },
  { id: "rose", label: "Blush Rose", hex: "#d4547c" },
  { id: "sage", label: "Sage", hex: "#2f855a" },
  { id: "violet", label: "Iris", hex: "#6d5ce7" },
  { id: "ochre", label: "Amber", hex: "#b87424" },
  { id: "slate", label: "Graphite", hex: "#475569" },
];

export const DEFAULT_THEME: ThemeConfig = {
  mode: "light",
  fontSize: "default",
  accent: "#274c77",
  language: DEFAULT_LOCALE,
  wallpaperDataUrl: null,
  wallpaperName: null,
  wallpaperScrim: 0.72,
  wallpaperBlur: 0,
};

const STORAGE_KEY = "kustos.theme.v2";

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
  const hoverRgb = isDark ? mixRgb(rgb, [255, 255, 255], 0.12) : mixRgb(rgb, [0, 0, 0], 0.1);
  const lum = relativeLuminance(rgb[0], rgb[1], rgb[2]);
  const textTintRgb = isDark
    ? lum < 0.28
      ? mixRgb(rgb, [255, 255, 255], 0.38)
      : rgb
    : lum > 0.38
      ? mixRgb(rgb, [0, 0, 0], 0.25)
      : rgb;
  const onAccent = lum > 0.45 ? "#111316" : "#ffffff";

  root.dataset.theme = theme.mode;

  const fontPreset = FONT_SIZE_PRESETS.find((p) => p.id === theme.fontSize) ?? FONT_SIZE_PRESETS[1];
  root.style.setProperty("--font-base", `${fontPreset.px}px`);

  root.style.setProperty("--accent", theme.accent);
  root.style.setProperty("--theme-accent", theme.accent);
  root.style.setProperty("--accent-hover", toHex(...hoverRgb));
  root.style.setProperty("--accent-text", toHex(...textTintRgb));
  root.style.setProperty("--accent-on", onAccent);
  root.style.setProperty(
    "--accent-soft",
    `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${isDark ? 0.15 : 0.1})`,
  );
  root.style.setProperty(
    "--ui-focus",
    `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${isDark ? 0.58 : 0.45})`,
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
