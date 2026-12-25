import type { Locale } from "./types";

type RuleCopy = { name: string; desc: string };

const PRESET_COPY: Partial<Record<Locale, Record<string, RuleCopy>>> = {
  "zh-CN": {
    "builtin.core": { name: "核心 (Core)", desc: "保守的用户级清理规则，覆盖常见临时文件与浏览器缓存。" },
    "builtin.dev": { name: "开发 (Developer)", desc: "面向开发机的可重建包管理器与 IDE 缓存。" },
    "builtin.office": { name: "办公 (Office)", desc: "常见办公套件与协作工具产生的缓存。" },
  },
  "de-DE": {
    "builtin.core": { name: "Kern (Core)", desc: "Konservative Benutzer-Regeln für temporäre Dateien und Browser-Caches." },
    "builtin.dev": { name: "Entwicklung (Developer)", desc: "Wiederherstellbare Paketmanager- und IDE-Caches für Entwickler." },
    "builtin.office": { name: "Büro (Office)", desc: "Caches gängiger Office- und Kollaborations-Werkzeuge." },
  },
  "ja-JP": {
    "builtin.core": { name: "コア (Core)", desc: "一時ファイルやブラウザキャッシュ向けの保守的な標準ルール。" },
    "builtin.dev": { name: "開発 (Developer)", desc: "再生成可能なパッケージマネージャや IDE のキャッシュ。" },
    "builtin.office": { name: "オフィス (Office)", desc: "主要なオフィススイートやチャットツールのキャッシュ。" },
  },
};

