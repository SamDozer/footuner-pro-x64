<#
.SYNOPSIS
    1-Click installer for FooTuner Pro x64 on Windows (Standard OR Portable foobar2000 v2.26+ 64-bit).
.DESCRIPTION
    Just double-click Setup_FooTuner.bat!
    - Auto-detects existing 64-bit foobar2000 (Portable OR Standard C:\Program Files\foobar2000).
    - Auto-downloads and installs missing x64 components (Columns UI, JSplitter)
      from their official GitHub Releases / foobar2000.org pages.
    - Copies the dark FM receiver theme, curated ad-free starter stations, and imports FooTuner_Pro_x64.fcl.
    - Asks before installing optional Shazam song ID (only if Python is installed).
#>
param(
    [string]$TargetDir = '',
    [switch]$SkipImport,
    [switch]$SkipDownloads,
    [switch]$NonInteractive,
    [switch]$Shazam,      # install shazamio without asking (the setup window's checkbox)
    [switch]$Utag,        # opt into the extra station directory plugin
    [switch]$SkipUtag,    # leave out the optional foo_utag station search
    [switch]$DetectOnly,  # print the foobar2000 folder setup would use, and change nothing
    [string]$NewPortableDir = '',  # install the official foobar2000 here as a portable copy, then FooTuner into it
    [switch]$Shortcuts,   # add FooTuner shortcuts to the desktop and Start menu
    [ValidateSet('', 'add', 'only')]
    [string]$StationPack = '',  # add the recommended-radio-streams stations ('only': without the FooTuner starter stations)
    [switch]$ESLyric,     # use the ESLyric panel for lyrics (not code-signed: skipped when Smart App Control is on)
    [switch]$PanoScrobbler # download & launch official Pano Scrobbler for Windows x64 (scrobbles radio tracks via SMTC)
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$SourceRoot = $PSScriptRoot

function Test-PeX64([string]$FilePath) {
    if (-not (Test-Path $FilePath)) { return $false }
    try {
        $bytes = [System.IO.File]::ReadAllBytes($FilePath)
        if ($bytes.Length -lt 64) { return $false }
        $peOff = [BitConverter]::ToInt32($bytes, 0x3C)
        if ($peOff -lt 0 -or ($peOff + 6) -gt $bytes.Length) { return $false }
        return ([BitConverter]::ToUInt16($bytes, $peOff + 4) -eq 0x8664)
    } catch {
        return $false
    }
}

function Find-FoobarDir([string]$ExplicitDir) {
    if ($ExplicitDir) {
        if (Test-Path (Join-Path $ExplicitDir 'foobar2000.exe')) { return $ExplicitDir }
        return $null
    }
    $candidates = @(
        $SourceRoot,
        (Split-Path -Parent $SourceRoot),
        (Join-Path $env:ProgramFiles 'foobar2000'),
        (Join-Path $env:LOCALAPPDATA 'Programs\foobar2000')
    )
    foreach ($dir in $candidates) {
        if ($dir -and (Test-Path (Join-Path $dir 'foobar2000.exe'))) {
            return $dir
        }
    }
    if (-not $NonInteractive -and -not $SkipImport) {
        try {
            Add-Type -AssemblyName System.Windows.Forms
            $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
            $dlg.Description = 'Select your 64-bit foobar2000 folder (containing foobar2000.exe), or click Cancel to download foobar2000 x64.'
            $dlg.ShowNewFolderButton = $false
            if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
                if (Test-Path (Join-Path $dlg.SelectedPath 'foobar2000.exe')) {
                    return $dlg.SelectedPath
                }
            }
        } catch {}
    }
    return $null
}

