<#
.SYNOPSIS
    Per-Monitor V2 DPI-aware dark FM receiver setup window for FooTuner Pro x64.
    Runs install.ps1 with the user's choices and displays live progress.
#>
param([switch]$NoShow)

$ErrorActionPreference = 'Stop'
$SourceRoot = $PSScriptRoot
$AppVersion = '3.7.1'
$ReleasesUrl = 'https://github.com/SamDozer/footuner-pro-x64/releases/latest'

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

# Enable Per-Monitor V2 DPI awareness + Windows 10/11 dark titlebar before creating any WinForms handles
try {
    Add-Type -Namespace FooTunerNative -Name DpiAndTheme -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
[DllImport("shcore.dll")] public static extern int SetProcessDpiAwareness(int value);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
'@ -ErrorAction SilentlyContinue
    if (-not [FooTunerNative.DpiAndTheme]::SetProcessDpiAwarenessContext([IntPtr](-4))) {
        try { [void][FooTunerNative.DpiAndTheme]::SetProcessDpiAwareness(2) } catch { [void][FooTunerNative.DpiAndTheme]::SetProcessDPIAware() }
    }
} catch {}
[System.Windows.Forms.Application]::EnableVisualStyles()

# Measure actual system DPI scale factor cleanly (explicit scaling avoids WinForms PS5.1 double-scaling quirks)
$script:DpiScale = 1.0
try {
    $tmpBmp = New-Object System.Drawing.Bitmap(1, 1)
    $tmpGr = [System.Drawing.Graphics]::FromImage($tmpBmp)
    $script:DpiScale = [Math]::Max(1.0, [Math]::Min(3.0, $tmpGr.DpiX / 96.0))
    $tmpGr.Dispose()
    $tmpBmp.Dispose()
} catch {}
function S([double]$px) { return [int][Math]::Round($px * $script:DpiScale) }

# --- Pure setup helpers (shared with tests) ---
function Get-SetupArgs([string]$Target, [bool]$Utag, [bool]$Shazam, [bool]$NewCopy = $false, [string]$StationPack = '', [bool]$ESLyric = $false, [bool]$Pano = $false) {
    $a = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $SourceRoot 'install.ps1') + '" -NonInteractive'
    $clean = if ($Target) { $Target.Trim().TrimEnd('\') } else { '' }
    if ($NewCopy) {
        if ($clean) { $a += ' -NewPortableDir "' + $clean + '" -Shortcuts' }
    } elseif ($clean) {
        $a += ' -TargetDir "' + $clean + '"'
    }
    if (-not $Utag) { $a += ' -SkipUtag' }
    if ($Shazam) { $a += ' -Shazam' }
    if ($StationPack) { $a += ' -StationPack ' + $StationPack }
    if ($ESLyric) { $a += ' -ESLyric' }
    if ($Pano) { $a += ' -PanoScrobbler' }
    return $a
}

function Test-NewCopyFolder([string]$Path) {
    if (-not $Path -or -not $Path.Trim()) { return $false }
    $p = $Path.Trim()
    if (-not [IO.Path]::IsPathRooted($p)) { return $false }
    if (-not (Test-Path $p)) { return $true }
    if (-not (Test-Path $p -PathType Container)) { return $false }
    if (Test-Path -LiteralPath (Join-Path $p 'foobar2000.exe')) { return $false }
    return (@(Get-ChildItem -Force $p -ErrorAction SilentlyContinue).Count -eq 0)
}

function Find-ExistingFoobar {
    foreach ($d in @(
        $SourceRoot,
        (Split-Path -Parent $SourceRoot),
        (Join-Path $env:ProgramFiles 'foobar2000'),
        (Join-Path $env:LOCALAPPDATA 'Programs\foobar2000')
    )) {
        if ($d -and (Test-Path (Join-Path $d 'foobar2000.exe'))) { return $d }
    }
    return ''
}

function Test-SafeExistingDir([string]$Path) {
    if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
    try { return [bool](Test-Path -LiteralPath $Path.Trim() -PathType Container) } catch { return $false }
}

function Test-PeX64([string]$FilePath) {
    if ([string]::IsNullOrWhiteSpace($FilePath) -or -not (Test-Path -LiteralPath $FilePath -PathType Leaf)) { return $false }
    try {
        $b = [IO.File]::ReadAllBytes($FilePath)
        if ($b.Length -lt 64) { return $false }
        $o = [BitConverter]::ToInt32($b, 0x3C)
        if ($o -lt 0 -or ($o + 6) -gt $b.Length) { return $false }
        return ([BitConverter]::ToUInt16($b, $o + 4) -eq 0x8664)
    } catch { return $false }
}

function New-InstallProcessStartInfo([string]$PsExe, [string]$PsArgs, [string]$LogFile) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'cmd.exe'
    $psi.Arguments = '/c ""' + $PsExe + '" ' + $PsArgs + ' > "' + $LogFile + '" 2>&1"'
    $psi.WorkingDirectory = $SourceRoot
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    return $psi
}

function Find-Python {
    foreach ($name in 'py', 'python') {
        $c = Get-Command $name -ErrorAction SilentlyContinue
        if ($c) { return $c.Source }
    }
    return ''
}

