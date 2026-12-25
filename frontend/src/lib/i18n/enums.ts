import type { Locale } from "./types";

const RISK_LABELS: Record<Locale, Record<string, string>> = {
  "en-GB": { safe: "Safe", caution: "Caution", dangerous: "Dangerous", protected: "Protected" },
  "en-US": { safe: "Safe", caution: "Caution", dangerous: "Dangerous", protected: "Protected" },
  "zh-CN": { safe: "安全", caution: "谨慎", dangerous: "高危", protected: "受保护" },
  "de-DE": { safe: "Sicher", caution: "Vorsicht", dangerous: "Gefährlich", protected: "Geschützt" },
  "ja-JP": { safe: "安全", caution: "注意", dangerous: "危険", protected: "保護済み" },
};

const STATUS_LABELS: Record<Locale, Record<string, string>> = {
  "en-GB": {
    completed: "Completed",
    running: "Running",
    pending: "Pending",
    failed: "Failed",
    cancelled: "Cancelled",
    canceled: "Cancelled",
    partial: "Partial",
    restored: "Restored",
    skipped: "Skipped",
    ok: "OK",
  },
  "en-US": {
    completed: "Completed",
    running: "Running",
    pending: "Pending",
    failed: "Failed",
    cancelled: "Canceled",
    canceled: "Canceled",
    partial: "Partial",
    restored: "Restored",
    skipped: "Skipped",
    ok: "OK",
  },
  "zh-CN": {
    completed: "已完成",
    running: "运行中",
    pending: "等待中",
    failed: "失败",
    cancelled: "已取消",
    canceled: "已取消",
    partial: "部分完成",
    restored: "已恢复",
    skipped: "已跳过",
    ok: "正常",
  },
  "de-DE": {
    completed: "Abgeschlossen",
    running: "Läuft",
    pending: "Ausstehend",
    failed: "Fehlgeschlagen",
    cancelled: "Abgebrochen",
    canceled: "Abgebrochen",
    partial: "Teilweise",
    restored: "Wiederhergestellt",
    skipped: "Übersprungen",
    ok: "OK",
  },
  "ja-JP": {
    completed: "完了",
    running: "実行中",
    pending: "待機中",
    failed: "失敗",
    cancelled: "キャンセル済み",
    canceled: "キャンセル済み",
    partial: "一部完了",
    restored: "復元済み",
    skipped: "スキップ",
    ok: "正常",
  },
};

const STRATEGY_LABELS: Record<Locale, Record<string, string>> = {
  "en-GB": { quarantine: "Kustos quarantine", "recycle-bin": "Recycle Bin", delete: "Permanent delete" },
  "en-US": { quarantine: "Kustos quarantine", "recycle-bin": "Recycle Bin", delete: "Permanent delete" },
  "zh-CN": { quarantine: "Kustos 隔离区", "recycle-bin": "回收站", delete: "永久删除" },
  "de-DE": { quarantine: "Kustos-Quarantäne", "recycle-bin": "Papierkorb", delete: "Endgültig löschen" },
  "ja-JP": { quarantine: "Kustos 隔離領域", "recycle-bin": "ごみ箱", delete: "完全削除" },
};

