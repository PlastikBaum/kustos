param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\Kustos')
)

$ErrorActionPreference = 'Stop'

if (Get-Process -Name kustos -ErrorAction SilentlyContinue) {
    throw 'Close Kustos before uninstalling.'
}
if (Test-Path -LiteralPath $InstallDir) {
    $resolvedInstall = (Resolve-Path -LiteralPath $InstallDir).Path
    if ($resolvedInstall -eq [IO.Path]::GetPathRoot($resolvedInstall)) {
        throw 'Refusing to remove a drive root.'
    }
    if ($resolvedInstall -eq [IO.Path]::GetFullPath($env:LOCALAPPDATA)) {
        throw 'Refusing to remove the LocalAppData directory.'
    }
    $marker = Join-Path $resolvedInstall '.kustos-install'
    if (-not (Test-Path -LiteralPath $marker)) {
        throw "Refusing to remove $resolvedInstall because it is not a Kustos install directory."
    }
    Set-Location -LiteralPath $env:TEMP
    Remove-Item -LiteralPath $resolvedInstall -Recurse -Force
}

$startMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'Kustos'
if (Test-Path -LiteralPath $startMenuDir) {
    Remove-Item -LiteralPath $startMenuDir -Recurse -Force
}
$desktopShortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kustos.lnk'
if (Test-Path -LiteralPath $desktopShortcut) {
    Remove-Item -LiteralPath $desktopShortcut -Force
}

Write-Host 'Kustos shortcuts and program files removed.'
Write-Host 'User data under %LOCALAPPDATA%\Kustos was not modified.'