# --- Exact FooTuner Pro x64 Dark FM Receiver Palette ---
$cCanvas  = [Drawing.Color]::FromArgb(13, 16, 23)     # #0d1017
$cSurf1   = [Drawing.Color]::FromArgb(19, 23, 34)     # #131722
$cSurf2   = [Drawing.Color]::FromArgb(26, 32, 48)     # #1a2030
$cSurf3   = [Drawing.Color]::FromArgb(35, 43, 62)     # #232b3e
$cActive  = [Drawing.Color]::FromArgb(28, 38, 56)     # #1c2638
$cBorder  = [Drawing.Color]::FromArgb(51, 65, 85)     # #334155
$cBorderS = [Drawing.Color]::FromArgb(38, 50, 70)     # #263246
$cText    = [Drawing.Color]::FromArgb(248, 250, 252)  # #f8fafc
$cText2   = [Drawing.Color]::FromArgb(203, 213, 225)  # #cbd5e1
$cMuted   = [Drawing.Color]::FromArgb(148, 163, 184)  # #94a3b8
$cAccent  = [Drawing.Color]::FromArgb(34, 197, 94)    # #22c55e
$cAmber   = [Drawing.Color]::FromArgb(245, 158, 11)   # #f59e0b
$cDanger  = [Drawing.Color]::FromArgb(239, 68, 68)    # #ef4444

$fBrand   = New-Object Drawing.Font('Consolas', 13, [Drawing.FontStyle]::Bold)
$fBadge   = New-Object Drawing.Font('Consolas', 8.5, [Drawing.FontStyle]::Bold)
$fCardH   = New-Object Drawing.Font('Segoe UI', 9.75, [Drawing.FontStyle]::Bold)
$fBody    = New-Object Drawing.Font('Segoe UI', 9)
$fSmall   = New-Object Drawing.Font('Segoe UI', 8.25)
$fBtnBold = New-Object Drawing.Font('Segoe UI', 9.5, [Drawing.FontStyle]::Bold)
$fMono    = New-Object Drawing.Font('Consolas', 8.5)

function New-Control($Type, [string]$Text, [Drawing.Font]$Font, $Fg, $Bg) {
    $c = New-Object "System.Windows.Forms.$Type"
    if ($Text) { $c.Text = $Text }
    if ($Font) { $c.Font = $Font }
    if ($Fg)   { $c.ForeColor = $Fg }
    if ($Bg)   { $c.BackColor = $Bg }
    if ($Type -in 'Label', 'CheckBox', 'RadioButton', 'Button') { $c.UseMnemonic = $false }
    # WinForms ControlPaint.DrawStringDisabled paints dark-gray embossed text that is unreadable on dark surfaces.
    # Repaint disabled CheckBox / RadioButton labels cleanly in WCAG AA muted slate (#94a3b8).
    if ($Type -in 'CheckBox', 'RadioButton') {
        $c.Add_Paint({
            param($sender, $e)
            if (-not $sender.Enabled) {
                $glyW = S 18
                $rect = New-Object Drawing.Rectangle($glyW, 0, [Math]::Max(1, $sender.ClientSize.Width - $glyW), $sender.ClientSize.Height)
                $b = New-Object Drawing.SolidBrush($sender.BackColor)
                try {
                    $e.Graphics.FillRectangle($b, $rect)
                    [Windows.Forms.TextRenderer]::DrawText($e.Graphics, $sender.Text, $sender.Font, $rect, $cMuted,
                        [Windows.Forms.TextFormatFlags]::Left -bor [Windows.Forms.TextFormatFlags]::VerticalCenter -bor [Windows.Forms.TextFormatFlags]::NoPrefix)
                } finally { $b.Dispose() }
            }
        })
    }
    return $c
}

function Set-BoxActive($box, [bool]$Active) {
    $box.ReadOnly = -not $Active
    $box.TabStop = $Active
    $box.BackColor = if ($Active) { $cSurf2 } else { $cSurf1 }
    $box.ForeColor = if ($Active) { $cText } else { $cMuted }
}

function Set-BevelButton($btn, [bool]$Primary = $false) {
    $btn.FlatStyle = 'Flat'
    $btn.UseMnemonic = $false
    $btn.Cursor = [Windows.Forms.Cursors]::Hand
    if ($Primary) {
        $btn.BackColor = $cAccent
        $btn.ForeColor = $cCanvas
        $btn.Font = $fBtnBold
        $btn.FlatAppearance.BorderSize = 1
        $btn.FlatAppearance.BorderColor = $cAccent
        $btn.FlatAppearance.MouseOverBackColor = [Drawing.Color]::FromArgb(52, 211, 108)
        $btn.FlatAppearance.MouseDownBackColor = [Drawing.Color]::FromArgb(22, 163, 74)
    } else {
        $btn.BackColor = $cSurf2
        $btn.ForeColor = $cText2
        $btn.Font = $fBody
        $btn.FlatAppearance.BorderSize = 1
        $btn.FlatAppearance.BorderColor = $cBorder
        $btn.FlatAppearance.MouseOverBackColor = $cSurf3
        $btn.FlatAppearance.MouseDownBackColor = $cCanvas
        # WinForms paints disabled Flat button text near-black; render readable muted slate on dark surface
        $btn.Add_Paint({
            param($sender, $e)
            if (-not $sender.Enabled) {
                $b = New-Object Drawing.SolidBrush($cSurf1)
                $p = New-Object Drawing.Pen($cBorderS, 1)
                try {
                    $e.Graphics.FillRectangle($b, $sender.ClientRectangle)
                    $e.Graphics.DrawRectangle($p, 0, 0, $sender.ClientSize.Width - 1, $sender.ClientSize.Height - 1)
                    [Windows.Forms.TextRenderer]::DrawText($e.Graphics, $sender.Text, $sender.Font, $sender.ClientRectangle, $cMuted,
                        [Windows.Forms.TextFormatFlags]::HorizontalCenter -bor [Windows.Forms.TextFormatFlags]::VerticalCenter)
                } finally { $b.Dispose(); $p.Dispose() }
            }
        })
    }
}

