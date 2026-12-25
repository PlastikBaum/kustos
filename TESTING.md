# Kustos Beta Testing Guide

Thank you for helping test **Kustos** — a local-only Windows disk cleanup and storage-inspection app built on Go, [lichtjahr](https://github.com/PlastikBaum/lichtjahr), and Wails v3.

## Quick start (Windows 10 / 11, x64)

1. Download `kustos-v0.2.0-beta.1-windows-amd64.zip` and `SHA256SUMS.txt` from the [Pre-release page](https://github.com/PlastikBaum/kustos/releases).
2. *(Optional but recommended)* Verify the checksum in PowerShell:
   ```powershell
   Get-FileHash .\kustos-v0.2.0-beta.1-windows-amd64.zip -Algorithm SHA256
   ```
3. Extract the zip to any folder and run `kustos.exe`.

### Windows SmartScreen & WebView2
- **SmartScreen**: Beta builds are not yet Authenticode-signed, so Windows Defender SmartScreen may show *"Windows protected your PC"*. After checking the SHA-256 hash above, click **More info → Run anyway**.
- **WebView2 Runtime**: Pre-installed on Windows 11 and most Windows 10 systems. If the window fails to open on a minimal Windows 10 image, install the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/).

## Safety & privacy notes
- **100% local-only**: Kustos makes no background network calls and collects zero telemetry. Your data stays in `%LOCALAPPDATA%\Kustos`.
- **Read-only inspection**: **Scan**, **Disk Storage Analysis**, **Treemap**, and **Duplicate Finder** never modify files.
- **Reversible cleanup**: By default, Kustos moves cleaned items into a local **Quarantine** with an append-only audit journal so you can **Restore** any execution or individual file. Start by testing safe targets (e.g. `%TEMP%` or browser caches) and try **Restore** before testing **Empty quarantine**.

## 5-minute test script

Please try the following flows and note anything slow, unclear, or visually off:

1. **Startup & Home**
   - Launch Kustos and check startup speed.
   - Resize and maximise the window; confirm the drive cards and titlebar adapt cleanly.
2. **Disk Storage Analysis**
   - Click any drive card → click **Analyse drive**.
   - Switch between **List** and **Treemap**, and test the inline dropdowns (**Type / Extension / Domain** and drive switcher).
   - Open the **Duplicates** tab and run a duplicate scan on a folder or drive.
3. **Scan & multi-tab sessions**
   - Click **Open scan** and run a scan.
   - Filter by risk, size, domain, or search text; inspect a candidate's evidence drawer.
   - Click **New scan** (or press `Ctrl+T`) to open a second scan tab alongside the first; verify switching tabs preserves your filters and selection.
4. **Plan, Quarantine & Restore**
   - Select 1–2 safe items → **Build plan** → review & confirm → execute to Quarantine.
   - Click the **`🛡 <size>`** Quarantine chip in the titlebar, then try **Restore** on an execution or single item.
5. **Quarantine purge & traceability**
   - In the **Quarantine** tab, try **Empty quarantine…** (or **Purge expired…**) and verify the live progress bar (`%`, counts, freed bytes, active path) and the post-cleanup **Cleanup receipt** (**View audit log** and **Export receipt (JSON)**).
6. **History, Themes & Languages**
   - In **History**, test the `⋯` menu on a scan row (**Open scan**, **Copy scan ID**, **Delete scan**).
   - Switch between **Light**, **Blush**, and **Night Sky** themes and your preferred language (`en-GB`, `en-US`, `zh-CN`, `de-DE`, `ja-JP`) — check dropdowns, sliders, and dialogues for any contrast issues or untranslated text.

## Reporting feedback

Open an issue on GitHub using one of the templates:
- [Report a bug](https://github.com/PlastikBaum/kustos/issues/new?template=bug_report.md)
- [Share UX / visual feedback](https://github.com/PlastikBaum/kustos/issues/new?template=ux_feedback.md)

Please include your Windows version, the Kustos version/build date from `⋮ → About`, and a screenshot where helpful.
