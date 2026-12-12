# Builds a firmware sketch. It uploads only with -Upload, and asks again before doing so.
#   scripts\firmware.ps1 v3                      build
#   scripts\firmware.ps1 v3 -Upload -Port COM3   build, then upload
param(
    [ValidateSet('v1', 'v2', 'v3', 'eeprom_reset', 'all')][string]$Sketch = 'all',
    [switch]$Upload,
    [string]$Port
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
. "$PSScriptRoot\arduino.ps1"
if (-not $ArduinoCli) { throw 'arduino-cli not found. Install the Arduino IDE 2.' }

$names = if ($Sketch -eq 'all') { 'v1', 'v2', 'v3', 'eeprom_reset' } else { $Sketch }
foreach ($name in $names) {
    $path = if ($name -eq 'eeprom_reset') { 'firmware\tools\eeprom_reset' } else { "firmware\$name" }
    Write-Host "== Build $name" -ForegroundColor Cyan
    & $ArduinoCli compile --fqbn arduino:avr:uno --library firmware\lib\CyberGuard --warnings default --build-path "build\firmware\$name" $path
    if ($LASTEXITCODE) { throw "Build of $name failed." }
}

if ($Upload) {
    if ($Sketch -eq 'all' -or -not $Port) { throw 'Give one sketch and a port, for example: v3 -Upload -Port COM3' }
    Write-Host "This replaces the program on the board at $Port with $Sketch. The servo may move." -ForegroundColor Yellow
    if ((Read-Host 'Type UPLOAD to continue') -cne 'UPLOAD') { Write-Host 'Nothing was uploaded.'; return }
    & $ArduinoCli upload --fqbn arduino:avr:uno --port $Port --input-dir "build\firmware\$Sketch" $path
    if ($LASTEXITCODE) { throw 'Upload failed. Close any program that uses the port, then try again.' }
}