# --- Main Resizable Window (Clamped strictly to active Screen WorkingArea) ---
$form = New-Object Windows.Forms.Form
$form.Text = "FooTuner Pro x64 — Setup v$AppVersion"
$form.AutoScaleMode = 'None'
$form.FormBorderStyle = 'Sizable'
$form.MaximizeBox = $false
$form.StartPosition = 'CenterScreen'
$form.BackColor = $cCanvas
$form.ForeColor = $cText
$form.Font = $fBody
$iconPath = Join-Path $SourceRoot 'profile\themes\footuner\images\footuner_logo.ico'
if (Test-Path -LiteralPath $iconPath -PathType Leaf) {
    try { $form.Icon = New-Object Drawing.Icon($iconPath) } catch {}
}
$logoPngPath = Join-Path $SourceRoot 'profile\themes\footuner\images\footuner_logo_sm.png'
$script:headerLogoBmp = $null
if (Test-Path -LiteralPath $logoPngPath -PathType Leaf) {
    try { $script:headerLogoBmp = [Drawing.Image]::FromFile($logoPngPath) } catch {}
}

$workArea = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$initW = [Math]::Min((S 600), [Math]::Max((S 480), $workArea.Width - (S 40)))
$initH = [Math]::Min((S 520), [Math]::Max((S 420), $workArea.Height - (S 48)))
$form.ClientSize = New-Object Drawing.Size($initW, $initH)
$form.MinimumSize = New-Object Drawing.Size([Math]::Min((S 520), $workArea.Width - 20), [Math]::Min((S 430), $workArea.Height - 20))

$form.Add_HandleCreated({
    try {
        $dark = 1
        $hr = [FooTunerNative.DpiAndTheme]::DwmSetWindowAttribute($form.Handle, 20, [ref]$dark, 4)
        if ($hr -ne 0) { [void][FooTunerNative.DpiAndTheme]::DwmSetWindowAttribute($form.Handle, 19, [ref]$dark, 4) }
    } catch {}
})

# 1. Engraved Dark FM Receiver Faceplate Header (Docked Top)
$headerPanel = New-Object Windows.Forms.Panel
$headerPanel.Dock = 'Top'
$headerPanel.Height = S 68
$headerPanel.BackColor = $cSurf1
$headerPanel.Add_Paint({
    param($sender, $e)
    $g = $e.Graphics
    $w = $sender.ClientSize.Width
    $h = $sender.ClientSize.Height
    $g.Clear($cSurf1)
    # Power LED jewel + recessed bezel
    $ledSz = S 8
    $ledX = S 18
    $ledY = S 17
    $bCan = New-Object Drawing.SolidBrush($cCanvas)
    $bAcc = New-Object Drawing.SolidBrush($cAccent)
    $bAmb = New-Object Drawing.SolidBrush($cAmber)
    $bTxt = New-Object Drawing.SolidBrush($cText)
    $bMut = New-Object Drawing.SolidBrush($cMuted)
    $pBrd = New-Object Drawing.Pen($cBorder, 1)
    $pSub = New-Object Drawing.Pen($cBorderS, 1)
    try {
        if ($script:headerLogoBmp) {
            $iconSz = S 34
            $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.DrawImage($script:headerLogoBmp, (S 16), (S 12), $iconSz, $iconSz)
            $g.DrawString('FOO-TUNER PRO x64', $fBrand, $bTxt, (S 58), (S 10))
            $g.DrawString("v$AppVersion", $fBadge, $bAmb, $w - (S 74), (S 15))
            $g.DrawString('Dark FM receiver setup for 64-bit foobar2000', $fSmall, $bMut, (S 59), (S 34))
        } else {
            $g.FillRectangle($bCan, $ledX, $ledY, $ledSz, $ledSz)
            $g.FillRectangle($bAcc, $ledX + 1, $ledY + 1, $ledSz - 2, $ledSz - 2)
            $g.DrawRectangle($pBrd, $ledX, $ledY, $ledSz - 1, $ledSz - 1)
            $g.DrawString('FOO-TUNER PRO x64', $fBrand, $bTxt, (S 34), (S 11))
            $g.DrawString("v$AppVersion", $fBadge, $bAmb, $w - (S 74), (S 15))
            $g.DrawString('Dark FM receiver setup for 64-bit foobar2000', $fSmall, $bMut, (S 35), (S 35))
        }
        # Subtle vintage FM frequency dial scale accent line at bottom of header
        $railY = $h - (S 7)
        $g.DrawLine($pSub, (S 18), $railY, $w - (S 18), $railY)
        $ticks = 24
        for ($i = 0; $i -le $ticks; $i++) {
            $tx = (S 18) + [int](($w - (S 36)) * ($i / [double]$ticks))
            $th = if ($i % 6 -eq 0) { S 5 } else { S 3 }
            $g.DrawLine($pBrd, $tx, $railY - $th, $tx, $railY)
        }
        $needleX = (S 18) + [int](($w - (S 36)) * 0.42)
        $g.FillRectangle($bAmb, $needleX - 1, $railY - (S 6), (S 3), (S 7))
        $g.DrawLine($pBrd, 0, $h - 1, $w, $h - 1)
    } finally {
        $bCan.Dispose(); $bAcc.Dispose(); $bAmb.Dispose(); $bTxt.Dispose(); $bMut.Dispose(); $pBrd.Dispose(); $pSub.Dispose()
    }
})
$form.Controls.Add($headerPanel)

# 2. Pinned Bottom Footer Action Bar (Docked Bottom — ALWAYS visible at every DPI)
$footerPanel = New-Object Windows.Forms.Panel
$footerPanel.Dock = 'Bottom'
$footerPanel.Height = S 56
$footerPanel.BackColor = $cSurf1
$footerPanel.Padding = New-Object Windows.Forms.Padding((S 16), (S 11), (S 16), (S 11))
$footerPanel.Add_Paint({
    param($sender, $e)
    $p = New-Object Drawing.Pen($cBorder, 1)
    try { $e.Graphics.DrawLine($p, 0, 0, $sender.ClientSize.Width, 0) } finally { $p.Dispose() }
})

