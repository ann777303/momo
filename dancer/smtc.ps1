# 讀取 Windows 的「系統媒體控制」(SMTC)，每 0.8 秒輸出一行 JSON：
# 瀏覽器（Chrome / Edge / Firefox）裡播放的 YouTube、YT Music、Bilibili 都會出現在這裡。
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

if ($null -eq $mgr) {
  [Console]::Out.WriteLine('{"error":"smtc-unavailable"}')
  [Console]::Out.Flush()
  exit 1
}

while ($true) {
  $list = New-Object System.Collections.ArrayList
  foreach ($s in $mgr.GetSessions()) {
    try {
      $p = Await ($s.TryGetMediaPropertiesAsync()) $propsType
      $tl = $s.GetTimelineProperties()
      $pb = $s.GetPlaybackInfo()
      $null = $list.Add([pscustomobject]@{
        app     = [string]$s.SourceAppUserModelId
        title   = [string]$p.Title
        artist  = [string]$p.Artist
        status  = [string]$pb.PlaybackStatus
        pos     = [double]$tl.Position.TotalSeconds
        dur     = [double]$tl.EndTime.TotalSeconds
        updated = [int64]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      })
    } catch {}
  }
  $json = ConvertTo-Json -Compress -Depth 3 -InputObject @($list.ToArray())
  if ([string]::IsNullOrEmpty($json)) { $json = '[]' }
  [Console]::Out.WriteLine('{"sessions":' + $json + ',"now":' + [DateTimeOffset]::Now.ToUnixTimeMilliseconds() + '}')
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 800
}
