<#
.SYNOPSIS
    On-demand extras helper for FooTuner Pro x64:
      -Action shazam       : Installs Python shazamio even if skipped during initial Setup
      -Action pano_install : Downloads & launches official Pano Scrobbler Windows x64 installer
      -Action pano_link    : Ensures FooTuner_SMTC.exe is built, broadcasts a live test track so
                             FooTuner_SMTC appears immediately in Pano Scrobbler -> Choose Apps,
                             and opens Pano Scrobbler with clear 3-step instructions.
#>
param(
    [ValidateSet('shazam', 'pano_install', 'pano_link')]
    [string]$Action = 'pano_link',
    [string]$ProfileDir = '',
    [string]$UserDataDir = '',
    [switch]$NonInteractive
)

$ErrorActionPreference = 'Continue'
$PanoUrl = 'https://github.com/kawaiiDango/pano-scrobbler/releases/latest/download/pano-scrobbler-windows-x64.exe'
$PanoReleasesUrl = 'https://github.com/kawaiiDango/pano-scrobbler/releases/latest'

if (-not $ProfileDir) {
    $ProfileDir = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
}
if (-not $UserDataDir) {
    $fbRoot = Split-Path -Parent $ProfileDir
    if (Test-Path (Join-Path $fbRoot 'portable_mode_enabled')) {
        $UserDataDir = Join-Path $fbRoot 'user-data'
    } else {
        $UserDataDir = Join-Path $ProfileDir 'user-data'
    }
}

function Find-PythonExe {
    foreach ($n in 'py', 'python', 'python3') {
        $c = Get-Command $n -ErrorAction SilentlyContinue
        if ($c -and $c.Source -and ($c.Source -notmatch 'WindowsApps\\python')) { return $c.Source }
    }
    return ''
}

function Find-PanoScrobblerExe {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Pano Scrobbler\pano-scrobbler.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\pano-scrobbler\pano-scrobbler.exe'),
        (Join-Path $env:ProgramFiles 'Pano Scrobbler\pano-scrobbler.exe'),
        (Join-Path $env:ProgramFiles 'pano-scrobbler\pano-scrobbler.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Pano Scrobbler\pano-scrobbler.exe')
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) { return $p }
    }
    $cmd = Get-Command 'pano-scrobbler' -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return ''
}

function Ensure-SmtcBridge([string]$ProfDir, [string]$DataDir) {
    $stationsDir = Join-Path $DataDir 'stations'
    if (-not (Test-Path $stationsDir)) { New-Item -ItemType Directory -Path $stationsDir -Force | Out-Null }
    $smtcExe = Join-Path $stationsDir 'FooTuner_SMTC.exe'
    if (Test-Path -LiteralPath $smtcExe -PathType Leaf) { return $smtcExe }

    $smtcSrc = Join-Path $ProfDir 'themes\footuner\tools\smtc_bridge.cs'
    $cscExe  = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $winMedia = 'C:\Windows\System32\WinMetadata\Windows.Media.winmd'
    $winFound = 'C:\Windows\System32\WinMetadata\Windows.Foundation.winmd'
    if ((Test-Path $smtcSrc) -and (Test-Path $cscExe) -and (Test-Path $winMedia) -and (Test-Path $winFound)) {
        Write-Host '[..] Building FooTuner_SMTC.exe (Windows Media Controls bridge)...' -ForegroundColor Cyan
        & $cscExe /nologo /target:winexe /out:$smtcExe `
            /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll' `
            /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll' `
            /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Windows.Forms.dll' `
            /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Drawing.dll' `
            "/r:$winMedia" "/r:$winFound" $smtcSrc
        if (Test-Path -LiteralPath $smtcExe -PathType Leaf) {
            Write-Host "[OK] Built $smtcExe" -ForegroundColor Green
            return $smtcExe
        }
    }
    return ''
}

function Install-PanoScrobbler {
    Write-Host ''
    Write-Host '=== FooTuner Pro x64 — Pano Scrobbler Installer ===' -ForegroundColor Green
    $existing = Find-PanoScrobblerExe
    if ($existing) {
        Write-Host "[OK] Pano Scrobbler is already installed at: $existing" -ForegroundColor Green
        if (-not $NonInteractive) { Start-Process -FilePath $existing }
        return $true
    }
    $dest = Join-Path ([IO.Path]::GetTempPath()) 'pano-scrobbler-windows-x64.exe'
    Write-Host '[..] Downloading official Pano Scrobbler for Windows x64...' -ForegroundColor Cyan
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $PanoUrl -OutFile $dest -UseBasicParsing -TimeoutSec 60
        if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 100000)) {
            Write-Host "[OK] Downloaded installer -> $dest" -ForegroundColor Green
            Write-Host '[..] Launching Pano Scrobbler installer...' -ForegroundColor Cyan
            Start-Process -FilePath $dest
            return $true
        }
    } catch {
        Write-Host "[!] Direct download failed: $($_.Exception.Message)" -ForegroundColor Yellow
    }
    Write-Host "[i] Opening official Pano Scrobbler releases page: $PanoReleasesUrl" -ForegroundColor Yellow
    if (-not $NonInteractive) { Start-Process $PanoReleasesUrl }
    return $false
}