$releasesLink = New-Control LinkLabel 'GitHub Releases' $fSmall $cMuted $cSurf1
$releasesLink.LinkColor = $cMuted
$releasesLink.ActiveLinkColor = $cAmber
$releasesLink.VisitedLinkColor = $cMuted
$releasesLink.LinkBehavior = 'HoverUnderline'
$releasesLink.AutoSize = $true
$releasesLink.Location = New-Object Drawing.Point((S 18), (S 20))
$releasesLink.Add_LinkClicked({ try { Start-Process $ReleasesUrl } catch {} })
$footerPanel.Controls.Add($releasesLink)

$btnFlow = New-Object Windows.Forms.FlowLayoutPanel
$btnFlow.Dock = 'Right'
$btnFlow.AutoSize = $true
$btnFlow.WrapContents = $false
$btnFlow.FlowDirection = 'RightToLeft'
$btnFlow.BackColor = $cSurf1

$install = New-Control Button 'Install FooTuner' $fBtnBold $cCanvas $cAccent
$install.Size = New-Object Drawing.Size((S 148), (S 34))
$install.Margin = New-Object Windows.Forms.Padding((S 8), 0, 0, 0)
Set-BevelButton $install $true

$closeBtn = New-Control Button 'Close' $fBody $cText2 $cSurf2
$closeBtn.Size = New-Object Drawing.Size((S 88), (S 34))
$closeBtn.Margin = New-Object Windows.Forms.Padding(0)
Set-BevelButton $closeBtn $false
$closeBtn.Add_Click({ $form.Close() })

$btnFlow.Controls.Add($install)
$btnFlow.Controls.Add($closeBtn)
$footerPanel.Controls.Add($btnFlow)
$form.Controls.Add($footerPanel)

# 3. Scrollable Main Body Panel (fills between Header & Footer — never clips at 150%/200% DPI)
$bodyScroll = New-Object Windows.Forms.Panel
$bodyScroll.Dock = 'Fill'
$bodyScroll.AutoScroll = $true
$bodyScroll.BackColor = $cCanvas
$bodyScroll.Padding = New-Object Windows.Forms.Padding((S 18), (S 14), (S 18), (S 12))
$form.Controls.Add($bodyScroll)
$bodyScroll.BringToFront()

$stack = New-Object Windows.Forms.TableLayoutPanel
$stack.Dock = 'Top'
$stack.AutoSize = $true
$stack.AutoSizeMode = 'GrowAndShrink'
$stack.ColumnCount = 1
[void]$stack.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 100)))
$stack.BackColor = $cCanvas
$bodyScroll.Controls.Add($stack)

# --- Detection State ---
$detected = Find-ExistingFoobar
$defaultNewDir = Join-Path $env:LOCALAPPDATA 'FooTuner'

# --- Row 0: 2-Card Mode Selector ---
$modeGrid = New-Object Windows.Forms.TableLayoutPanel
$modeGrid.Dock = 'Top'
$modeGrid.AutoSize = $true
$modeGrid.ColumnCount = 2
$modeGrid.RowCount = 1
[void]$modeGrid.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 50)))
[void]$modeGrid.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 50)))
$modeGrid.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 12))

function New-ModeCard([string]$RadioText, [string]$BadgeText, [string]$SubText, [bool]$IsLeft) {
    $card = New-Object Windows.Forms.Panel
    $card.Dock = 'Fill'
    $card.Height = S 94
    $card.BackColor = $cSurf1
    $card.Cursor = [Windows.Forms.Cursors]::Hand
    $card.Margin = if ($IsLeft) { New-Object Windows.Forms.Padding(0, 0, (S 6), 0) } else { New-Object Windows.Forms.Padding((S 6), 0, 0, 0) }
    $card.Padding = New-Object Windows.Forms.Padding((S 12), (S 10), (S 10), (S 8))

    $rb = New-Control RadioButton $RadioText $fCardH $cText $cSurf1
    $rb.AutoSize = $true
    $rb.Location = New-Object Drawing.Point((S 12), (S 10))

    $sub = New-Control Label $SubText $fSmall $cMuted $cSurf1
    $sub.AutoSize = $false
    $sub.Location = New-Object Drawing.Point((S 14), (S 36))
    $sub.Size = New-Object Drawing.Size((S 220), (S 48))

    $card.Controls.Add($rb)
    $card.Controls.Add($sub)

    if ($BadgeText) {
        $bdg = New-Control Label $BadgeText $fBadge $cAccent $cSurf1
        $bdg.AutoSize = $true
        $bdg.Location = New-Object Drawing.Point((S 160), (S 13))
        $card.Controls.Add($bdg)
        $card.Tag = @{ Radio = $rb; Sub = $sub; Badge = $bdg; Active = $false }
    } else {
        $card.Tag = @{ Radio = $rb; Sub = $sub; Badge = $null; Active = $false }
    }

    $card.Add_SizeChanged({
        param($sender, $e)
        $cw = $sender.ClientSize.Width
        $ch = $sender.ClientSize.Height
        if ($sender.Tag.Sub) {
            $sender.Tag.Sub.Width = [Math]::Max((S 80), $cw - (S 26))
            $sender.Tag.Sub.Height = [Math]::Max((S 32), $ch - (S 42))
        }
        if ($sender.Tag.Badge) {
            $sender.Tag.Badge.Left = [Math]::Max((S 120), $cw - $sender.Tag.Badge.Width - (S 10))
        }
        $sender.Invalidate()
    })

    $card.Add_Paint({
        param($sender, $e)
        $act = [bool]$sender.Tag.Active
        $w = $sender.ClientSize.Width
        $h = $sender.ClientSize.Height
        $p = New-Object Drawing.Pen($(if ($act) { $cAccent } else { $cBorder }), 1)
        try {
            $e.Graphics.DrawRectangle($p, 0, 0, $w - 1, $h - 1)
            if ($act) {
                $b = New-Object Drawing.SolidBrush($cAccent)
                try { $e.Graphics.FillRectangle($b, 0, 0, (S 3), $h) } finally { $b.Dispose() }
            }
        } finally { $p.Dispose() }
    })

    $clickHandler = {
        param($s, $ev)
        $targetCard = if ($s -is [Windows.Forms.Panel]) { $s } else { $s.Parent }
        if ($targetCard -and $targetCard.Tag -and $targetCard.Tag.Radio) {
            $targetCard.Tag.Radio.Checked = $true
        }
    }
    $card.Add_Click($clickHandler)
    $sub.Add_Click($clickHandler)
    if ($card.Tag.Badge) { $card.Tag.Badge.Add_Click($clickHandler) }

    return $card
}

