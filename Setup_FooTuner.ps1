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

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace FooTuner -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
'@
[void][FooTuner.Native]::SetProcessDPIAware()
[Windows.Forms.Application]::EnableVisualStyles()

function Get-SetupArgs([string]$Folder, [bool]$Utag, [bool]$Shazam) {
    $a = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -NonInteractive -TargetDir "{1}"' -f $installer, $Folder.TrimEnd('\')
    if (-not $Utag) { $a += ' -SkipUtag' }
    if ($Shazam) { $a += ' -Shazam' }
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

# Where install.ps1 would put FooTuner, or '' when it finds no foobar2000
function Find-Foobar {
    $found = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -DetectOnly -NonInteractive
    if ($LASTEXITCODE -eq 0 -and $found) { return [string]@($found)[-1] }
    return ''
}

$back = [Drawing.Color]::FromArgb(19, 23, 34)
$field = [Drawing.Color]::FromArgb(30, 36, 51)
$text = [Drawing.Color]::FromArgb(232, 236, 244)
$dim = [Drawing.Color]::FromArgb(150, 160, 178)
$green = [Drawing.Color]::FromArgb(34, 197, 94)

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

$form = New-Object System.Windows.Forms.Form
$form.SuspendLayout()
$form.Text = 'FooTuner Pro x64 Setup'
$form.AutoScaleDimensions = New-Object Drawing.SizeF(96, 96)
$form.AutoScaleMode = 'Dpi'
$form.ClientSize = New-Object Drawing.Size(640, 500)
$form.FormBorderStyle = 'FixedSingle'
$form.MaximizeBox = $false
$form.StartPosition = 'CenterScreen'
$form.BackColor = $back
$form.ForeColor = $text
$form.Font = New-Object Drawing.Font('Segoe UI', 9.5)

$title = New-Control Label 20 16 600 30 'FooTuner Pro x64'
$title.Font = New-Object Drawing.Font('Segoe UI', 16, [Drawing.FontStyle]::Bold)
$title.ForeColor = $green
$sub = New-Control Label 22 48 600 22 'Internet radio for foobar2000. If foobar2000 is open, setup closes and restarts it.'
$sub.ForeColor = $dim

[void](New-Control Label 22 84 600 20 'foobar2000 folder (64-bit, v2.26 or newer)')
$folderBox = New-Control TextBox 22 106 490 26
$folderBox.BackColor = $field
$folderBox.ForeColor = $text
$folderBox.BorderStyle = 'FixedSingle'
$browse = New-Button 522 104 96 'Browse...'

$utagBox = New-Control CheckBox 22 144 600 24 'Station directory search (foo_utag)'
$utagBox.Checked = $true
$shazamBox = New-Control CheckBox 22 170 600 24 'Shazam song ID for every station (installs the Python package shazamio)'
if (-not ((Get-Command py -ErrorAction SilentlyContinue) -or (Get-Command python -ErrorAction SilentlyContinue))) {
    $shazamBox.Enabled = $false
    $shazamBox.Text = 'Shazam song ID: install Python 3 first, then run setup again'
}

$status = New-Control Label 22 208 596 20
$bar = New-Control ProgressBar 22 232 596 8
$bar.MarqueeAnimationSpeed = 30
$bar.Style = 'Blocks'
$logBox = New-Control TextBox 22 252 596 190
$logBox.Multiline = $true
$logBox.ReadOnly = $true
$logBox.ScrollBars = 'Vertical'
$logBox.BackColor = $field
$logBox.ForeColor = $dim
$logBox.BorderStyle = 'FixedSingle'
$logBox.Font = New-Object Drawing.Font('Consolas', 8.5)

$getFoobar = New-Button 22 454 150 'Install foobar2000'
$copyLog = New-Button 288 454 100 'Copy log'
$install = New-Button 398 454 110 'Install'
$install.BackColor = $green
$install.ForeColor = $back
$install.Font = New-Object Drawing.Font('Segoe UI', 9.5, [Drawing.FontStyle]::Bold)
$close = New-Button 518 454 100 'Close'
$form.ResumeLayout($false)
$form.PerformLayout()

$script:proc = $null
$script:extraArgs = ''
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
            $status.Text = 'Done. If foobar2000 asks for a User Interface Module, choose Columns UI.'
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
    $folder = $folderBox.Text.Trim().Trim('"')
    if (-not (Test-FoobarFolder $folder)) {
        $status.ForeColor = [Drawing.Color]::Salmon
        $status.Text = 'foobar2000.exe is not in that folder. Use Browse, or Install foobar2000.'
        return
    }
    Remove-Item $logFile, "$logFile.err" -Force -ErrorAction SilentlyContinue
    $status.ForeColor = $text
    $status.Text = 'Starting...'
    $logBox.Text = ''
    $install.Enabled = $false
    $bar.Style = 'Marquee'
    $argLine = (Get-SetupArgs $folder $utagBox.Checked $shazamBox.Checked) + $script:extraArgs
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
# winget downloads the official installer from foobar2000.org and checks its hash. --interactive keeps the
# installer on screen, so the user reads its licence and picks the folder.
$script:winget = (Get-Command winget.exe -ErrorAction SilentlyContinue).Source
$wait = New-Object System.Windows.Forms.Timer
$wait.Interval = 500
$wait.Add_Tick({
    if (-not $script:getter.HasExited) { return }
    $wait.Stop()
    $install.Enabled = $true
    $getFoobar.Enabled = $true
    $found = Find-Foobar
    if ($found) {
        $folderBox.Text = $found
        $status.ForeColor = $green
        $status.Text = 'foobar2000 is installed. Press Install to add FooTuner.'
    } else {
        $script:winget = $null   # next click opens the download page instead
        $status.ForeColor = [Drawing.Color]::Salmon
        $status.Text = 'foobar2000 not found. Use Browse, or press Install foobar2000 for the download page.'
    }
})
$getFoobar.Add_Click({
    if (-not $script:winget) { Start-Process 'https://www.foobar2000.org/download'; return }
    $install.Enabled = $false
    $getFoobar.Enabled = $false
    $status.ForeColor = $text
    $status.Text = 'Getting foobar2000 from foobar2000.org. Follow its installer window.'
    $script:getter = Start-Process $script:winget -PassThru -ArgumentList `
        'install --id PeterPawlowski.foobar2000 --exact --source winget --architecture x64 --interactive'
    $null = $script:getter.Handle
    $wait.Start()
})
$folderBox.Add_TextChanged({ $getFoobar.Enabled = -not (Test-FoobarFolder $folderBox.Text) })
$copyLog.Add_Click({ if ($logBox.Text) { [Windows.Forms.Clipboard]::SetText($logBox.Text) } })
$close.Add_Click({ $form.Close() })
$form.Add_FormClosing({
    if ($script:proc -and -not $script:proc.HasExited) {
        $_.Cancel = $true
        $status.Text = 'Setup is still running. Wait for it to finish.'
    }
})

$found = Find-Foobar
if ($found) {
    $folderBox.Text = $found
    $status.Text = 'Ready.'
} else {
    $status.Text = 'foobar2000 (64-bit) was not found. Press Install foobar2000, or Browse to it.'
}

if (-not $NoShow) {
    $form.Add_Shown({
        [void][FooTuner.Native]::ShowWindow([FooTuner.Native]::GetConsoleWindow(), 0)
        $form.Activate()
    })
    [void]$form.ShowDialog()
}
