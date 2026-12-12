# Runs every automated test and stops at the first failing group.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
& .venv\Scripts\python.exe -m pytest -q
if ($LASTEXITCODE) { throw 'Backend or firmware tests failed.' }
Push-Location frontend
try {
    foreach ($step in 'test', 'build', 'e2e') {
        npm.cmd run $step
        if ($LASTEXITCODE) { throw "Frontend step '$step' failed." }
    }
} finally { Pop-Location }
& "$PSScriptRoot\firmware.ps1" all
Write-Host 'All tests passed.' -ForegroundColor Green
