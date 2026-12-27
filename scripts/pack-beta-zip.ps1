param(
  [string]$Version = "v0.2.0-beta.2"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root "bin\kustos.exe"
if (-not (Test-Path $exe)) {
  throw "bin\kustos.exe not found. Run .\scripts\wails.ps1 build first."
}

$distDir = Join-Path $root "dist"
$stageDir = Join-Path $distDir "stage-$Version"
$zipPath = Join-Path $distDir "Kustos-$Version-windows-amd64.zip"

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null

Copy-Item $exe (Join-Path $stageDir "kustos.exe")

$hash = (Get-FileHash -Path $exe -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -Path (Join-Path $stageDir "kustos.exe.sha256") -Value "$hash  kustos.exe" -Encoding UTF8

$readme = @"
Kustos $Version — 本地测试包使用说明 (Private Beta Tester Guide)
====================================================================

1. 如何运行 (How to run)
   - 直接双击 kustos.exe 即可运行，无需安装、不写注册表、完全本地离线（不联网）。
   - 如果 Windows SmartScreen 弹出蓝色提示「Windows 已保护你的电脑」，点击「更多信息 -> 仍要运行」即可。
   - 运行数据与隔离区保存在本机 %LocalAppData%\Kustos，不会污染本文件夹。

2. 首次启动推荐体验 (What to try in 5 minutes)
   - 模式选择：首次启动可在「普通模式 (Everyday Mode)」与「硬核模式 (Power User Mode)」之间选择，后续随时可在 设置 中切换。
   - 扫描与清理：点击「扫描并清理」，体验普通模式的一键安全释放（可在「此电脑」直接看到 C 盘空间增长）或硬核模式的可拖动侧边停靠面板、属性检查器与筛选弹窗。
   - 磁盘空间与重复文件：点击左侧硬盘图标分析磁盘，尝试「重复文件」页的分类统计、高频重复目录与「保留最短路径 / 选旧留新」。

3. 反馈方式 (How to send feedback)
   直接微信 / 聊天发我截图和简短回答即可：
   (1) 你选了普通模式还是硬核模式？第一印象如何？
   (2) 有哪一步觉得不清楚、按钮难找或卡顿？
   (3) 清理后 C 盘空间变化是否符合预期？
   (4) 界面有没有遮挡、截断或未翻译的地方？
   * 如遇报错，可点左下角齿轮 -> 「打开数据目录」把日志发我。

SHA-256 (kustos.exe): $hash
"@

Set-Content -Path (Join-Path $stageDir "测试说明_README.txt") -Value $readme -Encoding UTF8

Compress-Archive -Path (Join-Path $stageDir "*") -DestinationPath $zipPath -CompressionLevel Optimal
Remove-Item $stageDir -Recurse -Force

Write-Host "Packed local beta ZIP:" $zipPath -ForegroundColor Green
Write-Host "SHA-256:" $hash
