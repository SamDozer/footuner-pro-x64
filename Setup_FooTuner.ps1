<#
.SYNOPSIS
    FooTuner Pro x64 setup window.
.DESCRIPTION
    install.ps1 does all the installing. This window only collects the choices, runs it, and shows its output.
#>
param([switch]$NoShow)

$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'install.ps1'
$logFile = Join-Path ([IO.Path]::GetTempPath()) 'FooTuner_setup.log'
$defaultNewDir = Join-Path $env:LOCALAPPDATA 'Programs\FooTuner'

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace FooTuner -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
'@
[void][FooTuner.Native]::SetProcessDPIAware()
[Windows.Forms.Application]::EnableVisualStyles()

# $NewCopy: install the official foobar2000 into $Folder first, as a portable copy with its own shortcuts
function Get-SetupArgs([string]$Folder, [bool]$Utag, [bool]$Shazam, [bool]$NewCopy = $false, [string]$Pack = '', [bool]$ESLyric = $false) {
    $a = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -NonInteractive' -f $installer
    if ($NewCopy) { $a += ' -NewPortableDir "{0}" -Shortcuts' -f $Folder.TrimEnd('\') }
    else { $a += ' -TargetDir "{0}"' -f $Folder.TrimEnd('\') }
    if (-not $Utag) { $a += ' -SkipUtag' }
    if ($Shazam) { $a += ' -Shazam' }
    if ($Pack) { $a += ' -StationPack ' + $Pack }
    if ($ESLyric) { $a += ' -ESLyric' }
    return $a
}

function Read-SharedText([string]$Path) {
    if (-not (Test-Path $Path)) { return '' }
    $oem = [Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
    $fs = New-Object IO.FileStream($Path, 'Open', 'Read', 'ReadWrite')
    try { return (New-Object IO.StreamReader($fs, $oem)).ReadToEnd() } finally { $fs.Dispose() }
}

# Folder text is user input: a missing drive or odd characters just mean "not there"
function Test-FoobarFolder([string]$Folder) {
    try { return [IO.File]::Exists([IO.Path]::Combine($Folder.Trim().Trim('"'), 'foobar2000.exe')) } catch { return $false }
}

# A new copy goes into an empty folder, or one that already holds an earlier FooTuner copy
function Test-NewCopyFolder([string]$Folder) {
    try {
        $f = $Folder.Trim().Trim('"')
        if (-not [IO.Path]::IsPathRooted($f)) { return $false }
        if (-not [IO.Directory]::Exists($f)) { return $true }
        if (Test-FoobarFolder $f) { return $true }
        return -not [IO.Directory]::EnumerateFileSystemEntries($f).GetEnumerator().MoveNext()
    } catch { return $false }
}

# Where install.ps1 would put FooTuner, or '' when it finds no foobar2000
function Find-Foobar {
    $found = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -DetectOnly -NonInteractive
    if ($LASTEXITCODE -eq 0 -and $found) { return [string]@($found)[-1] }
    return ''
}

function Test-HasFooTuner([string]$Folder) {
    (Test-Path (Join-Path $Folder 'profile\themes\footuner')) -or
        (-not (Test-Path (Join-Path $Folder 'portable_mode_enabled')) -and (Test-Path (Join-Path $env:APPDATA 'foobar2000-v2\themes\footuner')))
}

$back = [Drawing.Color]::FromArgb(19, 23, 34)
$field = [Drawing.Color]::FromArgb(30, 36, 51)
$text = [Drawing.Color]::FromArgb(232, 236, 244)
$dim = [Drawing.Color]::FromArgb(150, 160, 178)
$green = [Drawing.Color]::FromArgb(34, 197, 94)
$faint = [Drawing.Color]::FromArgb(96, 105, 122)
$bold = New-Object Drawing.Font('Segoe UI', 9.5, [Drawing.FontStyle]::Bold)

function New-Control([string]$Type, [int]$X, [int]$Y, [int]$W, [int]$H, [string]$Caption = '') {
    $c = New-Object "System.Windows.Forms.$Type"
    $c.SetBounds($X, $Y, $W, $H)
    if ($Caption) { $c.Text = $Caption }
    $form.Controls.Add($c)
    return $c
}

function New-Button([int]$X, [int]$Y, [int]$W, [string]$Caption) {
    $b = New-Control Button $X $Y $W 32 $Caption
    $b.FlatStyle = 'Flat'
    $b.BackColor = $field
    $b.FlatAppearance.BorderColor = $dim
    return $b
}

function New-Field([int]$Y) {
    $t = New-Control TextBox 42 $Y 470 26
    $t.BackColor = $field
    $t.ForeColor = $text
    $t.BorderStyle = 'FixedSingle'
    return $t
}

function New-Note([int]$X, [int]$Y, [int]$W, [int]$H, [string]$Caption) {
    $l = New-Control Label $X $Y $W $H $Caption
    $l.ForeColor = $dim
    return $l
}

$form = New-Object System.Windows.Forms.Form
$form.SuspendLayout()
$form.Text = 'FooTuner Pro x64 Setup'
$form.AutoScaleDimensions = New-Object Drawing.SizeF(96, 96)
$form.AutoScaleMode = 'Dpi'
$form.ClientSize = New-Object Drawing.Size(640, 730)
$form.FormBorderStyle = 'FixedSingle'
$form.MaximizeBox = $false
$form.StartPosition = 'CenterScreen'
$form.BackColor = $back
$form.ForeColor = $text
$form.Font = New-Object Drawing.Font('Segoe UI', 9.5)

$title = New-Control Label 20 14 600 30 'FooTuner Pro x64'
$title.Font = New-Object Drawing.Font('Segoe UI', 16, [Drawing.FontStyle]::Bold)
$title.ForeColor = $green
[void](New-Note 22 46 600 20 'Internet radio that runs inside the foobar2000 music player.')

$heading = New-Control Label 22 76 600 22 'How do you want FooTuner?'
$heading.Font = $bold

$newCopy = New-Control RadioButton 22 100 600 24 'Ready to go (recommended)'
$newCopy.Font = $bold
[void](New-Note 42 124 576 36 ("Setup gets foobar2000 from foobar2000.org and puts it in its own folder (a portable install).`n" +
    "Any other foobar2000 on this PC stays as it is. To remove FooTuner, delete this folder:"))
$newBox = New-Field 162
$change = New-Button 522 159 96 'Change...'

$existing = New-Control RadioButton 22 196 600 24 'Add it to a foobar2000 I already use'
$existing.Font = $bold
[void](New-Note 42 220 576 20 "For foobar2000 users. FooTuner replaces that player's layout. Its folder:")
$folderBox = New-Field 242
$browse = New-Button 522 239 96 'Browse...'

$whyHead = New-Control Label 22 280 600 22 'What setup installs, and why'
$whyHead.Font = $bold
$parts = @(
    @('foobar2000', 'the music player FooTuner runs in (only for Ready to go)'),
    @('Columns UI', 'draws the FooTuner layout'),
    @('JSplitter', "runs FooTuner's own panels"),
    @('Console panel', 'shows what the radio is doing, for troubleshooting'),
    @('OpenLyrics', 'lyrics for your own music files')
)
$y = 304
$fbRow = $null
foreach ($p in $parts) {
    $name = New-Control Label 42 $y 120 19 $p[0]
    $why = New-Note 162 $y 456 19 $p[1]
    if (-not $fbRow) { $fbRow = @($name, $why) }
    $y += 19
}
$utagBox = New-Control CheckBox 42 402 576 24 'Station search (foo_utag): find stations in online directories'
$utagBox.Checked = $true
$shazamBox = New-Control CheckBox 42 426 576 24 'Shazam song ID for every station (needs Python; installs shazamio)'
if (-not ((Get-Command py -ErrorAction SilentlyContinue) -or (Get-Command python -ErrorAction SilentlyContinue))) {
    $shazamBox.Enabled = $false
    $shazamBox.Text = 'Shazam song ID: install Python 3 first, then run setup again'
}
# Optional ESLyric lyrics panel. Its DLL is not code-signed, so Smart App Control blocks it.
$eslBox = New-Control CheckBox 42 450 576 24 'ESLyric lyrics panel instead of FooTuner''s own (optional; not code-signed)'
$sacState = 0
try { $sacState = [int](Get-ItemPropertyValue 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState -ErrorAction Stop) } catch {}
if ($sacState -eq 1) {
    $eslBox.Enabled = $false
    $eslBox.Text = 'ESLyric lyrics panel: Windows Smart App Control blocks it on this PC'
}
# Which station list to start with (both lists ship in the zip)
$packCount = 0
$starterCount = 0
try { $packCount = @((Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'profile\themes\footuner\recommended_stations.json') | ConvertFrom-Json).stations).Count } catch {}
try { $starterCount = @((Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'profile\themes\footuner\starter_stations.json') | ConvertFrom-Json).stations).Count } catch {}
[void](New-Control Label 42 483 70 22 'Stations:')
$packBox = New-Control ComboBox 112 480 506 26
$packBox.DropDownStyle = 'DropDownList'
$packBox.FlatStyle = 'Flat'
$packBox.BackColor = $field
$packBox.ForeColor = $text
# Drawn by hand so the list matches the dark window (a plain drop-down list stays white)
$packBox.DrawMode = 'OwnerDrawFixed'
$packBox.Add_DrawItem({
    param($s, $e)
    if ($e.Index -lt 0) { return }
    $sel = ($e.State -band [Windows.Forms.DrawItemState]::Selected) -ne 0
    $bg = New-Object Drawing.SolidBrush($(if ($sel) { $green } else { $field }))
    $e.Graphics.FillRectangle($bg, $e.Bounds)
    $bg.Dispose()
    [Windows.Forms.TextRenderer]::DrawText($e.Graphics, [string]$s.Items[$e.Index], $s.Font, $e.Bounds, $(if ($sel) { $back } else { $text }), [Windows.Forms.TextFormatFlags]'VerticalCenter, Left, EndEllipsis')
})
[void]$packBox.Items.Add("FooTuner starter stations ($starterCount): FIP, NTS, SomaFM, KEXP and more")
if ($packCount) {
    [void]$packBox.Items.Add("Recommended stations ($packCount, by genre, each with a short bio)")
    [void]$packBox.Items.Add("Both ($($starterCount + $packCount) stations)")
}
$packBox.SelectedIndex = 0
$packNote = New-Note 42 508 576 18 'Recommended stations: the recommended-radio-streams list. Add or remove them later in the ☰ menu.'
$packNote.Font = New-Object Drawing.Font('Segoe UI', 8.5)
$licence = New-Control LinkLabel 42 530 576 20 "All parts come from their official pages. Ready to go means you accept foobar2000's licence."
$licence.LinkArea = New-Object Windows.Forms.LinkArea(($licence.Text.IndexOf("foobar2000's licence")), 20)
$licence.LinkColor = $green
$licence.ActiveLinkColor = $text
$licence.ForeColor = $dim

$status = New-Control Label 22 556 596 20
$bar = New-Control ProgressBar 22 580 596 8
$bar.MarqueeAnimationSpeed = 30
$bar.Style = 'Blocks'
$logBox = New-Control TextBox 22 596 596 80
$logBox.Multiline = $true
$logBox.ReadOnly = $true
$logBox.ScrollBars = 'Vertical'
$logBox.BackColor = $field
$logBox.ForeColor = $dim
$logBox.BorderStyle = 'FixedSingle'
$logBox.Font = New-Object Drawing.Font('Consolas', 8.5)

$copyLog = New-Button 288 686 100 'Copy log'
$install = New-Button 398 686 110 'Install'
$install.BackColor = $green
$install.ForeColor = $back
$install.Font = $bold
$close = New-Button 518 686 100 'Close'
$form.ResumeLayout($false)
$form.PerformLayout()

function Update-Mode {
    $isNew = $newCopy.Checked
    $newBox.Enabled = $isNew
    $change.Enabled = $isNew
    $folderBox.Enabled = -not $isNew
    $browse.Enabled = -not $isNew
    $fbRow[0].ForeColor = $(if ($isNew) { $text } else { $faint })
    $fbRow[1].ForeColor = $(if ($isNew) { $dim } else { $faint })
}
$newCopy.Add_CheckedChanged({ Update-Mode })
$existing.Add_CheckedChanged({ Update-Mode })

$script:proc = $null
$script:extraArgs = ''
$script:doneText = ''
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 300
$timer.Add_Tick({
    $out = Read-SharedText $logFile
    $running = -not $script:proc.HasExited
    if (-not $running) {
        $timer.Stop()
        $err = Read-SharedText "$logFile.err"
        $out = (Read-SharedText $logFile) + $err
        $bar.Style = 'Blocks'
        $install.Enabled = $true
        if ($script:proc.ExitCode -eq 0) {
            $bar.Value = 100
            $status.ForeColor = $green
            $status.Text = $script:doneText
            $install.Text = 'Run again'
        } else {
            $status.ForeColor = [Drawing.Color]::Salmon
            $status.Text = 'Setup did not finish. Click "Copy log" and paste it into a GitHub issue.'
            $install.Text = 'Retry'
        }
    }
    $out = $out -replace "`r?`n", "`r`n"
    if ($logBox.Text -ne $out) {
        $logBox.Text = $out
        $logBox.SelectionStart = $logBox.TextLength
        $logBox.ScrollToCaret()
        if ($running) {
            $last = @($out -split "`r`n" | Where-Object { $_.Trim() }) | Select-Object -Last 1
            if ($last) { $status.Text = $last.Trim() }
        }
    }
})

$install.Add_Click({
    $isNew = $newCopy.Checked
    $folder = $(if ($isNew) { $newBox.Text } else { $folderBox.Text }).Trim().Trim('"')
    $status.ForeColor = [Drawing.Color]::Salmon
    if ($isNew -and -not (Test-NewCopyFolder $folder)) {
        $status.Text = 'That folder already has other files in it. Pick an empty folder.'
        return
    }
    if (-not $isNew -and -not (Test-FoobarFolder $folder)) {
        $status.Text = 'foobar2000.exe is not in that folder. Use Browse, or choose Ready to go.'
        return
    }
    $script:doneText = $(if ($isNew) { 'Done. Open FooTuner from its desktop or Start menu shortcut.' }
        else { 'Done. If foobar2000 asks for a User Interface Module, choose Columns UI.' })
    Remove-Item $logFile, "$logFile.err" -Force -ErrorAction SilentlyContinue
    $status.ForeColor = $text
    $status.Text = 'Starting...'
    $logBox.Text = ''
    $install.Enabled = $false
    $bar.Style = 'Marquee'
    $pack = @('', 'only', 'add')[[Math]::Max(0, $packBox.SelectedIndex)]
    $argLine = (Get-SetupArgs $folder $utagBox.Checked $shazamBox.Checked $isNew $pack $eslBox.Checked) + $script:extraArgs
    $script:proc = Start-Process powershell.exe -ArgumentList $argLine -NoNewWindow -PassThru `
        -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err"
    $null = $script:proc.Handle   # without this, PowerShell 5.1 loses the exit code
    $timer.Start()
})

$browse.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = 'Select the folder that contains foobar2000.exe'
    $dlg.ShowNewFolderButton = $false
    if ($folderBox.Text -and (Test-Path $folderBox.Text)) { $dlg.SelectedPath = $folderBox.Text }
    if ($dlg.ShowDialog($form) -eq 'OK') { $folderBox.Text = $dlg.SelectedPath }
})
$change.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = 'Pick where FooTuner goes. Setup makes a FooTuner folder inside it.'
    if ($newBox.Text -and (Test-Path (Split-Path $newBox.Text -Parent))) { $dlg.SelectedPath = Split-Path $newBox.Text -Parent }
    if ($dlg.ShowDialog($form) -eq 'OK') {
        $p = $dlg.SelectedPath
        if ((Split-Path $p -Leaf) -ne 'FooTuner') { $p = Join-Path $p 'FooTuner' }
        $newBox.Text = $p
    }
})
$licence.Add_LinkClicked({ Start-Process 'https://www.foobar2000.org/license' })
$copyLog.Add_Click({ if ($logBox.Text) { [Windows.Forms.Clipboard]::SetText($logBox.Text) } })
$close.Add_Click({ $form.Close() })
$form.Add_FormClosing({
    if ($script:proc -and -not $script:proc.HasExited) {
        $_.Cancel = $true
        $status.Text = 'Setup is still running. Wait for it to finish.'
    }
})

# Ready to go unless this PC already runs FooTuner in another foobar2000 (then setup updates that one)
$newBox.Text = $defaultNewDir
$found = Find-Foobar
if ($found) { $folderBox.Text = $found }
if ($found -and -not (Test-FoobarFolder $defaultNewDir) -and (Test-HasFooTuner $found)) {
    $existing.Checked = $true
    $status.Text = 'FooTuner is already in this foobar2000. Press Install to update it.'
} else {
    $newCopy.Checked = $true
    $status.Text = $(if (Test-FoobarFolder $defaultNewDir) { 'FooTuner is already installed. Press Install to update it.' } else { 'Ready. Press Install.' })
}
Update-Mode

if (-not $NoShow) {
    $form.Add_Shown({
        [void][FooTuner.Native]::ShowWindow([FooTuner.Native]::GetConsoleWindow(), 0)
        $form.Activate()
        $install.Focus()
    })
    [void]$form.ShowDialog()
}
