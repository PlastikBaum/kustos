$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$goPath = (& go env GOPATH).Trim()
$env:PATH = ((@((Join-Path $goPath 'bin'), 'C:\Program Files\Git\usr\bin') | Where-Object { Test-Path $_ }) + ($env:PATH -split ';')) -join ';'

Push-Location (Join-Path $root 'frontend')
try {
    npm ci
    npm run build
    npm test
} finally {
    Pop-Location
}

go vet ./...
go test ./...
go build -o bin/dmctl.exe ./cmd/dmctl
go run ./cmd/dmctl presets validate

Write-Host 'Verification complete.'