$cardNew = New-ModeCard 'Fresh Portable Copy' 'REC' 'Downloads official signed 64-bit foobar2000 into its own folder.' $true
$cardOld = New-ModeCard 'Update / repair existing' '' $(if ($detected) { 'Detected 64-bit foobar2000 on this PC. Adds FooTuner into it.' } else { 'Install into a 64-bit foobar2000 folder you already have.' }) $false

$newCopy  = $cardNew.Tag.Radio
$existing = $cardOld.Tag.Radio
# Reparent logical group: RadioButtons inside separate panels do not auto-exclude, so sync explicitly in $syncMode
$modeGrid.Controls.Add($cardNew, 0, 0)
$modeGrid.Controls.Add($cardOld, 1, 0)
[void]$stack.Controls.Add($modeGrid)

# --- Row 1: Destination Folder Card ---
$folderCard = New-Object Windows.Forms.Panel
$folderCard.Dock = 'Top'
$folderCard.AutoSize = $true
$folderCard.BackColor = $cSurf1
$folderCard.Padding = New-Object Windows.Forms.Padding((S 12), (S 10), (S 12), (S 10))
$folderCard.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 10))
$folderCard.Add_Paint({
    param($sender, $e)
    $p = New-Object Drawing.Pen($cBorder, 1)
    try { $e.Graphics.DrawRectangle($p, 0, 0, $sender.ClientSize.Width - 1, $sender.ClientSize.Height - 1) } finally { $p.Dispose() }
})

$folderGrid = New-Object Windows.Forms.TableLayoutPanel
$folderGrid.Dock = 'Top'
$folderGrid.AutoSize = $true
$folderGrid.ColumnCount = 2
[void]$folderGrid.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 100)))
[void]$folderGrid.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Absolute, (S 92))))

$newLbl = New-Control Label 'PORTABLE DESTINATION FOLDER' $fBadge $cMuted $cSurf1
$newLbl.AutoSize = $true
$newLbl.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 4))
$folderGrid.SetColumnSpan($newLbl, 2)

$newBox = New-Control TextBox $defaultNewDir $fBody $cText $cSurf2
$newBox.BorderStyle = 'FixedSingle'
$newBox.Dock = 'Fill'
$newBox.Margin = New-Object Windows.Forms.Padding(0, (S 2), (S 8), (S 8))

$newBrowse = New-Control Button 'Browse...' $fBody $cText2 $cSurf2
$newBrowse.Size = New-Object Drawing.Size((S 84), (S 26))
$newBrowse.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 8))
Set-BevelButton $newBrowse $false
$newBrowse.Add_Click({
    $d = New-Object Windows.Forms.FolderBrowserDialog
    $d.Description = 'Choose an empty folder for the new FooTuner portable copy'
    $d.ShowNewFolderButton = $true
    if (Test-SafeExistingDir $newBox.Text) { $d.SelectedPath = $newBox.Text.Trim() }
    if ($d.ShowDialog() -eq 'OK') { $newBox.Text = $d.SelectedPath }
})

$oldLbl = New-Control Label 'EXISTING FOOBAR2000 x64 FOLDER' $fBadge $cMuted $cSurf1
$oldLbl.AutoSize = $true
$oldLbl.Margin = New-Object Windows.Forms.Padding(0, (S 2), 0, (S 4))
$folderGrid.SetColumnSpan($oldLbl, 2)

$folderBox = New-Control TextBox $detected $fBody $cText $cSurf2
$folderBox.BorderStyle = 'FixedSingle'
$folderBox.Dock = 'Fill'
$folderBox.Margin = New-Object Windows.Forms.Padding(0, (S 2), (S 8), 0)

$browse = New-Control Button 'Browse...' $fBody $cText2 $cSurf2
$browse.Size = New-Object Drawing.Size((S 84), (S 26))
$browse.Margin = New-Object Windows.Forms.Padding(0)
Set-BevelButton $browse $false
$browse.Add_Click({
    $d = New-Object Windows.Forms.FolderBrowserDialog
    $d.Description = 'Select your 64-bit foobar2000 folder (containing foobar2000.exe)'
    $d.ShowNewFolderButton = $false
    if (Test-SafeExistingDir $folderBox.Text) { $d.SelectedPath = $folderBox.Text.Trim() }
    if ($d.ShowDialog() -eq 'OK') { $folderBox.Text = $d.SelectedPath }
})

$folderGrid.Controls.Add($newLbl, 0, 0)
$folderGrid.Controls.Add($newBox, 0, 1)
$folderGrid.Controls.Add($newBrowse, 1, 1)
$folderGrid.Controls.Add($oldLbl, 0, 2)
$folderGrid.Controls.Add($folderBox, 0, 3)
$folderGrid.Controls.Add($browse, 1, 3)
$folderCard.Controls.Add($folderGrid)
[void]$stack.Controls.Add($folderCard)

