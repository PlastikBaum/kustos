param(
    [switch]$SkipVerify,
    [switch]$AllowUnlicensed
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$goPath = (& go env GOPATH).Trim()
$env:PATH = ((@((Join-Path $goPath 'bin'), 'C:\Program Files\Git\usr\bin') | Where-Object { Test-Path $_ }) + ($env:PATH -split ';')) -join ';'

$version = (Get-Content (Join-Path $root 'VERSION') -Raw).Trim()
if ([string]::IsNullOrWhiteSpace($version)) {
    throw 'VERSION is empty.'
}
$commit = 'unknown'
try {
    $commit = (& git rev-parse --short HEAD 2>$null | Select-Object -First 1).Trim()
} catch {
    $commit = 'unknown'
}
$dirty = $false
try {
    $dirty = -not [string]::IsNullOrWhiteSpace((& git status --porcelain --untracked-files=no 2>$null | Out-String))
} catch {
    $dirty = $false
}
if ($dirty) {
    $commit = "$commit+dirty"
}
$buildDate = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')

if (-not (Test-Path (Join-Path $root 'LICENSE')) -and -not $AllowUnlicensed) {
    throw 'No LICENSE file is present. Choose a project license and add LICENSE before cutting a public release. Use -AllowUnlicensed only for an internal local test bundle.'
}

if (-not $SkipVerify) {
    & (Join-Path $root 'scripts\verify.ps1')
    if ($LASTEXITCODE -ne 0) {
        throw 'Verification failed.'
    }
}

& (Join-Path $root 'scripts\wails.ps1') build
if ($LASTEXITCODE -ne 0) {
    throw 'Wails build failed.'
}

# Rebuild with release metadata using the Wails-generated Windows resources.
Push-Location (Join-Path $root 'build')
try {
    $sysoArgs = @(
        'generate', 'syso',
        '-arch', 'amd64',
        '-icon', 'windows/icon.ico',
        '-manifest', 'windows/wails.exe.manifest',
        '-info', 'windows/info.json',
        '-out', '../wails_windows_amd64.syso'
    )
    & (Join-Path $root 'scripts\wails.ps1') @sysoArgs
    if ($LASTEXITCODE -ne 0) {
        throw 'Wails resource generation failed.'
    }
} finally {
    Pop-Location
}
$guiLdflags = "-w -s -H windowsgui -X kustos/internal/version.Version=$version -X kustos/internal/version.Commit=$commit -X kustos/internal/version.BuildDate=$buildDate"
try {
    & go build -tags production -trimpath -buildvcs=false -ldflags $guiLdflags -o bin/kustos.exe
    if ($LASTEXITCODE -ne 0) {
        throw 'Kustos release build failed.'
    }
} finally {
    Remove-Item -LiteralPath (Join-Path $root 'wails_windows_amd64.syso') -Force -ErrorAction SilentlyContinue
}

$cliLdflags = "-s -w -X kustos/internal/version.Version=$version -X kustos/internal/version.Commit=$commit -X kustos/internal/version.BuildDate=$buildDate"
& go build -trimpath -buildvcs=false -ldflags $cliLdflags -o bin/dmctl.exe ./cmd/dmctl
if ($LASTEXITCODE -ne 0) {
    throw 'dmctl release build failed.'
}

$dist = Join-Path $root 'dist'
$name = "kustos-$version-windows-amd64"
$bundle = Join-Path $dist $name
if (Test-Path $bundle) {
    Remove-Item -LiteralPath $bundle -Recurse -Force
}
New-Item -ItemType Directory -Path $bundle -Force | Out-Null

Copy-Item (Join-Path $root 'bin\kustos.exe') (Join-Path $bundle 'kustos.exe')
Copy-Item (Join-Path $root 'bin\dmctl.exe') (Join-Path $bundle 'dmctl.exe')
Copy-Item (Join-Path $root 'README.md') (Join-Path $bundle 'README.md')
Copy-Item (Join-Path $root 'CHANGELOG.md') (Join-Path $bundle 'CHANGELOG.md')
Copy-Item (Join-Path $root 'VERSION') (Join-Path $bundle 'VERSION')
Copy-Item (Join-Path $root 'docs') (Join-Path $bundle 'docs') -Recurse
Copy-Item (Join-Path $root 'presets\README.md') (Join-Path $bundle 'PRESET_SCHEMA.md')
Copy-Item (Join-Path $root 'scripts\install.ps1') (Join-Path $bundle 'install.ps1')
Copy-Item (Join-Path $root 'scripts\uninstall.ps1') (Join-Path $bundle 'uninstall.ps1')
if (Test-Path (Join-Path $root 'LICENSE')) {
    Copy-Item (Join-Path $root 'LICENSE') (Join-Path $bundle 'LICENSE')
}

$licenseNote = if (Test-Path (Join-Path $root 'LICENSE')) {
    'See LICENSE.'
} else {
    'No LICENSE file was present. This bundle is for internal local testing only and is not a public release.'
}
@"
Kustos $version
Commit: $commit
Build date: $buildDate
Target: windows/amd64
GUI: Wails v3 desktop application
CLI: dmctl.exe
License: $licenseNote
"@ | Set-Content -LiteralPath (Join-Path $bundle 'BUILDINFO.txt') -Encoding UTF8

$bundleFiles = Get-ChildItem -LiteralPath $bundle -Recurse -File | Sort-Object FullName
$hashLines = foreach ($file in $bundleFiles) {
    $relative = [IO.Path]::GetRelativePath($bundle, $file.FullName).Replace('\', '/')
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $relative"
}
$hashLines | Set-Content -LiteralPath (Join-Path $bundle 'SHA256SUMS.txt') -Encoding ASCII

$zip = Join-Path $dist "$name.zip"
if (Test-Path $zip) {
    Remove-Item -LiteralPath $zip -Force
}
Compress-Archive -Path (Join-Path $bundle '*') -DestinationPath $zip -Force
$zipHash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
"$zipHash  $name.zip" | Set-Content -LiteralPath (Join-Path $dist "$name.zip.sha256") -Encoding ASCII

Write-Host "Release bundle: $bundle"
Write-Host "Archive: $zip"
Write-Host "SHA-256: $zipHash"
