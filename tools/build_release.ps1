<#
.SYNOPSIS
    Builds the release files for a tag: the zip (tagged files plus Setup_FooTuner.exe), the layout and checksums.
.EXAMPLE
    .\tools\build_release.ps1 -Version v2.7.0 -OutDir C:\temp\rel
    .\tools\build_release.ps1 -ExeOnly -OutDir C:\temp\rel   # only compile the launcher
#>
param(
    [Parameter(Mandatory)][string]$OutDir,
    [string]$Version = '',
    [string]$SigningThumbprint = '',
    [switch]$ExeOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$OutDir = (Resolve-Path $OutDir).Path

$exe = Join-Path $OutDir 'Setup_FooTuner.exe'
$manifest = Join-Path $PSScriptRoot 'setup_launcher.manifest'
$icon = Join-Path $root 'profile\themes\footuner\images\footuner_logo.ico'
$cscArgs = @('/nologo', '/target:winexe', '/optimize+', "/out:$exe", '/r:System.Windows.Forms.dll')
if (Test-Path $manifest) { $cscArgs += "/win32manifest:$manifest" }
if (Test-Path $icon) { $cscArgs += "/win32icon:$icon" }
$cscArgs += (Join-Path $PSScriptRoot 'setup_launcher.cs')
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @cscArgs
if ($LASTEXITCODE -ne 0) { throw 'csc could not build Setup_FooTuner.exe' }
function Sign-Setup($File) {
    if (-not $SigningThumbprint) { return }
    if ($SigningThumbprint -notmatch '^[A-Fa-f0-9]{40}
if (-not $Version) { throw 'Pass -Version, for example -Version v2.7.0' }

$name = "FooTuner-Pro-x64-$Version"
$zip = Join-Path $OutDir "$name.zip"
git -C $root archive --format=zip "--prefix=$name/" -o $zip $Version
if ($LASTEXITCODE -ne 0) { throw "git archive failed: is $Version a tag?" }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::Open($zip, 'Update')
try { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $exe, "$name/Setup_FooTuner.exe") }
finally { $archive.Dispose() }

# The layout is binary: take it from the zip rather than through the PowerShell pipeline
$fcl = Join-Path $OutDir 'FooTuner_Pro_x64.fcl'
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try { [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry("$name/profile/layouts/FooTuner_Pro_x64.fcl"), $fcl, $true) }
finally { $archive.Dispose() }

# Same tracked payload as the archive, with no third-party binaries added.
$bundle = Join-Path $OutDir 'FooTuner-Setup.exe'
$bundleArgs = @($cscArgs | Where-Object { $_ -notlike '/out:*' })
$bundleArgs += @('/define:BUNDLE', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', "/out:$bundle", "/resource:$zip,FooTuner.zip")
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @bundleArgs
if ($LASTEXITCODE -ne 0) { throw 'Could not build the single-file installer' }
Sign-Setup $bundle
$probe = Start-Process -FilePath $bundle -ArgumentList '--verify' -PassThru -Wait
if ($probe.ExitCode -ne 0) { throw 'Installer payload verification failed' }

$sums = foreach ($f in $zip, $fcl, $bundle) { '{0}  {1}' -f (Get-FileHash $f -Algorithm SHA256).Hash.ToLower(), (Split-Path -Leaf $f) }
[IO.File]::WriteAllText((Join-Path $OutDir 'SHA256SUMS.txt'), (($sums -join "`n") + "`n"))
$sums
) { throw 'Invalid certificate thumbprint' }
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$SigningThumbprint"
    $result = Set-AuthenticodeSignature -FilePath $File -Certificate $cert -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com'
    if ($result.Status -ne 'Valid') { throw "Signing failed for $File" }
}
Sign-Setup $exe
if ($ExeOnly) { return }
if (-not $Version) { throw 'Pass -Version, for example -Version v2.7.0' }

$name = "FooTuner-Pro-x64-$Version"
$zip = Join-Path $OutDir "$name.zip"
git -C $root archive --format=zip "--prefix=$name/" -o $zip $Version
if ($LASTEXITCODE -ne 0) { throw "git archive failed: is $Version a tag?" }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::Open($zip, 'Update')
try { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $exe, "$name/Setup_FooTuner.exe") }
finally { $archive.Dispose() }

# The layout is binary: take it from the zip rather than through the PowerShell pipeline
$fcl = Join-Path $OutDir 'FooTuner_Pro_x64.fcl'
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try { [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry("$name/profile/layouts/FooTuner_Pro_x64.fcl"), $fcl, $true) }
finally { $archive.Dispose() }

$sums = foreach ($f in $zip, $fcl) { '{0}  {1}' -f (Get-FileHash $f -Algorithm SHA256).Hash.ToLower(), (Split-Path -Leaf $f) }
[IO.File]::WriteAllText((Join-Path $OutDir 'SHA256SUMS.txt'), (($sums -join "`n") + "`n"))
$sums