# --- Row 2: Collapsible "Options & Extras" Drawer (Collapsed by default) ---
$optionsToggle = New-Control Button ([char]0x25B8 + '  Options & Extras (Station packs, Pano Scrobbler, Shazam ID, ESLyric)') $fBody $cText2 $cSurf1
$optionsToggle.Dock = 'Top'
$optionsToggle.Height = S 32
$optionsToggle.TextAlign = 'MiddleLeft'
$optionsToggle.Padding = New-Object Windows.Forms.Padding((S 8), 0, 0, 0)
$optionsToggle.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 6))
Set-BevelButton $optionsToggle $false
[void]$stack.Controls.Add($optionsToggle)

$optionsPanel = New-Object Windows.Forms.Panel
$optionsPanel.Dock = 'Top'
$optionsPanel.AutoSize = $true
$optionsPanel.Visible = $false
$optionsPanel.BackColor = $cSurf1
$optionsPanel.Padding = New-Object Windows.Forms.Padding((S 12), (S 10), (S 12), (S 10))
$optionsPanel.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 10))
$optionsPanel.Add_Paint({
    param($sender, $e)
    $p = New-Object Drawing.Pen($cBorder, 1)
    try { $e.Graphics.DrawRectangle($p, 0, 0, $sender.ClientSize.Width - 1, $sender.ClientSize.Height - 1) } finally { $p.Dispose() }
})

$optStack = New-Object Windows.Forms.TableLayoutPanel
$optStack.Dock = 'Top'
$optStack.AutoSize = $true
$optStack.ColumnCount = 1
[void]$optStack.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 100)))

$packLbl = New-Control Label 'STATION DIRECTORY PACK' $fBadge $cMuted $cSurf1
$packLbl.AutoSize = $true
$packLbl.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 4))

$packBox = New-Control ComboBox '' $fBody $cText $cSurf2
$packBox.DropDownStyle = 'DropDownList'
$packBox.FlatStyle = 'Flat'
$packBox.DrawMode = 'OwnerDrawFixed'
$packBox.ItemHeight = S 22
$packBox.Dock = 'Top'
$packBox.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 8))
$packChoices = @(
    @{ Label = 'FooTuner starter stations (14 curated ad-free)'; Value = '' },
    @{ Label = 'Starter stations + Recommended Radio Streams (~460)'; Value = 'add' },
    @{ Label = 'Recommended Radio Streams only (CC0 community list)'; Value = 'only' }
)
foreach ($p in $packChoices) { [void]$packBox.Items.Add($p.Label) }
$packBox.SelectedIndex = 0
$packBox.Add_DrawItem({
    param($sender, $e)
    if ($e.Index -lt 0) { return }
    $sel = ($e.State -band [Windows.Forms.DrawItemState]::Selected) -ne 0
    $bg = if ($sel) { $cActive } else { $cSurf2 }
    $fg = if ($sel) { $cAccent } else { $cText }
    $b = New-Object Drawing.SolidBrush($bg)
    try { $e.Graphics.FillRectangle($b, $e.Bounds) } finally { $b.Dispose() }
    [Windows.Forms.TextRenderer]::DrawText($e.Graphics, $sender.Items[$e.Index], $e.Font, $e.Bounds, $fg, [Windows.Forms.TextFormatFlags]::VerticalCenter -bor [Windows.Forms.TextFormatFlags]::Left)
})

$utagBox = New-Control CheckBox 'Install foo_utag station directory search (Radio Browser, TuneIn, Icecast, Live365)' $fBody $cText $cSurf1
$utagBox.AutoSize = $true
$utagBox.Checked = $false
$utagBox.Margin = New-Object Windows.Forms.Padding(0, (S 2), 0, (S 4))

$pyPath = Find-Python
$shazamBox = New-Control CheckBox 'Enable universal Shazam song ID (installs Python shazamio)' $fBody $cText $cSurf1
$shazamBox.AutoSize = $true
$shazamBox.Margin = New-Object Windows.Forms.Padding(0, (S 2), 0, (S 4))
if (-not $pyPath) {
    $shazamBox.Enabled = $false
    $shazamBox.ForeColor = $cMuted
    $shazamBox.Text = 'Universal Shazam song ID (requires Python 3; FIP/NTS/BBC/KEXP work without it)'
}

$panoBox = New-Control CheckBox 'Install Pano Scrobbler for Windows (scrobbles radio tracks to Last.fm / ListenBrainz)' $fBody $cText $cSurf1
$panoBox.AutoSize = $true
$panoBox.Margin = New-Object Windows.Forms.Padding(0, (S 2), 0, (S 4))

$sacState = 0
try { $sacState = [int](Get-ItemPropertyValue 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState -ErrorAction Stop) } catch {}
$eslBox = New-Control CheckBox 'Use ESLyric panel instead of FooTuner lyrics (advanced, unsigned DLL)' $fBody $cText $cSurf1
$eslBox.AutoSize = $true
$eslBox.Margin = New-Object Windows.Forms.Padding(0, (S 2), 0, 0)
if ($sacState -eq 1) {
    $eslBox.Enabled = $false
    $eslBox.ForeColor = $cMuted
    $eslBox.Text = 'ESLyric panel unavailable: Windows Smart App Control blocks unsigned DLLs'
}

[void]$optStack.Controls.Add($packLbl)
[void]$optStack.Controls.Add($packBox)
[void]$optStack.Controls.Add($utagBox)
[void]$optStack.Controls.Add($shazamBox)
[void]$optStack.Controls.Add($panoBox)
[void]$optStack.Controls.Add($eslBox)
$optionsPanel.Controls.Add($optStack)
[void]$stack.Controls.Add($optionsPanel)