const CATEGORY_LABELS: Record<Locale, Record<string, string>> = {
  "en-GB": {
    system: "System",
    games: "Games",
    apps: "Apps",
    dev: "Dev & Caches",
    media: "Media",
    docs: "Documents",
    archives: "Archives",
    caches: "Caches & Logs",
    video: "Video",
    audio: "Audio",
    images: "Images",
    packages: "Packages",
    data: "Models & Data",
    design: "3D & Design",
    binaries: "Binaries",
    other: "Other",
  },
  "en-US": {
    system: "System",
    games: "Games",
    apps: "Apps",
    dev: "Dev & Caches",
    media: "Media",
    docs: "Documents",
    archives: "Archives",
    caches: "Caches & Logs",
    video: "Video",
    audio: "Audio",
    images: "Images",
    packages: "Packages",
    data: "Models & Data",
    design: "3D & Design",
    binaries: "Binaries",
    other: "Other",
  },
  "zh-CN": {
    system: "系统文件",
    games: "游戏",
    apps: "应用程序",
    dev: "开发与缓存",
    media: "媒体",
    docs: "文档",
    archives: "压缩包",
    caches: "缓存与日志",
    video: "视频",
    audio: "音频",
    images: "图片",
    packages: "安装包",
    data: "模型与数据",
    design: "3D 与设计",
    binaries: "二进制程序",
    other: "其他",
  },
  "de-DE": {
    system: "System",
    games: "Spiele",
    apps: "Programme",
    dev: "Entwicklung & Caches",
    media: "Medien",
    docs: "Dokumente",
    archives: "Archive",
    caches: "Caches & Protokolle",
    video: "Video",
    audio: "Audio",
    images: "Bilder",
    packages: "Pakete",
    data: "Modelle & Daten",
    design: "3D & Design",
    binaries: "Binärdateien",
    other: "Sonstiges",
  },
  "ja-JP": {
    system: "システム",
    games: "ゲーム",
    apps: "アプリ",
    dev: "開発とキャッシュ",
    media: "メディア",
    docs: "ドキュメント",
    archives: "アーカイブ",
    caches: "キャッシュとログ",
    video: "動画",
    audio: "音声",
    images: "画像",
    packages: "パッケージ",
    data: "モデルとデータ",
    design: "3D・デザイン",
    binaries: "バイナリ",
    other: "その他",
  },
};

function cap(raw: string): string {
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
}

export function translateRisk(locale: Locale, risk: string): string {
  const key = (risk ?? "").toLowerCase();
  return RISK_LABELS[locale]?.[key] ?? RISK_LABELS["en-GB"][key] ?? cap(risk);
}

export function translateStatus(locale: Locale, status: string): string {
  const key = (status ?? "").toLowerCase();
  return STATUS_LABELS[locale]?.[key] ?? STATUS_LABELS["en-GB"][key] ?? cap(status);
}

export function translateStrategy(locale: Locale, strategy: string): string {
  const key = (strategy ?? "").toLowerCase();
  return STRATEGY_LABELS[locale]?.[key] ?? STRATEGY_LABELS["en-GB"][key] ?? cap(strategy);
}

export function translateCategory(locale: Locale, id: string, fallback?: string): string {
  const key = (id ?? "").toLowerCase();
  if ((locale === "en-GB" || locale === "en-US") && fallback) {
    return fallback;
  }
  return CATEGORY_LABELS[locale]?.[key] ?? fallback ?? cap(id);
}