# Installs the official 64-bit foobar2000 into $Dir as a portable copy, separate from any other foobar2000.
# The installer comes from foobar2000.org and must carry a valid Authenticode signature from its publisher.
# The portable marker is created first: without it the installer also writes to the normal foobar2000 profile.
function Install-PortableFoobar([string]$Dir) {
    $exe = Join-Path $Dir 'foobar2000.exe'
    if (Test-Path $exe) {
        Write-Host "[OK] foobar2000 already in $Dir" -ForegroundColor Green
        return $Dir
    }
    if ($SkipDownloads) {
        Write-Host "[!] foobar2000 is not in $Dir, and downloads are turned off." -ForegroundColor Yellow
        return $null
    }
    $name = 'foobar2000-x64_v2.26.3.exe'
    try {
        $page = (Invoke-WebRequest -Uri 'https://www.foobar2000.org/download' -UseBasicParsing -TimeoutSec 30).Content
        $m = [regex]::Match($page, 'foobar2000-x64_v\d+(?:\.\d+)+\.exe')
        if ($m.Success) { $name = $m.Value }
    } catch {}
    $url = "https://www.foobar2000.org/files/$name"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('FooTuner_fb2k_' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp -Force | Out-Null
    $setup = Join-Path $tmp $name
    try {
        Write-Host "[..] Downloading foobar2000 ($name) from foobar2000.org..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri $url -OutFile $setup -UseBasicParsing -TimeoutSec 300
        $sig = Get-AuthenticodeSignature -FilePath $setup
        if ($sig.Status -ne 'Valid' -or "$($sig.SignerCertificate.Subject)" -notmatch 'Illustrate Ltd') {
            Write-Host "[!] The downloaded foobar2000 installer is not signed by its publisher. Not installing it." -ForegroundColor Red
            return $null
        }
        Write-Host "[..] Installing foobar2000 (portable) into $Dir..." -ForegroundColor Cyan
        New-Item -ItemType Directory -Path $Dir -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $Dir 'portable_mode_enabled') -Force | Out-Null
        # NSIS: /S is silent, /D must be last and unquoted
        $p = Start-Process -FilePath $setup -ArgumentList "/S /D=$Dir" -PassThru -Wait
        if ($p.ExitCode -ne 0 -or -not (Test-PeX64 $exe)) {
            Write-Host "[!] foobar2000 setup did not finish (exit code $($p.ExitCode))." -ForegroundColor Red
            return $null
        }
        # Starter settings with only Columns UI picked as the interface, so the first start opens FooTuner
        # instead of asking "New user interface module(s) found" (whose default keeps the plain look)
        $seed = Join-Path $SourceRoot 'tools\portable_seed\config.sqlite'
        $profileCfg = Join-Path $Dir 'profile\config.sqlite'
        if ((Test-Path $seed) -and -not (Test-Path $profileCfg)) {
            New-Item -ItemType Directory -Path (Split-Path $profileCfg) -Force | Out-Null
            Copy-Item $seed $profileCfg
        }
        Write-Host "[OK] Installed foobar2000 (portable): $Dir" -ForegroundColor Green
        return $Dir
    } catch {
        Write-Host "[!] Could not download foobar2000: $($_.Exception.Message)" -ForegroundColor Red
        return $null
    } finally {
        Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Close-QuickSetupDialog([int]$ProcessId, [int]$Seconds = 40) {
    try {
        Add-Type -Namespace FooTunerSetup -Name Win -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wp, IntPtr lp);
'@ -ErrorAction SilentlyContinue
        $title = 'Quick setup ' + [char]0x2013 + ' Columns UI'
        $until = (Get-Date).AddSeconds($Seconds)
        while ((Get-Date) -lt $until) {
            $h = [IntPtr]::Zero
            while (($h = [FooTunerSetup.Win]::FindWindowEx([IntPtr]::Zero, $h, [NullString]::Value, $title)) -ne [IntPtr]::Zero) {
                $owner = [uint32]0
                [void][FooTunerSetup.Win]::GetWindowThreadProcessId($h, [ref]$owner)
                if ($owner -eq $ProcessId) {
                    [void][FooTunerSetup.Win]::PostMessage($h, 0x0111, [IntPtr]2, [IntPtr]::Zero)   # WM_COMMAND IDCANCEL
                    return $true
                }
            }
            Start-Sleep -Milliseconds 300
        }
    } catch {}
    return $false
}

# Smart App Control blocks unsigned DLLs such as ESLyric: 'on' blocks, 'evaluation' may switch to 'on' later
function Get-SmartAppControlState {
    try {
        $v = Get-ItemPropertyValue 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState -ErrorAction Stop
        switch ([int]$v) { 0 { return 'off' } 1 { return 'on' } 2 { return 'evaluation' } }
    } catch {}
    return 'off'
}

function New-FooTunerShortcuts([string]$Exe, [string]$IconPath = '') {
    try {
        $sh = New-Object -ComObject WScript.Shell
        foreach ($place in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
            if (-not $place) { continue }
            $lnk = $sh.CreateShortcut((Join-Path $place 'FooTuner.lnk'))
            $lnk.TargetPath = $Exe
            $lnk.WorkingDirectory = Split-Path -Parent $Exe
            $lnk.IconLocation = if ($IconPath -and (Test-Path -LiteralPath $IconPath -PathType Leaf)) { "$IconPath,0" } else { "$Exe,0" }
            $lnk.Description = 'FooTuner Pro x64 internet radio'
            $lnk.Save()
        }
        Write-Host "[OK] Added FooTuner shortcuts to the desktop and Start menu." -ForegroundColor Green
    } catch {
        Write-Host "[i] Could not add shortcuts: $($_.Exception.Message)" -ForegroundColor DarkGray
    }
}

function Get-FooTunerFileDigest([string]$Path) {
    $reader = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($reader)).Replace('-', '').ToLowerInvariant() }
    finally { $reader.Dispose(); $sha.Dispose() }
}
$installedPaths = @{}
# Track only files supplied by the component. Users can add their own files.
function Test-ComponentFiles($Dir) {
    $inventory = Join-Path $Dir '.footuner-files.json'
    if (-not (Test-Path -LiteralPath $inventory)) { return $true }
    try {
        $files = @(Get-Content -LiteralPath $inventory -Raw -Encoding UTF8 | ConvertFrom-Json)
        foreach ($file in $files) {
            $p = Join-Path $Dir $file.path
            if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return $false }
            if ($file.sha256 -and (Get-FooTunerFileDigest $p) -ne $file.sha256) { return $false }
        }
        return $files.Count -gt 0
    } catch { return $false }
}