$optionsToggle.Add_Click({
    $optionsPanel.Visible = -not $optionsPanel.Visible
    $arrow = if ($optionsPanel.Visible) { [char]0x25BE } else { [char]0x25B8 }
    $optionsToggle.Text = "$arrow  Options & Extras (Station packs, Pano Scrobbler, Shazam ID, ESLyric)"
    $wa = [Windows.Forms.Screen]::FromControl($form).WorkingArea
    $targetH = if ($optionsPanel.Visible) { (S 718) } else { (S 520) }
    $clampedH = [Math]::Min($targetH, [Math]::Max((S 420), $wa.Height - (S 60)))
    $form.ClientSize = New-Object Drawing.Size($form.ClientSize.Width, $clampedH)
})

# --- Row 3: Custom Dark Progress Track + Status + Collapsible Log ---
$statusPanel = New-Object Windows.Forms.Panel
$statusPanel.Dock = 'Top'
$statusPanel.AutoSize = $true
$statusPanel.BackColor = $cCanvas
$statusPanel.Margin = New-Object Windows.Forms.Padding(0, (S 4), 0, 0)

$statusStack = New-Object Windows.Forms.TableLayoutPanel
$statusStack.Dock = 'Top'
$statusStack.AutoSize = $true
$statusStack.ColumnCount = 1
[void]$statusStack.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 100)))

$script:progMode = 'idle'  # idle | running | done | error
$script:progPos = 0.0
$progressBar = New-Object Windows.Forms.Panel
$progressBar.Dock = 'Top'
$progressBar.Height = S 6
$progressBar.BackColor = $cSurf2
$progressBar.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 6))
$progressBar.Add_Paint({
    param($sender, $e)
    $g = $e.Graphics
    $w = $sender.ClientSize.Width
    $h = $sender.ClientSize.Height
    $g.Clear($cSurf2)
    if ($script:progMode -eq 'running') {
        $segW = [Math]::Max((S 48), [int]($w * 0.28))
        $x = [int](($w + $segW) * $script:progPos) - $segW
        $b = New-Object Drawing.SolidBrush($cAccent)
        try { $g.FillRectangle($b, $x, 0, $segW, $h) } finally { $b.Dispose() }
    } elseif ($script:progMode -eq 'done') {
        $b = New-Object Drawing.SolidBrush($cAccent)
        try { $g.FillRectangle($b, 0, 0, $w, $h) } finally { $b.Dispose() }
    } elseif ($script:progMode -eq 'error') {
        $b = New-Object Drawing.SolidBrush($cDanger)
        try { $g.FillRectangle($b, 0, 0, $w, $h) } finally { $b.Dispose() }
    }
})

$statusRow = New-Object Windows.Forms.TableLayoutPanel
$statusRow.Dock = 'Top'
$statusRow.AutoSize = $true
$statusRow.ColumnCount = 2
[void]$statusRow.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::Percent, 100)))
[void]$statusRow.ColumnStyles.Add((New-Object Windows.Forms.ColumnStyle([Windows.Forms.SizeType]::AutoSize)))
$statusRow.Margin = New-Object Windows.Forms.Padding(0, 0, 0, (S 4))

$status = New-Control Label 'Ready to install.' $fSmall $cText2 $cCanvas
$status.Dock = 'Fill'
$status.AutoSize = $true

$logToggle = New-Control LinkLabel 'Show log' $fSmall $cMuted $cCanvas
$logToggle.LinkColor = $cMuted
$logToggle.ActiveLinkColor = $cAmber
$logToggle.LinkBehavior = 'HoverUnderline'
$logToggle.AutoSize = $true

$statusRow.Controls.Add($status, 0, 0)
$statusRow.Controls.Add($logToggle, 1, 0)

$log = New-Control TextBox '' $fMono $cText2 $cSurf1
$log.Multiline = $true
$log.ReadOnly = $true
$log.ScrollBars = 'Vertical'
$log.BorderStyle = 'FixedSingle'
$log.Dock = 'Top'
$log.Height = S 110
$log.Visible = $false
$log.Margin = New-Object Windows.Forms.Padding(0, (S 4), 0, 0)

$logToggle.Add_LinkClicked({
    $log.Visible = -not $log.Visible
    $logToggle.Text = if ($log.Visible) { 'Hide log' } else { 'Show log' }
})

[void]$statusStack.Controls.Add($progressBar)
[void]$statusStack.Controls.Add($statusRow)
[void]$statusStack.Controls.Add($log)
$statusPanel.Controls.Add($statusStack)
[void]$stack.Controls.Add($statusPanel)

# --- Mode Synchronization (keeps both cards & radio buttons mutually exclusive) ---
$script:inSyncMode = $false
$syncMode = {
    if ($script:inSyncMode) { return }
    $script:inSyncMode = $true
    try {
        $isNew = $newCopy.Checked
        Set-BoxActive $newBox $isNew
        $newBrowse.Enabled = $isNew
        Set-BoxActive $folderBox (-not $isNew)
        $browse.Enabled = -not $isNew
        $newLbl.ForeColor = if ($isNew) { $cAccent } else { $cMuted }
        $oldLbl.ForeColor = if ($isNew) { $cMuted } else { $cAccent }

        $cardNew.Tag.Active = $isNew
        $cardOld.Tag.Active = -not $isNew
        $bgNew = if ($isNew) { $cActive } else { $cSurf1 }
        $bgOld = if ($isNew) { $cSurf1 } else { $cActive }
        $cardNew.BackColor = $bgNew; $newCopy.BackColor = $bgNew; $cardNew.Tag.Sub.BackColor = $bgNew
        if ($cardNew.Tag.Badge) { $cardNew.Tag.Badge.BackColor = $bgNew }
        $cardOld.BackColor = $bgOld; $existing.BackColor = $bgOld; $cardOld.Tag.Sub.BackColor = $bgOld
        $cardNew.Invalidate(); $cardOld.Invalidate()
    } finally {
        $script:inSyncMode = $false
    }
}

