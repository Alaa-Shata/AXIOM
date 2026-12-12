# Starts CyberGuard on this computer only and opens it in the browser. Stop with Ctrl+C.
param([int]$Port = 8000, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
if (-not (Test-Path .venv) -or -not (Test-Path frontend\dist\index.html)) { & "$PSScriptRoot\setup.ps1" }
$env:CYBERGUARD_PORT = $Port
$url = "http://localhost:$Port"
if (-not $NoBrowser) {
    # Opens the page once the server answers.
    Start-Job -ArgumentList $url { param($u)
        foreach ($i in 1..60) { try { Invoke-WebRequest "$u/api/me" -UseBasicParsing | Out-Null; Start-Process $u; return } catch { Start-Sleep 1 } }
    } | Out-Null
}
Write-Host "CyberGuard: $url   (Ctrl+C to stop)" -ForegroundColor Green
& .venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port $Port --log-level warning