function Install-GitHubComponent {
    param(
        [string]$Id,
        [string]$DisplayName,
        [string]$Repo,
        [string]$PageUrl,
        [string]$FallbackUrl,
        [string]$CompRoot
    )
    # Components hosted on foobar2000.org (no GitHub repo) are resolved from their component page.
    $sourceUrl = if ($Repo) { "https://github.com/$Repo/releases/latest" } else { $PageUrl }
    $destDir = Join-Path $CompRoot $Id
    $destDll = Join-Path $destDir "$Id.dll"
    if (Test-Path -LiteralPath $destDll) {
        if ((Test-PeX64 $destDll) -and (Test-ComponentFiles $destDir)) {
            Write-Host "[OK] Component ready: $DisplayName ($Id)" -ForegroundColor Green
            return $true
        }
        Write-Host "[!] Found damaged or non-x64 $Id.dll — replacing with native x64 release..." -ForegroundColor Yellow
    }

    if ($SkipDownloads) {
        Write-Host "[MISSING] $DisplayName ($Id) -> $sourceUrl" -ForegroundColor Yellow
        return $false
    }

    Write-Host "[..] Downloading $DisplayName from $sourceUrl..." -ForegroundColor Cyan
    $downloadUrl = $FallbackUrl
    try {
        if ($Repo) {
            $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'FooTunerPro-Installer' } -TimeoutSec 15
            $asset = $rel.assets | Where-Object { $_.name -match '\.fb2k-component$' -and $_.name -notmatch '_RU\.fb2k-component$' } | Select-Object -First 1
            if ($asset -and $asset.browser_download_url) {
                $downloadUrl = $asset.browser_download_url
            }
        } elseif ($PageUrl) {
            $page = Invoke-WebRequest -Uri $PageUrl -UseBasicParsing -TimeoutSec 15
            if ($page.Content -match 'href="(/getcomponent/[^"]+\.fb2k-component)"') {
                $downloadUrl = 'https://www.foobar2000.org' + $Matches[1]
            }
        }
    } catch {
        Write-Host "    (Using pinned fallback release URL)" -ForegroundColor DarkGray
    }

    $tmpBase = Join-Path ([System.IO.Path]::GetTempPath()) ("footuner_" + $Id + "_" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
    $tmpZip  = $tmpBase + '.zip'
    try {
        Invoke-WebRequest -Uri $downloadUrl -OutFile $tmpZip -UseBasicParsing -TimeoutSec 60
        New-Item -ItemType Directory -Path $tmpBase -Force | Out-Null
        Expand-Archive -Path $tmpZip -DestinationPath $tmpBase -Force

        # Validate the native payload before touching an existing component.
        $native = Join-Path $tmpBase 'x64'
        if (Test-Path -LiteralPath $native) {
            foreach ($child in Get-ChildItem -LiteralPath $native) {
                Copy-Item -LiteralPath $child.FullName -Destination $tmpBase -Recurse -Force
            }
        }
        if (-not (Test-PeX64 (Join-Path $tmpBase "$Id.dll"))) { throw "Missing x64 $Id.dll" }
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
        $inventory = foreach ($item in Get-ChildItem -LiteralPath $tmpBase) {
            if ($item.Name -in @('x64','arm64')) { continue }
            Copy-Item -LiteralPath $item.FullName -Destination $destDir -Recurse -Force
            $files = if ($item.PSIsContainer) { Get-ChildItem -LiteralPath $item.FullName -File -Recurse } else { $item }
            foreach ($file in $files) {
                $rel = $file.FullName.Substring($tmpBase.Length + 1)
                $installedPaths["profile\user-components-x64\$Id\$rel"] = $true
                $record = @{ path = $rel }
                # Only immutable binaries. User-editable settings can change legitimately.
                if ($file.Extension -in @('.dll','.exe')) { $record.sha256 = Get-FooTunerFileDigest $file.FullName }
                $record
            }
        }
        ConvertTo-Json -InputObject @($inventory) | Set-Content -LiteralPath (Join-Path $destDir '.footuner-files.json') -Encoding UTF8
        $installedPaths["profile\user-components-x64\$Id\.footuner-files.json"] = $true
        if (-not (Test-PeX64 $destDll) -or -not (Test-ComponentFiles $destDir)) { throw "Invalid installed $Id payload" }
        Write-Host "[OK] Installed x64 component: $DisplayName" -ForegroundColor Green
        return $true
    } catch {
        Write-Host "[!] Could not auto-install $DisplayName ($($_.Exception.Message))" -ForegroundColor Yellow
        Write-Host "    Manual download: $sourceUrl" -ForegroundColor DarkYellow
        return $false
    } finally {
        Remove-Item -Path $tmpZip -Force -ErrorAction SilentlyContinue
        Remove-Item -Path $tmpBase -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if ($DetectOnly) {
    $found = Find-FoobarDir $TargetDir
    if ($found) { $found; exit 0 }
    exit 1
}

Write-Host "`n==========================================" -ForegroundColor Green
Write-Host "   FooTuner Pro x64 - 1-Click Setup" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green

if ($NewPortableDir) {
    if ($NewPortableDir -notmatch '^[a-zA-Z]:\\.+') { throw 'Choose an absolute local folder.' }
    if (Test-Path -LiteralPath $NewPortableDir) {
        $folder = Get-Item -LiteralPath $NewPortableDir -Force
        if (-not $folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-ChildItem -LiteralPath $NewPortableDir -Force | Select-Object -First 1)) {
            throw 'Choose an empty folder or use Update / repair existing.'
        }
    }
    $TargetDir = Install-PortableFoobar $NewPortableDir
    if (-not $TargetDir) { exit 1 }
}

$fbDir = Find-FoobarDir $TargetDir
if (-not $fbDir) {
    Write-Host "`n[!] 64-bit foobar2000 was not found on this PC." -ForegroundColor Yellow
    Write-Host "    1. Download and install foobar2000 v2.26+ (64-bit / x64) from:"
    Write-Host "       https://www.foobar2000.org/download" -ForegroundColor Cyan
    Write-Host "       (Both Standard and Portable installs are supported!)"
    Write-Host "    2. Double-click Setup_FooTuner.bat again."
    if (-not $NonInteractive -and -not $SkipImport) {
        try { Start-Process 'https://www.foobar2000.org/download' } catch {}
    }
    exit 1
}

$fbExe = Join-Path $fbDir 'foobar2000.exe'
if (-not (Test-PeX64 $fbExe)) {
    Write-Host "`n[!] Detected 32-bit foobar2000.exe at: $fbDir" -ForegroundColor Red
    Write-Host "    FooTuner Pro x64 requires native 64-bit foobar2000 v2.26+ (x64)."
    Write-Host "    Download 64-bit foobar2000 from: https://www.foobar2000.org/download" -ForegroundColor Cyan
    exit 1
}

# Detect Portable vs Standard installation cleanly
$isPortable = (Test-Path (Join-Path $fbDir 'portable_mode_enabled')) -or (Test-Path (Join-Path $fbDir 'profile'))
if ($isPortable) {
    $profileDir  = Join-Path $fbDir 'profile'
    $userDataDir = Join-Path $fbDir 'user-data'
    $modeLabel   = 'Portable'
} else {
    $profileDir  = Join-Path $env:APPDATA 'foobar2000-v2'
    $userDataDir = Join-Path $profileDir 'user-data'
    $modeLabel   = 'Standard (AppData\Roaming\foobar2000-v2)'
}

Write-Host "[OK] Found 64-bit foobar2000 ($modeLabel): $fbDir" -ForegroundColor Green
Write-Host "     Profile folder: $profileDir" -ForegroundColor DarkGray

# Close running foobar2000 cleanly before copying DLLs / importing layout
if (-not $SkipImport) {
    # Only this copy: another foobar2000 on the PC keeps playing
    $running = Get-Process foobar2000 -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path -ieq $fbExe) }
    if ($running) {
        Write-Host "[..] Closing running foobar2000 cleanly..." -ForegroundColor Cyan
        try {
            Start-Process -FilePath $fbExe -ArgumentList '/exit' -WorkingDirectory $fbDir -Wait -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 1200
        } catch {}
    }
}