function Install-ShazamPostSetup {
    Write-Host ''
    Write-Host '=== FooTuner Pro x64 — Universal Shazam Song ID Setup ===' -ForegroundColor Green
    $py = Find-PythonExe
    if (-not $py) {
        Write-Host '[!] Python 3 was not found on this PC.' -ForegroundColor Yellow
        Write-Host '    1) Install Python 3 from https://www.python.org/downloads/windows/ (check "Add python.exe to PATH").' -ForegroundColor Gray
        Write-Host '    2) Then re-run: Menu (☰) -> Scrobbling & Song ID -> Install / Enable Shazam Song ID.' -ForegroundColor Gray
        if (-not $NonInteractive) { Start-Process 'https://www.python.org/downloads/windows/' }
        return $false
    }
    Write-Host "[OK] Found Python: $py" -ForegroundColor Green
    & $py -c "import shazamio" 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host '[OK] shazamio is already installed and ready!' -ForegroundColor Green
        Write-Host '    You can now click ID SONG or AUTO in FooTuner on any radio station.' -ForegroundColor Cyan
        return $true
    }
    Write-Host '[..] Installing shazamio via pip (this may take ~30 seconds)...' -ForegroundColor Cyan
    & $py -m pip install --user shazamio
    if ($LASTEXITCODE -ne 0) {
        & $py -m pip install shazamio
    }
    & $py -c "import shazamio" 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host ''
        Write-Host '[OK] Universal Shazam Song ID (shazamio) is now enabled!' -ForegroundColor Green
        Write-Host '    No restart needed — click ID SONG or AUTO in FooTuner right away.' -ForegroundColor Cyan
        return $true
    }
    Write-Host '[!] Could not finish installing shazamio. Review the pip output above.' -ForegroundColor Red
    return $false
}

function Start-PanoLinkHelper {
    Write-Host ''
    Write-Host '=== FooTuner Pro x64 — Link Pano Scrobbler (SMTC Bridge) ===' -ForegroundColor Green
    Write-Host ''
    $smtcExe = Ensure-SmtcBridge $ProfileDir $UserDataDir
    if (-not $smtcExe) {
        Write-Host '[!] Could not find or compile FooTuner_SMTC.exe.' -ForegroundColor Red
        Write-Host '    Make sure Windows .NET Framework 4.x and WinMetadata are available, or re-run Setup_FooTuner.exe.' -ForegroundColor Gray
        return $false
    }

    $stationsDir = Join-Path $UserDataDir 'stations'
    $smtcJson = Join-Path $stationsDir 'smtc_now.json'
    $testPayload = @{
        artist   = 'FooTuner Pro x64'
        title    = 'Pano Scrobbler Link Test'
        album    = 'SMTC Ready'
        station  = 'FooTuner Pro x64'
        playing  = $true
        ts       = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($smtcJson, $testPayload, (New-Object System.Text.UTF8Encoding($false)))

    Write-Host '[OK] FooTuner_SMTC.exe is broadcasting a live test track to Windows Media Controls right now!' -ForegroundColor Green
    if (-not (Get-Process FooTuner_SMTC -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath $smtcExe -ArgumentList "`"$smtcJson`"" -WindowStyle Hidden
    }

    $panoExe = Find-PanoScrobblerExe
    if ($panoExe) {
        Write-Host "[OK] Launching Pano Scrobbler ($panoExe)..." -ForegroundColor Cyan
        Start-Process -FilePath $panoExe
    } else {
        Write-Host '[i] Pano Scrobbler is not installed yet.' -ForegroundColor Yellow
        if (-not $NonInteractive) {
            $ans = Read-Host '    Download and install Pano Scrobbler for Windows now? [Y/n]'
            if (-not $ans -or $ans -match '^\s*(y|yes)\s*$') {
                [void](Install-PanoScrobbler)
            }
        }
    }

    Write-Host ''
    Write-Host 'How to link Pano Scrobbler in 3 quick steps:' -ForegroundColor White
    Write-Host '  1. In Pano Scrobbler, open Settings -> Choose Apps (Scrobble from).' -ForegroundColor Cyan
    Write-Host '  2. Turn ON  "FooTuner_SMTC"  (it is visible right now because the live test track is active!).' -ForegroundColor Green
    Write-Host '  3. Optional: Turn OFF "foobar2000" in Pano Scrobbler if you want ONLY FooTuner radio IDs scrobbled.' -ForegroundColor Gray
    Write-Host ''
    Write-Host 'Note: Leave this window open until you see and check "FooTuner_SMTC" in Pano Scrobbler.' -ForegroundColor Yellow

    if (-not $NonInteractive) {
        Read-Host "`nPress Enter once FooTuner_SMTC is enabled in Pano Scrobbler (this clears the test track)"
        $stopPayload = '{"artist":"","title":"","album":"","station":"","playing":false,"ts":0}'
        [IO.File]::WriteAllText($smtcJson, $stopPayload, (New-Object System.Text.UTF8Encoding($false)))
        Write-Host '[OK] Test track cleared. Play any radio station in FooTuner to start scrobbling!' -ForegroundColor Green
    }
    return $true
}

switch ($Action) {
    'shazam'       { $ok = Install-ShazamPostSetup }
    'pano_install' { $ok = Install-PanoScrobbler }
    'pano_link'    { $ok = Start-PanoLinkHelper }
}

if (-not $NonInteractive -and $Action -ne 'pano_link') {
    Write-Host ''
    Read-Host 'Press Enter to close this window'
}
