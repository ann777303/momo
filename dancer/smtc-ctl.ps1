# 控制外部播放器（瀏覽器裡的 YouTube、Bilibili…）：播放／暫停、上一首、下一首
param([string]$App = '', [string]$Act = 'toggle')
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, $type) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(3000) | Out-Null
  return $task.Result
}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if ($null -eq $mgr) { exit 1 }
$s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $App } | Select-Object -First 1
if ($null -eq $s) { $s = $mgr.GetCurrentSession() }
if ($null -eq $s) { exit 1 }
switch ($Act) {
  'next'   { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
  'prev'   { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
  'play'   { $null = Await ($s.TryPlayAsync()) ([bool]) }
  'pause'  { $null = Await ($s.TryPauseAsync()) ([bool]) }
  default  { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
}