if (Get-Process foobar2000 -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path -ieq $fbExe) }) {
    throw 'Close the selected player and retry. Setup cannot safely replace active plugins.'
}

# Auto-install missing x64 components from official GitHub Releases
$compRoot = Join-Path $profileDir 'user-components-x64'
New-Item -ItemType Directory -Path $compRoot -Force | Out-Null
$components = @(
    @{ Id = 'foo_ui_columns';    Name = 'Columns UI';  Repo = 'reupen/columns_ui';       Fallback = 'https://github.com/reupen/columns_ui/releases/download/v3.7.1/foo_ui_columns-3.7.1.x86-x64.fb2k-component' },
    @{ Id = 'foo_uie_jsplitter'; Name = 'JSplitter';   Repo = 'dima-lur/jsplitter';      Fallback = 'https://github.com/dima-lur/jsplitter/releases/download/v4.4.6/foo_uie_jsplitter_4.4.6.fb2k-component' },
    @{ Id = 'foo_utag';          Name = 'foo_utag (station directory search)'; Repo = 'smoralis/foo_utag'; Fallback = 'https://github.com/smoralis/foo_utag/releases/download/1.0.20/foo_utag.1.0.20.fb2k-component'; Optional = $true }
)
$useESLyric = $false
if ($ESLyric) {
    $sac = Get-SmartAppControlState
    if ($sac -eq 'on') {
        Write-Host "[!] Skipped ESLyric: Smart App Control is on, and Windows blocks ESLyric because it is not code-signed." -ForegroundColor Yellow
        Write-Host "    FooTuner's own lyrics panel is used instead." -ForegroundColor DarkYellow
    } else {
        if ($sac -eq 'evaluation') {
            Write-Host "[i] Smart App Control is in evaluation mode. If Windows turns it on later, it will block ESLyric; run setup again without ESLyric then." -ForegroundColor DarkGray
        }
        $components += @{ Id = 'foo_uie_eslyric'; Name = 'ESLyric (lyrics panel)'; Repo = 'ESLyric/release'; Fallback = 'https://github.com/ESLyric/release/releases/download/1.0.7.0/foo_uie_eslyric_1.0.7.0.fb2k-component'; Optional = $true }
    }
}
$allReady = $true
if ($SkipUtag -or -not $Utag) { $components = @($components | Where-Object { $_.Id -ne 'foo_utag' }) }
foreach ($c in $components) {
    try {
    $ok = Install-GitHubComponent -Id $c.Id -DisplayName $c.Name -Repo $c.Repo -PageUrl $c.Page -FallbackUrl $c.Fallback -CompRoot $compRoot
    if (-not $ok -and -not $c.Optional) { $allReady = $false }
    if ($ok -and $c.Id -eq 'foo_uie_eslyric') {
        # Lets FooTuner pass identified songs to ESLyric (its script interface is off by default)
        $eslSwitch = Join-Path (Join-Path $compRoot 'foo_uie_eslyric') 'enable_script_control'
        if (-not (Test-Path $eslSwitch)) { New-Item -ItemType File -Path $eslSwitch -Force | Out-Null }
        $useESLyric = $true
    }
    } catch {
        if (-not $c.Optional) { throw }
        Write-Warning "Skipped optional $($c.Name): $($_.Exception.Message)"
    }
}

