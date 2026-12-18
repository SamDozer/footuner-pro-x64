# Read-only sampling for a running FooTuner instance. Pipe to Export-Csv to keep a baseline.
[CmdletBinding()]
param(
    [ValidateRange(1,86400)][int]$Samples = 60,
    [ValidateRange(1,3600)][int]$IntervalSeconds = 5,
    [int]$PlayerId
)
$ErrorActionPreference = 'Stop'
$players = @(Get-Process -Name foobar2000 -ErrorAction SilentlyContinue |
    Where-Object { !$PlayerId -or $_.Id -eq $PlayerId })
if ($players.Count -ne 1) { throw 'Start FooTuner and specify -PlayerId if several foobar2000 processes are running.' }
$player = $players[0]
$lastCpu = $player.TotalProcessorTime.TotalSeconds
$clock = [Diagnostics.Stopwatch]::StartNew()
$lastTime = 0
for ($i = 0; $i -lt $Samples; $i++) {
    Start-Sleep -Seconds $IntervalSeconds
    $player.Refresh()
    if ($player.HasExited) { break }
    $time = $clock.Elapsed.TotalSeconds
    $cpu = $player.TotalProcessorTime.TotalSeconds
    [pscustomobject]@{
        TimeUtc = [DateTime]::UtcNow.ToString('o')
        ProcessId = $player.Id
        WorkingSetMiB = [Math]::Round($player.WorkingSet64 / 1MB, 2)
        PrivateMiB = [Math]::Round($player.PrivateMemorySize64 / 1MB, 2)
        CpuPercentOfOneCore = [Math]::Round(100 * ($cpu - $lastCpu) / ($time - $lastTime), 2)
        Handles = $player.HandleCount
        Threads = $player.Threads.Count
    }
    $lastCpu = $cpu
    $lastTime = $time
}
