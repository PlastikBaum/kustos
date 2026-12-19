param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\Kustos'),
    [string]$SourceDir = $PSScriptRoot,
    [switch]$NoStartMenu,
    [switch]$NoDesktopShortcut
)

$ErrorActionPreference = 'Stop'

$kustos = Join-Path $SourceDir 'kustos.exe'
$dmctl = Join-Path $SourceDir 'dmctl.exe'
$uninstallSource = Join-Path $SourceDir 'uninstall.ps1'
foreach ($path in @($kustos, $dmctl, $uninstallSource)) {
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Required file is missing: $path"
    }
}
if (Get-Process -Name kustos -ErrorAction SilentlyContinue) {
    throw 'Close Kustos before installing.'
}

function New-KustosShortcut([string]$Path, [string]$Target, [string]$Arguments = '') {
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($Path)
    $shortcut.TargetPath = $Target
    $shortcut.Arguments = $Arguments
    $shortcut.WorkingDirectory = Split-Path -Parent $Target
    $shortcut.Description = 'Kustos'
    $shortcut.IconLocation = "$Target,0"
    $shortcut.Save()
}

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
Copy-Item -LiteralPath $kustos -Destination (Join-Path $InstallDir 'kustos.exe') -Force
Copy-Item -LiteralPath $dmctl -Destination (Join-Path $InstallDir 'dmctl.exe') -Force
Copy-Item -LiteralPath $uninstallSource -Destination (Join-Path $InstallDir 'uninstall.ps1') -Force
Set-Content -LiteralPath (Join-Path $InstallDir '.kustos-install') -Value 'Kustos desktop install' -Encoding ASCII

$installedKustos = Join-Path $InstallDir 'kustos.exe'
$installedUninstall = Join-Path $InstallDir 'uninstall.ps1'

if (-not $NoStartMenu) {
    $startMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'Kustos'
    New-Item -ItemType Directory -Path $startMenuDir -Force | Out-Null
    New-KustosShortcut (Join-Path $startMenuDir 'Kustos.lnk') $installedKustos
    $powershell = (Get-Command powershell.exe -ErrorAction SilentlyContinue).Source
    if (-not $powershell) {
        $powershell = (Get-Process -Id $PID).Path
    }
    New-KustosShortcut (Join-Path $startMenuDir 'Uninstall Kustos.lnk') $powershell (
        "-NoProfile -ExecutionPolicy Bypass -File `"$installedUninstall`" -InstallDir `"$InstallDir`""
    )
}
if (-not $NoDesktopShortcut) {
    $desktopShortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kustos.lnk'
    New-KustosShortcut $desktopShortcut $installedKustos
}

Write-Host "Installed Kustos to $InstallDir."
if (-not $NoStartMenu) {
    Write-Host 'Start Menu shortcuts created.'
}
if (-not $NoDesktopShortcut) {
    Write-Host 'Desktop shortcut created.'
}
Write-Host 'User data under %LOCALAPPDATA%\Kustos is not modified.'