if (-not $allReady) {
    Write-Host "`n[!] One or more components could not be downloaded automatically (check internet connection)." -ForegroundColor Yellow
    Write-Host "    Run Setup again and select Update / repair existing for this folder: $fbDir"
    exit 1
}

# Copy FooTuner theme, tools, and FCL layout into the active foobar2000 profile folder
New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $userDataDir 'stations') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $profileDir 'lyrics') -Force | Out-Null

# Journal only the package files touched by this invocation. Do not replace an entire
# user theme directory: personal files and the player's own database are out of scope.
$srcTheme = Join-Path $SourceRoot 'profile\themes\footuner'
$dstLayouts = Join-Path $profileDir 'layouts'
$dstFcl = Join-Path $dstLayouts 'FooTuner_Pro_x64.fcl'
$journal = New-Object System.Collections.Stack
function Install-ProfileFile([string]$Relative) {
    $source = Join-Path (Join-Path $SourceRoot 'profile') $Relative
    $target = Join-Path $profileDir $Relative
    if ([IO.Path]::GetFullPath($source) -ieq [IO.Path]::GetFullPath($target)) { return }
    $installedPaths["profile\$Relative"] = $true
    $parent = Split-Path -Parent $target
    [void][IO.Directory]::CreateDirectory($parent)
    $expected = Get-FooTunerFileDigest $source
    $exists = [IO.File]::Exists($target)
    if ($exists -and (Get-FooTunerFileDigest $target) -eq $expected) { return }
    $temp = Join-Path $parent ('.ft-' + [guid]::NewGuid().ToString('N'))
    $backup = $null
    try {
        [IO.File]::Copy($source, $temp)
        if ((Get-FooTunerFileDigest $temp) -ne $expected) { throw "Incomplete copy: $Relative" }
        if ($exists) {
            $backup = $temp + '.previous'
            [IO.File]::Move($target, $backup)
        }
        $journal.Push(@{ Target = $target; Backup = $backup; Expected = $expected })
        [IO.File]::Move($temp, $target)
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}
$themeRoot = (Get-Item -LiteralPath $srcTheme).FullName
$layoutNames = @('FooTuner_Pro_x64.fcl','FooTuner_Pro_x64_ESLyric.fcl','FooTuner_Pro_x64_Lyrics.fcl','FooTuner_Pro_x64_Recordings.fcl','FooTuner_Colors_Slate.fcl','FooTuner_Colors_WarmTube.fcl')
if (!(Test-Path -LiteralPath "$themeRoot\js\pro\footuner_pro_theme.js" -PathType Leaf) -or
    !(Test-Path -LiteralPath "$SourceRoot\profile\layouts\FooTuner_Pro_x64.fcl" -PathType Leaf)) {
    throw 'Incomplete package. Download the full installer again.'
}
try {
    foreach ($sourceFile in Get-ChildItem -LiteralPath $themeRoot -File -Recurse) {
        Install-ProfileFile ('themes\footuner\' + $sourceFile.FullName.Substring($themeRoot.Length + 1))
    }
    foreach ($name in $layoutNames) {
        if (Test-Path -LiteralPath "$SourceRoot\profile\layouts\$name" -PathType Leaf) {
            Install-ProfileFile "layouts\$name"
        }
    }
} catch {
    $failure = $_
    foreach ($entry in $journal) {
        try {
            if ([IO.File]::Exists($entry.Target)) {
                if ((Get-FooTunerFileDigest $entry.Target) -ne $entry.Expected) { throw 'File changed during setup' }
                [IO.File]::Delete($entry.Target)
            }
            if ($entry.Backup) { [IO.File]::Move($entry.Backup, $entry.Target) }
        } catch { Write-Warning "Check $($entry.Target). Previous file: $($entry.Backup). $($_.Exception.Message)" }
    }
    throw $failure
}
foreach ($entry in $journal) {
    if ($entry.Backup) { Remove-Item -LiteralPath $entry.Backup -Force -ErrorAction SilentlyContinue }
}
Write-Host "[OK] Theme and layout files ready." -ForegroundColor Green

# Ensure user-data\settings.ini exists (never overwrite existing user settings)
$settingsIni = Join-Path $userDataDir 'settings.ini'
$exampleIni  = Join-Path $SourceRoot 'user-data\settings.example.ini'
if (-not (Test-Path $settingsIni) -and (Test-Path $exampleIni)) {
    Copy-Item $exampleIni $settingsIni
    Write-Host "[OK] Created settings.ini template." -ForegroundColor Green
}

# FooTuner adds the recommended stations on its next start (stations panel reads and removes this file)
if ($StationPack) {
    $packFlag = Join-Path $userDataDir 'stations\add_recommended_stations.flag'
    Set-Content -Path $packFlag -Value $StationPack -Encoding ASCII
    Write-Host "[OK] Recommended stations will be added when FooTuner starts." -ForegroundColor Green
}

# Build native Windows SMTC / Pano Scrobbler bridge (FooTuner_SMTC.exe) using built-in .NET csc.exe
$smtcSrc = Join-Path $profileDir 'themes\footuner\tools\smtc_bridge.cs'
$smtcExe = Join-Path $userDataDir 'stations\FooTuner_SMTC.exe'
$cscExe  = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$winMedia = 'C:\Windows\System32\WinMetadata\Windows.Media.winmd'
$winFound = 'C:\Windows\System32\WinMetadata\Windows.Foundation.winmd'
$winStor  = 'C:\Windows\System32\WinMetadata\Windows.Storage.winmd'
if ((Test-Path $smtcSrc) -and (Test-Path $cscExe) -and (Test-Path $winMedia) -and (Test-Path $winFound) -and (Test-Path $winStor)) {
    $needsBuild = (-not (Test-Path $smtcExe)) -or ((Get-Item $smtcSrc).LastWriteTimeUtc -gt (Get-Item $smtcExe).LastWriteTimeUtc)
    if ($needsBuild) {
        Write-Host "[..] Building Windows Media / Pano Scrobbler SMTC bridge (FooTuner_SMTC.exe)..." -ForegroundColor Cyan
        try {
            # Only this copy's bridge: another FooTuner on the PC keeps its media keys
            Get-Process FooTuner_SMTC -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path -ieq $smtcExe) } | Stop-Process -Force -ErrorAction SilentlyContinue
            & $cscExe /nologo /target:winexe /out:$smtcExe `
                /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.dll' `
                /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.InteropServices.WindowsRuntime.dll' `
                /r:'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.Runtime.WindowsRuntime.dll' `
                /r:$winMedia /r:$winFound /r:$winStor `
                /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll `
                $smtcSrc | Out-Null
            if ($LASTEXITCODE -eq 0 -and (Test-Path $smtcExe)) {
                Write-Host "[OK] Windows SMTC bridge ready (works with Pano Scrobbler -> Last.fm / Discord)." -ForegroundColor Green
            }
        } catch {
            Write-Host "[i] Skipped optional SMTC bridge build." -ForegroundColor DarkGray
        }
    } else {
        Write-Host "[OK] Windows SMTC bridge already up to date." -ForegroundColor Green
    }
}

# Optional: migrate existing classic FooTuner mtags if present and Node.js is installed.
# First install only: the sync rebuilds the whole list, which would drop stations added since.
$mtagsDir = Join-Path $userDataDir 'mtags'
$syncScript = Join-Path $SourceRoot 'tools\sync_station_catalog.mjs'
$catalogFile = Join-Path $userDataDir 'stations\stations_catalog.json'
if (-not (Test-Path $catalogFile) -and (Test-Path $mtagsDir) -and (Test-Path $syncScript) -and (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[..] Syncing existing stations from user-data\mtags..." -ForegroundColor Cyan
    node $syncScript $fbDir
}

# Optional (opt-in): universal Shazam song ID needs Python + shazamio. Never installed without asking.
# Runs Python without letting its stderr stop setup: under ErrorActionPreference=Stop, Windows PowerShell 5.1
# turns redirected stderr from a program into a terminating error.
function Test-PyExit {
    param([string]$Python, [string[]]$PyArgs)
    $ErrorActionPreference = 'Continue'
    try {
        & $Python @PyArgs 2>&1 | Out-Null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
}
if (-not $SkipImport -and -not $SkipDownloads) {
    $pyCmd = Get-Command py -ErrorAction SilentlyContinue
    if (-not $pyCmd) { $pyCmd = Get-Command python -ErrorAction SilentlyContinue }
    if ($pyCmd) {
        $hasShazam = Test-PyExit $pyCmd.Source @('-c', 'import shazamio')
        $answer = 'n'
        if (-not $hasShazam -and $Shazam) {
            $answer = 'y'
        } elseif (-not $hasShazam -and -not $NonInteractive) {
            Write-Host "`n[?] Optional: enable Shazam song ID for every station? (installs the Python package 'shazamio')" -ForegroundColor Cyan
            Write-Host "    FIP & NTS live song ID already work without it." -ForegroundColor DarkGray
            $answer = Read-Host "    Install shazamio now? [y/N]"
        }
        if ($hasShazam) {
            Write-Host "[OK] Universal Shazam song ID (shazamio) already ready." -ForegroundColor Green
        } elseif ($answer -notmatch '^\s*(y|yes)\s*$') {
            Write-Host "[i] Skipped optional Shazam ID. Enable it later with: $($pyCmd.Name) -m pip install shazamio" -ForegroundColor DarkGray
        } else {
            Write-Host "[..] Enabling universal Shazam song ID (installing shazamio)..." -ForegroundColor Cyan
            if (Test-PyExit $pyCmd.Source @('-m', 'pip', 'install', '--quiet', 'shazamio')) {
                Write-Host "[OK] Universal Shazam song ID enabled!" -ForegroundColor Green
            } else {
                Write-Host "[i] Skipped optional Shazam install (FIP & NTS live song ID still work out of the box)." -ForegroundColor DarkYellow
            }
        }
    } else {
        Write-Host "[i] Live song ID works out of the box for FIP / Radio France & NTS." -ForegroundColor DarkCyan
        Write-Host "    (Install Python 3 if you ever want universal Shazam ID for every other station.)" -ForegroundColor DarkGray
    }
}