const RELOCATION_LABELS: Record<Locale, Record<string, { name: string; rationale: string }>> = {
  "en-GB": {},
  "en-US": {},
  "zh-CN": {
    "reloc.npm": { name: "npm 缓存", rationale: "将后续 npm 下载缓存迁出 C 盘，不影响已安装项目。" },
    "reloc.pnpm": { name: "pnpm 存储库", rationale: "将 pnpm 的内容寻址包存储迁移至空间更大的磁盘。" },
    "reloc.pip": { name: "pip 缓存", rationale: "将 Python wheel 下载缓存存放到其他磁盘以保持 C 盘整洁。" },
    "reloc.uv": { name: "uv 缓存", rationale: "将 uv Python 包缓存重定向出 C 盘。" },
    "reloc.go-mod": { name: "Go 模块缓存", rationale: "将已下载的 Go 模块迁出 C 盘，同时保持 Go 构建速度。" },
    "reloc.go-build": { name: "Go 构建缓存", rationale: "将 Go 编译生成的构建产物移出系统盘。" },
    "reloc.cargo": { name: "Cargo (Rust) 缓存", rationale: "将 Rust crates 与注册表缓存迁移至空间更充裕的磁盘。" },
    "reloc.gradle": { name: "Gradle 缓存", rationale: "将 JVM / Android Gradle wrapper 与依赖缓存迁出 C 盘。" },
    "reloc.nuget": { name: "NuGet 全局包缓存", rationale: "迁移 .NET NuGet 全局包而不破坏项目还原。" },
    "reloc.huggingface": { name: "Hugging Face 模型缓存", rationale: "AI 模型权重通常占用数十 GB，建议存放在副盘。" },
    "reloc.ollama": { name: "Ollama 模型", rationale: "本地大模型权重增长迅速，可通过 OLLAMA_MODELS 安全迁移。" },
  },
  "de-DE": {
    "reloc.npm": { name: "npm-Cache", rationale: "Verschiebt künftige npm-Downloads von Laufwerk C, ohne bestehende Projekte zu beeinträchtigen." },
    "reloc.pnpm": { name: "pnpm-Store", rationale: "Verlegt den inhaltsadressierten pnpm-Paketstore auf ein größeres Laufwerk." },
    "reloc.pip": { name: "pip-Cache", rationale: "Speichert Python-Wheel-Downloads auf einem anderen Laufwerk, um Laufwerk C freizuhalten." },
    "reloc.uv": { name: "uv-Cache", rationale: "Leitet uv-Python-Paketcaches von Laufwerk C um." },
    "reloc.go-mod": { name: "Go-Modulcache", rationale: "Verschiebt geladene Go-Module von Laufwerk C bei gleichbleibender Build-Geschwindigkeit." },
    "reloc.go-build": { name: "Go-Build-Cache", rationale: "Hält kompilierte Go-Build-Artefakte vom Systemlaufwerk fern." },
    "reloc.cargo": { name: "Cargo-Cache (Rust)", rationale: "Verlegt Rust-Crates und Registry-Caches auf ein Laufwerk mit mehr Platz." },
    "reloc.gradle": { name: "Gradle-Cache", rationale: "Verschiebt JVM-/Android-Gradle-Wrapper und Abhängigkeiten von Laufwerk C." },
    "reloc.nuget": { name: "Globale NuGet-Pakete", rationale: "Verlegt .NET-NuGet-Pakete, ohne Projektwiederherstellungen zu stören." },
    "reloc.huggingface": { name: "Hugging-Face-Modellcache", rationale: "KI-Modellgewichte belegen oft dutzende Gigabyte und liegen besser auf einem Zweitlaufwerk." },
    "reloc.ollama": { name: "Ollama-Modelle", rationale: "Lokale LLM-Gewichte wachsen schnell und lassen sich sicher über OLLAMA_MODELS verlegen." },
  },
  "ja-JP": {
    "reloc.npm": { name: "npm キャッシュ", rationale: "既存プロジェクトを壊さずに今後の npm ダウンロードを C ドライブ外へ移行します。" },
    "reloc.pnpm": { name: "pnpm ストア", rationale: "pnpm のパッケージストアを空き容量の大きいドライブへ移行します。" },
    "reloc.pip": { name: "pip キャッシュ", rationale: "Python wheel のキャッシュを別ドライブに保存して C ドライブの空きを保ちます。" },
    "reloc.uv": { name: "uv キャッシュ", rationale: "uv の Python パッケージキャッシュを C ドライブ外へ向けます。" },
    "reloc.go-mod": { name: "Go モジュールキャッシュ", rationale: "ビルド速度を保ったまま Go モジュールキャッシュを C ドライブ外へ移します。" },
    "reloc.go-build": { name: "Go ビルドキャッシュ", rationale: "Go のコンパイル生成物をシステムドライブから分離します。" },
    "reloc.cargo": { name: "Cargo (Rust) キャッシュ", rationale: "Rust のクレートとレジストリキャッシュを余裕のあるドライブへ移行します。" },
    "reloc.gradle": { name: "Gradle キャッシュ", rationale: "JVM / Android の Gradle ラッパーと依存キャッシュを C ドライブ外へ移します。" },
    "reloc.nuget": { name: "NuGet グローバルパッケージ", rationale: "プロジェクト復元を壊さずに .NET NuGet パッケージを移行します。" },
    "reloc.huggingface": { name: "Hugging Face モデルキャッシュ", rationale: "AI モデルの重みは数十 GB に及ぶため、別ドライブへの保存が適しています。" },
    "reloc.ollama": { name: "Ollama モデル", rationale: "ローカル LLM の重みは増大しやすいため、OLLAMA_MODELS で安全に移行できます。" },
  },
};

export function translateRelocation(
  locale: Locale,
  id: string,
  fallbackName: string,
  fallbackRationale: string,
): { name: string; rationale: string } {
  const entry = RELOCATION_LABELS[locale]?.[id];
  if (entry) {
    return entry;
  }
  return { name: fallbackName, rationale: fallbackRationale };
}
