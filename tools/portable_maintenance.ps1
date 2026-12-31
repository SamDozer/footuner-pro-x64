param([switch]$Register, [string]$Directory = $PSScriptRoot, [switch]$Fresh, [switch]$Preview, [hashtable]$InstalledPaths = @{})
$ErrorActionPreference = 'Stop'
function Get-FooTunerFileDigest([string]$Path) {
    $reader = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($reader)).Replace('-', '').ToLowerInvariant() }
    finally { $reader.Dispose(); $sha.Dispose() }
}
$root = (Get-Item -LiteralPath $Directory -Force).FullName.TrimEnd('\')
if ($root -notmatch '^[A-Za-z]:\\.' -or !(Test-Path -LiteralPath "$root\portable_mode_enabled")) { throw 'Expected a dedicated portable installation.' }
$manifest = Join-Path $root 'FooTuner.files.json'
$scriptFile = Join-Path $root 'Uninstall-FooTuner.ps1'
$exe = Join-Path $root 'foobar2000.exe'
if ($Fresh -and $Register) {
    $id = [guid]::NewGuid().ToString('N')
} else {
    $old = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $id = $old.id
    if ($id -notmatch '^[a-f0-9]{32}$' -or (Get-Item -LiteralPath $old.root -Force).FullName.TrimEnd('\') -ine $root) { throw 'Installation record does not match this folder.' }
}
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\FooTuner-$id"

# Never descend into a junction. Keep the portable profile and personal library.
function Get-OwnedCandidates($dir) {
    foreach ($file in Get-ChildItem -LiteralPath $dir -Force) {
        if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        $rel = $file.FullName.Substring($root.Length + 1)
        if ($rel -match '^user-data(\\|$)' -or $rel -in @('portable_mode_enabled','FooTuner.files.json','Uninstall-FooTuner.ps1')) { continue }
        if ($rel -like 'profile\*' -and $rel -notmatch '^profile\\(themes|layouts|user-components-x64)(\\|$)') { continue }
        if ($file.PSIsContainer) { Get-OwnedCandidates $file.FullName } else { $file }
    }
}
if ($Register) {
    $known = @{}
    foreach ($record in $old.files) { $known[$record.path] = $record.hash }
    $files = foreach ($file in Get-OwnedCandidates $root) {
        $rel = $file.FullName.Substring($root.Length + 1)
        if (!$Fresh -and !$known[$rel] -and !$InstalledPaths[$rel]) { continue }
        $hash = if ($Fresh -or $InstalledPaths[$rel]) {
            Get-FooTunerFileDigest $file.FullName
        } else { $known[$rel] }
        @{ path = $rel; hash = $hash }
    }
    Copy-Item -LiteralPath $PSCommandPath -Destination $scriptFile -Force
    @{ root = $root; id = $id; files = @($files) } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifest -Encoding UTF8
    New-Item -Path $key -Force | Out-Null
    $command = '"' + $PSHOME + '\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "' + $scriptFile + '"'
    $props = @{ DisplayName = 'FooTuner Pro x64 (portable)'; DisplayVersion = '3.7.1'; InstallLocation = $root; DisplayIcon = $exe; UninstallString = $command }
    foreach ($name in $props.Keys) { Set-ItemProperty -LiteralPath $key -Name $name -Value $props[$name] }
    return
}
$owned = @{}
foreach ($record in $old.files) { $owned[$record.path] = $record.hash }
$remove = foreach ($file in Get-OwnedCandidates $root) {
    $rel = $file.FullName.Substring($root.Length + 1)
    if ($owned[$rel] -and $owned[$rel] -eq (Get-FooTunerFileDigest $file.FullName)) { $file.FullName }
}
if ($Preview) { return $remove }
Add-Type -AssemblyName System.Windows.Forms
if (Get-Process foobar2000 -ErrorAction SilentlyContinue | Where-Object { $_.Path -ieq $exe }) {
    [void][Windows.Forms.MessageBox]::Show('Close this copy of FooTuner first.', 'FooTuner')
    exit 1
}
if ([Windows.Forms.MessageBox]::Show("Remove FooTuner and its private player from $root? Stations, settings and modified files will stay.", 'Uninstall FooTuner', 'YesNo') -ne 'Yes') { return }
foreach ($path in $remove) { Remove-Item -LiteralPath $path -Force }
$sh = New-Object -ComObject WScript.Shell
foreach ($place in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    if (!$place) { continue }
    $link = Join-Path $place 'FooTuner.lnk'
    if ((Test-Path -LiteralPath $link) -and ($sh.CreateShortcut($link).TargetPath -ieq $exe)) { Remove-Item -LiteralPath $link }
}
Remove-Item -LiteralPath $key -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $manifest,$scriptFile -Force
