# Shared by the other scripts: finds arduino-cli and keeps its libraries inside this project.
$ArduinoCli = @(
    (Get-Command arduino-cli -ErrorAction SilentlyContinue).Source
    "$env:LOCALAPPDATA\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe"
    "$env:ProgramFiles\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
$env:ARDUINO_DIRECTORIES_USER = Join-Path (Split-Path $PSScriptRoot) '.arduino'