const RULE_COPY: Partial<Record<Locale, Record<string, RuleCopy>>> = {
  "zh-CN": {
    "core.user-temp": { name: "用户临时文件", desc: "当前用户临时目录中超过 24 小时的文件；被占用的文件会自动跳过。" },
    "core.browser-chrome-cache": { name: "Chrome 缓存", desc: "仅匹配 Chrome 缓存目录；绝不匹配 Cookie、历史记录与登录会话。" },
    "core.browser-edge-cache": { name: "Edge 缓存", desc: "仅匹配 Microsoft Edge 缓存目录；绝不匹配配置文件数据。" },
    "core.browser-firefox-cache": { name: "Firefox 缓存", desc: "仅匹配 Firefox cache2 目录；绝不匹配书签、历史与配置数据。" },
    "core.crash-dumps": { name: "用户崩溃转储", desc: "超过 7 天的 Windows 用户态崩溃转储文件。" },
    "core.wer-reports": { name: "Windows 错误报告归档", desc: "本地 Windows 错误报告诊断归档与队列。" },
    "core.gpu-shader-cache": { name: "GPU 与 DirectX 着色器缓存", desc: "可重建的 DirectX、NVIDIA 与 AMD 着色器缓存，下次启动自动重建；默认关闭。" },
    "dev.npm-cache": { name: "npm 缓存", desc: "npm 下载缓存；如已自定义路径，请用 npm config get cache 确认。" },
    "dev.pip-cache": { name: "pip 缓存", desc: "Python pip 下载缓存。" },
    "dev.yarn-cache": { name: "Yarn v1 缓存", desc: "Yarn v1 全局缓存。" },
    "dev.uv-cache": { name: "uv 缓存", desc: "uv 包管理器缓存。" },
    "dev.nuget-http-cache": { name: "NuGet HTTP 缓存", desc: "仅清理 NuGet HTTP 下载缓存，不包含全局包存储目录。" },
    "dev.go-build-cache": { name: "Go 构建缓存", desc: "Go 编译器与测试构建缓存；不包含源码与模块下载。" },
    "dev.vscode-caches": { name: "VS Code 缓存", desc: "仅匹配 Electron 缓存；绝不匹配设置、扩展与用户数据。" },
    "dev.jetbrains-caches": { name: "JetBrains 缓存", desc: "JetBrains IDE 系统缓存，清理前请先关闭 IDE；下次启动自动重建。" },
    "dev.cargo-registry-cache": { name: "Cargo 仓库缓存", desc: "已下载的 Rust crate 归档与解压的索引源码。" },
    "dev.gradle-caches": { name: "Gradle 缓存", desc: "Gradle 依赖与构建缓存，下次构建时按需重新下载。" },
    "dev.go-mod-cache": { name: "Go 模块下载缓存", desc: "仅清理 Go 模块 zip 下载缓存，保留已解压的模块源码。" },
    "dev.pnpm-store": { name: "pnpm 全局存储", desc: "pnpm 内容寻址包存储；默认关闭，清理后项目可能需要重新 pnpm install。" },
    "dev.huggingface-cache": { name: "Hugging Face 模型缓存", desc: "Hugging Face Hub 下载的 AI 模型权重，体积较大；默认关闭。" },
    "office.office-file-cache": { name: "Office 文件缓存", desc: "Office 同步文件缓存；清理前需关闭 Office 应用。" },
    "office.teams-cache": { name: "Teams 缓存", desc: "经典版 Teams WebView 缓存。" },
    "office.onedrive-logs": { name: "OneDrive 日志", desc: "仅匹配诊断日志；清理前需先关闭 OneDrive。" },
    "office.teams-new-cache": { name: "新版 Teams WebView 缓存", desc: "新版 Microsoft Teams 的 WebView2 缓存目录；不匹配账号与登录状态。" },
    "office.electron-collab-caches": { name: "Discord、Slack 与 Notion 缓存", desc: "仅匹配 Electron 缓存与代码缓存目录；绝不匹配账号、令牌与本地数据库。" },
  },
  "de-DE": {
    "core.user-temp": { name: "Temporäre Benutzerdateien", desc: "Dateien im Benutzer-Temp-Ordner älter als 24 Stunden. Gesperrte Dateien werden übersprungen." },
    "core.browser-chrome-cache": { name: "Chrome-Cache", desc: "Nur Chrome-Cache-Ordner; Cookies, Verlauf und Sitzungen werden nie erfasst." },
    "core.browser-edge-cache": { name: "Edge-Cache", desc: "Nur Microsoft Edge-Cache-Ordner; Profildaten bleiben unberührt." },
    "core.browser-firefox-cache": { name: "Firefox-Cache", desc: "Nur Firefox-cache2-Ordner; Lesezeichen, Verlauf und Profil bleiben unberührt." },
    "core.crash-dumps": { name: "Benutzer-Absturzabbilder", desc: "Windows-Absturzabbilder (CrashDumps) älter als 7 Tage." },
    "core.wer-reports": { name: "Windows-Fehlerbericht-Archive", desc: "Lokale Windows Error Reporting-Diagnosearchive und Warteschlangen." },
    "core.gpu-shader-cache": { name: "GPU- & DirectX-Shader-Caches", desc: "Wiederherstellbare DirectX-, NVIDIA- und AMD-Shader-Caches; standardmäßig deaktiviert." },
    "dev.npm-cache": { name: "npm-Cache", desc: "Der npm-Download-Cache." },
    "dev.pip-cache": { name: "pip-Cache", desc: "Der pip-Download-Cache." },
    "dev.yarn-cache": { name: "Yarn-v1-Cache", desc: "Der globale Yarn-v1-Cache." },
    "dev.uv-cache": { name: "uv-Cache", desc: "Der uv-Paketcache." },
    "dev.nuget-http-cache": { name: "NuGet-HTTP-Cache", desc: "Nur der NuGet-HTTP-Download-Cache; der globale Paketspeicher bleibt unberührt." },
    "dev.go-build-cache": { name: "Go-Build-Cache", desc: "Go-Compiler- und Test-Build-Cache; Quellcode und Module bleiben unberührt." },
    "dev.vscode-caches": { name: "VS Code-Caches", desc: "Nur Electron-Caches; Einstellungen, Erweiterungen und Benutzerdaten bleiben unberührt." },
    "dev.jetbrains-caches": { name: "JetBrains-Caches", desc: "JetBrains-IDE-Systemcaches. IDEs vorher schließen; werden beim nächsten Start neu erstellt." },
    "dev.cargo-registry-cache": { name: "Cargo-Registry-Cache", desc: "Heruntergeladene Rust-Crate-Archive und entpackte Registry-Quellen." },
    "dev.gradle-caches": { name: "Gradle-Caches", desc: "Gradle-Abhängigkeits- und Build-Caches." },
    "dev.go-mod-cache": { name: "Go-Modul-Download-Cache", desc: "Nur der Go-Modul-Zip-Cache; entpackte Quellen bleiben unberührt." },
    "dev.pnpm-store": { name: "Globaler pnpm-Store", desc: "Inhaltsadressierter pnpm-Speicher; standardmäßig deaktiviert." },
    "dev.huggingface-cache": { name: "Hugging Face-Modellcache", desc: "Heruntergeladene KI-Modellgewichte im Hugging Face-Cache; standardmäßig deaktiviert." },
    "office.office-file-cache": { name: "Office-Dateicache", desc: "Office-Synchronisationscache; Office-Programme müssen zuvor geschlossen werden." },
    "office.teams-cache": { name: "Teams-Cache", desc: "WebView-Caches von Classic Teams." },
    "office.onedrive-logs": { name: "OneDrive-Protokolle", desc: "Nur Diagnoseprotokolle; OneDrive muss zuvor geschlossen werden." },
    "office.teams-new-cache": { name: "Neuer Teams-WebView-Cache", desc: "WebView2-Caches für das neue Microsoft Teams; Anmeldedaten bleiben unberührt." },
    "office.electron-collab-caches": { name: "Discord-, Slack- & Notion-Caches", desc: "Nur Electron-Caches; Konten, Tokens und lokale Datenbanken werden nie erfasst." },
  },
  "ja-JP": {
    "core.user-temp": { name: "ユーザー一時ファイル", desc: "24 時間以上経過したユーザーの一時ファイル。ロック中のファイルはスキップされます。" },
    "core.browser-chrome-cache": { name: "Chrome キャッシュ", desc: "Chrome のキャッシュのみ。Cookie・履歴・セッションは対象外です。" },
    "core.browser-edge-cache": { name: "Edge キャッシュ", desc: "Microsoft Edge のキャッシュのみ。プロファイルデータは対象外です。" },
    "core.browser-firefox-cache": { name: "Firefox キャッシュ", desc: "Firefox の cache2 のみ。ブックマーク・履歴・プロファイルは対象外です。" },
    "core.crash-dumps": { name: "ユーザークラッシュダンプ", desc: "7 日以上経過した Windows クラッシュダンプファイル。" },
    "core.wer-reports": { name: "Windows エラー報告アーカイブ", desc: "ローカルの Windows エラー報告診断アーカイブとキュー。" },
    "core.gpu-shader-cache": { name: "GPU・DirectX シェーダーキャッシュ", desc: "再生成可能な DirectX / NVIDIA / AMD シェーダーキャッシュ（既定で無効）。" },
    "dev.npm-cache": { name: "npm キャッシュ", desc: "npm のダウンロードキャッシュ。" },
    "dev.pip-cache": { name: "pip キャッシュ", desc: "pip のダウンロードキャッシュ。" },
    "dev.yarn-cache": { name: "Yarn v1 キャッシュ", desc: "Yarn v1 のグローバルキャッシュ。" },
    "dev.uv-cache": { name: "uv キャッシュ", desc: "uv パッケージキャッシュ。" },
    "dev.nuget-http-cache": { name: "NuGet HTTP キャッシュ", desc: "NuGet HTTP ダウンロードキャッシュのみ（グローバルストアは対象外）。" },
    "dev.go-build-cache": { name: "Go ビルドキャッシュ", desc: "Go コンパイラとテストのビルドキャッシュ。ソースやモジュールは対象外です。" },
    "dev.vscode-caches": { name: "VS Code キャッシュ", desc: "Electron キャッシュのみ。設定・拡張機能・ユーザーデータは対象外です。" },
    "dev.jetbrains-caches": { name: "JetBrains キャッシュ", desc: "JetBrains IDE システムキャッシュ。IDE 終了後に削除してください。" },
    "dev.cargo-registry-cache": { name: "Cargo レジストリキャッシュ", desc: "ダウンロード済みの Rust crate アーカイブと展開済みソース。" },
    "dev.gradle-caches": { name: "Gradle キャッシュ", desc: "Gradle の依存関係とビルドキャッシュ。" },
    "dev.go-mod-cache": { name: "Go モジュールダウンロードキャッシュ", desc: "Go モジュール zip キャッシュのみ。展開済みソースは保持されます。" },
    "dev.pnpm-store": { name: "pnpm グローバルストア", desc: "pnpm のパッケージストア（既定で無効）。" },
    "dev.huggingface-cache": { name: "Hugging Face モデルキャッシュ", desc: "Hugging Face Hub の AI モデル重みキャッシュ（大容量・既定で無効）。" },
    "office.office-file-cache": { name: "Office ファイルキャッシュ", desc: "Office 同期ファイルキャッシュ。事前に Office アプリを終了してください。" },
    "office.teams-cache": { name: "Teams キャッシュ", desc: "Classic Teams の WebView キャッシュ。" },
    "office.onedrive-logs": { name: "OneDrive ログ", desc: "診断ログのみ。事前に OneDrive を終了してください。" },
    "office.teams-new-cache": { name: "新 Teams WebView キャッシュ", desc: "新しい Microsoft Teams の WebView2 キャッシュ（ログイン状態は対象外）。" },
    "office.electron-collab-caches": { name: "Discord・Slack・Notion キャッシュ", desc: "Electron キャッシュのみ。アカウントやローカル DB は対象外です。" },
  },
};

export function translatePresetName(locale: Locale, presetId: string, fallback: string): string {
  return PRESET_COPY[locale]?.[presetId]?.name ?? fallback;
}

export function translatePresetDesc(locale: Locale, presetId: string, fallback: string): string {
  return PRESET_COPY[locale]?.[presetId]?.desc ?? fallback;
}

export function translateRuleName(locale: Locale, ruleId: string, fallback: string): string {
  return RULE_COPY[locale]?.[ruleId]?.name ?? fallback;
}

export function translateRuleDesc(locale: Locale, ruleId: string, fallback: string): string {
  return RULE_COPY[locale]?.[ruleId]?.desc ?? fallback;
}
