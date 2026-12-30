param(
    [int]$Port = 4173,
    [switch]$Rebuild,
    [switch]$NoOpen
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

# Auto-detect MSYS2 UCRT64 GCC if not already on PATH
if (-not (Get-Command gcc -ErrorAction SilentlyContinue)) {
    if (Test-Path "C:\msys64\ucrt64\bin\gcc.exe") {
        $env:Path = "C:\msys64\ucrt64\bin;" + $env:Path
    } else {
        Write-Error "GCC compiler not found. Install MinGW/MSYS2 GCC or add gcc.exe to PATH."
    }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "Node.js not found. Install Node.js 18+ from https://nodejs.org/."
}

New-Item -ItemType Directory -Path (Join-Path $Root "build") -Force | Out-Null

$StudioBin = Join-Path $Root "build\pbwt-studio-api.exe"
$CliBin = Join-Path $Root "build\pbwt.exe"

if ($Rebuild -or -not (Test-Path $StudioBin)) {
    Write-Host "[1/3] Compiling C11 PBWT Studio backend..." -ForegroundColor Cyan
    & gcc -std=c11 -Wall -Wextra -Wpedantic -O2 -Ic/core -Ic/api -o $StudioBin `
        c/api/studio_api.c c/api/studio_json.c c/api/studio_api_common.c `
        c/api/studio_handler_benchmark.c c/api/studio_handler_dataset.c `
        c/api/studio_handler_matches.c c/api/studio_handler_ranking.c `
        c/api/studio_handler_trace.c c/api/studio_handler_tree.c `
        c/core/panel.c c/core/matching.c c/core/top_k.c c/core/tree.c
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile pbwt-studio-api.exe" }
}

if ($Rebuild -or -not (Test-Path $CliBin)) {
    Write-Host "[1/3] Compiling existing CLI binary (build/pbwt.exe)..." -ForegroundColor Cyan
    & gcc -std=c11 -Wall -Wextra -Wpedantic -O2 -Ic/core -Ic/cli -o $CliBin `
        c/cli/pbwt_cli.c c/cli/number.c c/core/panel.c c/core/matching.c `
        c/core/top_k.c c/core/tree.c
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile pbwt.exe" }
}

$FrontendDir = Join-Path $Root "frontend"
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "[2/3] Installing frontend dependencies..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    & npm install
    Pop-Location
    if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
}

if ($Rebuild -or -not (Test-Path (Join-Path $FrontendDir "dist\index.html"))) {
    Write-Host "[2/3] Building PBWT Studio frontend production bundle..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    & npm run build
    Pop-Location
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
}

$env:PORT = "$Port"
$env:HOST = "127.0.0.1"
$Url = "http://127.0.0.1:$Port"

Write-Host "[3/3] Starting PBWT Studio at $Url (Press Ctrl+C to stop)..." -ForegroundColor Green
if (-not $NoOpen) {
    Start-Job -ScriptBlock {
        param($TargetUrl)
        Start-Sleep -Seconds 1
        Start-Process $TargetUrl
    } -ArgumentList $Url | Out-Null
}

& node (Join-Path $Root "server\server.mjs")