if ($PanoScrobbler -and -not $SkipDownloads) {
    $extrasScript = Join-Path $profileDir 'themes\footuner\tools\setup_extras.ps1'
    if (Test-Path $extrasScript) {
        Write-Host "`n[..] Optional: Installing Pano Scrobbler for Windows x64..." -ForegroundColor Cyan
        try {
            & $extrasScript -Action pano_install -ProfileDir $profileDir -UserDataDir $userDataDir -NonInteractive
        } catch {
            Write-Host "[i] Skipped optional Pano Scrobbler download (you can install or link it anytime from Menu -> Scrobbling & Song ID)." -ForegroundColor DarkYellow
        }
    }
}

if ($NewPortableDir -or ($isPortable -and (Test-Path -LiteralPath (Join-Path $fbDir 'FooTuner.files.json')))) {
    & (Join-Path $SourceRoot 'tools\portable_maintenance.ps1') -Register -Directory $fbDir -InstalledPaths $installedPaths -Fresh:([bool]$NewPortableDir)
}

if ($Shortcuts) {
    $shortcutIco = Join-Path $profileDir 'themes\footuner\images\footuner_logo.ico'
    New-FooTunerShortcuts $fbExe $shortcutIco
}

# Import official Columns UI .fcl layout and launch foobar2000
$eslFcl = Join-Path $dstLayouts 'FooTuner_Pro_x64_ESLyric.fcl'
if ($useESLyric -and (Test-Path $eslFcl)) { $dstFcl = $eslFcl }
if (-not $SkipImport -and (Test-Path $dstFcl)) {
    Write-Host "`n[..] Importing dark FM receiver layout and launching foobar2000..." -ForegroundColor Cyan
    Write-Host "     Note: this sets Columns UI playlist columns to Stream / Time and hides the status pane (View > Status pane brings it back)." -ForegroundColor DarkGray
    $fbProc = Start-Process -FilePath $fbExe -ArgumentList "/columnsui:import-quiet `"$dstFcl`"" -WorkingDirectory $fbDir -PassThru
    if ($NewPortableDir) {
        # A new copy's first start shows Columns UI's "Quick setup" dialog, whose OK replaces the FooTuner layout
        # with a stock one. Close it (same as Cancel) in this copy only; if it never appears, nothing happens.
        Close-QuickSetupDialog $fbProc.Id
        Write-Host "[OK] Done! FooTuner is open. Next time, start it from the FooTuner shortcut." -ForegroundColor Green
    } else {
        Write-Host "[OK] Done! If foobar2000 asks you to pick a User Interface Module on first start, choose 'Columns UI'." -ForegroundColor Green
    }
    $starterCount = 0
    try { $starterCount = @((Get-Content -Raw -Encoding UTF8 (Join-Path $profileDir 'themes\footuner\starter_stations.json') | ConvertFrom-Json).stations).Count } catch {}
    if ($starterCount -gt 0) {
        Write-Host "     $starterCount ad-free starter stations (FIP, NTS, BBC 6 Music, KEXP, WFMU, SomaFM and more) are pre-loaded on a fresh install." -ForegroundColor Green
    }
} else {
    Write-Host "`n[OK] Preflight & setup check complete!" -ForegroundColor Green
}
