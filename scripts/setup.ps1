# Installs everything CyberGuard needs into this folder. Safe to run again.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)

function Invoke-Step([string]$Name, [scriptblock]$Action) {
    Write-Host "== $Name" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE) { throw "$Name failed (exit code $LASTEXITCODE)." }
}

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { throw 'uv is missing. Install it with: winget install astral-sh.uv' }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Node.js is missing. Install it with: winget install OpenJS.NodeJS.LTS' }

Invoke-Step 'Python packages' { uv sync --locked }
Push-Location frontend
try {
    $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'   # the browser tests use the installed Chrome
    Invoke-Step 'Frontend packages' { npm.cmd ci --no-fund }
    Invoke-Step 'Build the interface' { npm.cmd run build }
} finally { Pop-Location }

. "$PSScriptRoot\arduino.ps1"
if ($ArduinoCli) {
    Invoke-Step 'Arduino core' { & $ArduinoCli core install arduino:avr@1.8.8 }
    Invoke-Step 'Arduino libraries' { & $ArduinoCli lib install Servo Crypto@0.4.0 }
} else {
    Write-Host 'Arduino IDE not found: simulation works, but firmware cannot be built here.' -ForegroundColor Yellow
}
Write-Host "`nReady. Start CyberGuard with scripts\start.bat" -ForegroundColor Green
