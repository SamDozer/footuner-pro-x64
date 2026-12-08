<#
.SYNOPSIS
    1-Click installer & preflight checker for FooTuner Pro x64 on portable foobar2000 v2.26+ (64-bit).
.DESCRIPTION
    Extract the FooTuner Pro x64 release ZIP into your portable foobar2000 x64 folder,
    then run .\install.ps1 to verify x64 binaries/components, initialize user-data/settings.ini,
    and import profile\layouts\FooTuner_Pro_x64.fcl cleanly via Columns UI.
#>
param(
    [string]$TargetDir = $PSScriptRoot,
    [switch]$SkipImport
)

$ErrorActionPreference = 'Stop'

Write-Host "`n=== FooTuner Pro x64 Installer ===" -ForegroundColor Green
Write-Host "Target folder: $TargetDir"

$fbExe = Join-Path $TargetDir 'foobar2000.exe'
if (-not (Test-Path $fbExe)) {
    Write-Host "[!] foobar2000.exe was not found in '$TargetDir'." -ForegroundColor Yellow
    Write-Host "    1. Install foobar2000 v2.26+ (64-bit x64) in Portable mode from: https://www.foobar2000.org/download"
    Write-Host "    2. Extract this FooTuner Pro x64 release directly into that portable foobar2000 folder."
    Write-Host "    3. Re-run .\install.ps1"
    exit 1
}

# Verify PE Machine == 0x8664 (native x64)
$bytes = [System.IO.File]::ReadAllBytes($fbExe)
$peOff = [BitConverter]::ToInt32($bytes, 0x3C)
$machine = [BitConverter]::ToUInt16($bytes, $peOff + 4)
if ($machine -ne 0x8664) {
    Write-Host "[!] Detected 32-bit foobar2000.exe (PE Machine 0x$($machine.ToString('X4')))." -ForegroundColor Red
    Write-Host "    FooTuner Pro x64 requires native 64-bit foobar2000 v2.26+ x64."
    exit 1
}
Write-Host "[OK] Native 64-bit foobar2000.exe verified (PE 0x8664)." -ForegroundColor Green

# Check required x64 user components
$compRoot = Join-Path $TargetDir 'profile\user-components-x64'
$required = @(
    @{ Id = 'foo_ui_columns';    Name = 'Columns UI v3.7+';  Url = 'https://yuo.be/columns-ui' },
    @{ Id = 'foo_uie_jsplitter'; Name = 'JSplitter v4.4+';   Url = 'https://github.com/dima-lur/jsplitter' },
    @{ Id = 'foo_openlyrics';    Name = 'OpenLyrics v1.14+'; Url = 'https://github.com/jacquesh/foo_openlyrics/releases' }
)
$missing = @()
foreach ($c in $required) {
    $dll = Join-Path $compRoot "$($c.Id)\$($c.Id).dll"
    if (Test-Path $dll) {
        Write-Host "[OK] Component found: $($c.Name) ($($c.Id))" -ForegroundColor Green
    } else {
        $missing += $c
        Write-Host "[MISSING] $($c.Name) ($($c.Id)) -> $($c.Url)" -ForegroundColor Yellow
    }
}

# Ensure user-data/settings.ini exists (never overwrite existing user settings)
$userData = Join-Path $TargetDir 'user-data'
New-Item -ItemType Directory -Path (Join-Path $userData 'stations') -Force | Out-Null
$settingsIni = Join-Path $userData 'settings.ini'
$exampleIni  = Join-Path $userData 'settings.example.ini'
if (-not (Test-Path $settingsIni) -and (Test-Path $exampleIni)) {
    Copy-Item $exampleIni $settingsIni
    Write-Host "[OK] Created user-data\settings.ini from template." -ForegroundColor Green
}

if ($missing.Count -gt 0) {
    Write-Host "`nInstall the missing x64 .fb2k-component package(s) above via:" -ForegroundColor Yellow
    Write-Host "  foobar2000 -> File -> Preferences -> Components -> Install..."
    Write-Host "Then switch UI to Columns UI and re-run .\install.ps1 to import the dark FM receiver layout."
    exit 0
}

# Optional: migrate existing classic FooTuner mtags if present and Node.js is installed
$mtagsDir = Join-Path $userData 'mtags'
$syncScript = Join-Path $TargetDir 'tools\sync_station_catalog.mjs'
if ((Test-Path $mtagsDir) -and (Test-Path $syncScript) -and (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[..] Syncing existing stations from user-data\mtags..." -ForegroundColor Cyan
    node $syncScript $TargetDir
}

# Import official portable Columns UI .fcl layout
$fclPath = Join-Path $TargetDir 'profile\layouts\FooTuner_Pro_x64.fcl'
if (-not $SkipImport -and (Test-Path $fclPath)) {
    Write-Host "[..] Importing Columns UI layout: FooTuner_Pro_x64.fcl..." -ForegroundColor Cyan
    Start-Process -FilePath $fbExe -ArgumentList "/columnsui:import-quiet `"$fclPath`"" -WorkingDirectory $TargetDir
    Write-Host "[OK] Layout import triggered! If foobar2000 asks for a UI module on first boot, choose 'Columns UI' and re-run .\install.ps1." -ForegroundColor Green
}

Write-Host "`nOptional: for universal Shazam song ID on stations without ICY metadata, run: py -m pip install shazamio" -ForegroundColor DarkCyan
Write-Host "Done! Enjoy FooTuner Pro x64." -ForegroundColor Green
