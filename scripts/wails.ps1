param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$WailsArgs
)

# Wails build tasks call Unix helper programs (uname, tail, rm) and wails3
# itself. On this machine those live in Git's usr/bin and the Go bin folder,
# which are not always present in a fresh PowerShell PATH.
$goPath = (& go env GOPATH).Trim()
$wails3 = Join-Path $goPath 'bin\wails3.exe'
$pathCandidates = @(
    (Join-Path $goPath 'bin'),
    'C:\Program Files\Git\usr\bin'
) | Where-Object { Test-Path $_ }

$env:PATH = (($pathCandidates + ($env:PATH -split ';')) | Select-Object -Unique) -join ';'

if (-not (Test-Path $wails3)) {
    throw "wails3 was not found at $wails3. Install it with: go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0"
}

& $wails3 @WailsArgs
exit $LASTEXITCODE