$newCopy.Add_CheckedChanged({
    if ($newCopy.Checked -and $existing.Checked) { $existing.Checked = $false }
    & $syncMode
})
$existing.Add_CheckedChanged({
    if ($existing.Checked -and $newCopy.Checked) { $newCopy.Checked = $false }
    & $syncMode
})

# Never select an unrelated foobar2000 installation by default.
if ((Test-Path -LiteralPath (Join-Path $defaultNewDir 'portable_mode_enabled')) -and
    (Test-Path -LiteralPath (Join-Path $defaultNewDir 'profile\themes\footuner\js\pro\footuner_pro_theme.js')) -and
    (Test-PeX64 (Join-Path $defaultNewDir 'foobar2000.exe'))) {
    $folderBox.Text = $defaultNewDir
    $existing.Checked = $true
} else { $newCopy.Checked = $true }
& $syncMode

# --- Async Install Runner ---
$script:proc = $null
$script:logFile = ''
$script:logPos = 0

$timer = New-Object Windows.Forms.Timer
$timer.Interval = 120
$timer.Add_Tick({
    if (-not $script:proc) { return }
    if ($script:progMode -eq 'running') {
        $script:progPos += 0.04
        if ($script:progPos -gt 1.0) { $script:progPos = 0.0 }
        $progressBar.Invalidate()
    }
    if ($script:logFile -and (Test-Path $script:logFile)) {
        try {
            $fs = [IO.File]::Open($script:logFile, 'Open', 'Read', 'ReadWrite')
            try {
                if ($fs.Length -gt $script:logPos) {
                    $null = $fs.Seek($script:logPos, 'Begin')
                    $sr = New-Object IO.StreamReader($fs)
                    $chunk = $sr.ReadToEnd()
                    $script:logPos = $fs.Position
                    if ($chunk) {
                        $log.AppendText($chunk)
                        $lines = @($chunk -split "`r?`n" | Where-Object { $_.Trim() })
                        if ($lines.Count -gt 0) { $status.Text = $lines[-1].Trim() }
                    }
                }
            } finally { $fs.Dispose() }
        } catch {}
    }
    if ($script:proc.HasExited) {
        $timer.Stop()
        $code = $script:proc.ExitCode
        $script:proc.Dispose()
        $script:proc = $null
        Remove-Item $script:logFile -Force -ErrorAction SilentlyContinue
        if ($code -eq 0) {
            $script:progMode = 'done'
            $progressBar.Invalidate()
            $status.ForeColor = $cAccent
            $status.Text = 'Installed! FooTuner is opening in foobar2000.'
            $closeBtn.Text = 'Done'
            $closeBtn.Enabled = $true
        } else {
            $script:progMode = 'error'
            $progressBar.Invalidate()
            $status.ForeColor = $cDanger
            $status.Text = 'Setup did not finish — review the log below.'
            $log.Visible = $true
            $logToggle.Text = 'Hide log'
            $install.Enabled = $true
            $closeBtn.Enabled = $true
            $newCopy.Enabled = $true
            $existing.Enabled = $true
            & $syncMode
            $packBox.Enabled = $true
            $utagBox.Enabled = $true
            $shazamBox.Enabled = [bool]$pyPath
            $panoBox.Enabled = $true
            $eslBox.Enabled = ($sacState -ne 1)
        }
    }
})

$install.Add_Click({
    $isNew = $newCopy.Checked
    if ($isNew) {
        $folder = $newBox.Text.Trim()
        if (-not (Test-NewCopyFolder $folder)) {
            $status.ForeColor = $cAmber
            $status.Text = 'Choose a new or empty folder.'
            return
        }
    } else {
        $folder = $folderBox.Text.Trim()
        $exe = if ($folder) { Join-Path $folder 'foobar2000.exe' } else { '' }
        if (-not $folder -or -not (Test-Path $exe)) {
            $status.ForeColor = $cAmber
            $status.Text = 'Pick your 64-bit foobar2000 folder first (or choose Fresh Portable Copy).'
            return
        }
        if (-not (Test-PeX64 $exe)) {
            $status.ForeColor = $cDanger
            $status.Text = 'That folder has 32-bit foobar2000. FooTuner Pro requires 64-bit (x64).'
            return
        }
    }

    foreach ($c in $install, $closeBtn, $newCopy, $existing, $newBrowse, $browse, $packBox, $utagBox, $shazamBox, $panoBox, $eslBox) { $c.Enabled = $false }
    Set-BoxActive $newBox $false
    Set-BoxActive $folderBox $false
    $log.Clear()
    $script:progMode = 'running'
    $script:progPos = 0.0
    $progressBar.Invalidate()
    $status.ForeColor = $cText2
    $status.Text = if ($isNew) { 'Downloading official 64-bit foobar2000 & installing FooTuner...' } else { 'Installing FooTuner components & layout...' }

    $script:logFile = Join-Path ([IO.Path]::GetTempPath()) ('footuner_setup_' + [guid]::NewGuid().ToString('N') + '.log')
    $script:logPos = 0
    $packVal = $packChoices[$packBox.SelectedIndex].Value
    $psArgs = (Get-SetupArgs $folder $utagBox.Checked $shazamBox.Checked $isNew $packVal $eslBox.Checked $panoBox.Checked)
    if ($utagBox.Checked) { $psArgs += ' -Utag' }
    $psExe = Join-Path $PSHOME 'powershell.exe'
    $psi = New-InstallProcessStartInfo $psExe $psArgs $script:logFile
    $script:proc = [Diagnostics.Process]::Start($psi)
    $timer.Start()
})

$form.Add_FormClosing({
    if ($script:proc -and -not $script:proc.HasExited) { $_.Cancel = $true }
})

if (-not $NoShow) { [void]$form.ShowDialog() }
