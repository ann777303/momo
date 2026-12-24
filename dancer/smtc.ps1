# 讀取 Windows 的「系統媒體控制」(SMTC)，每 0.8 秒輸出一行 JSON：
# 瀏覽器（Chrome / Edge / Firefox）裡播放的 YouTube、YT Music、Bilibili 都會出現在這裡。
$ErrorActionPreference = 'SilentlyContinue'
# 直接寫 UTF-8 位元組：沒有主控台視窗時改 OutputEncoding 可能會失敗，中文、日文歌名就變亂碼
$out = [Console]::OpenStandardOutput()
function Say([string]$s) { $b = [System.Text.Encoding]::UTF8.GetBytes($s + "`n"); $out.Write($b, 0, $b.Length); $out.Flush() }
$ctl = Join-Path $PSScriptRoot 'smtc-ctl.json'
Remove-Item -LiteralPath $ctl -Force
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
  Say '{"error":"smtc-unavailable"}'
  exit 1
}

# 播放／暫停、上一首、下一首、拖進度：默默會把指令寫在 smtc-ctl.json
function Control {
  if (-not (Test-Path -LiteralPath $ctl)) { return $false }
  $c = $null
  try { $c = [System.IO.File]::ReadAllText($ctl) | ConvertFrom-Json } catch {}
  Remove-Item -LiteralPath $ctl -Force
  if ($null -eq $c) { return $false }
  $s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $c.app } | Select-Object -First 1
  if ($null -eq $s) { $s = $mgr.GetCurrentSession() }
  if ($null -eq $s) { return $false }
  switch ($c.act) {
    'next'  { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
    'prev'  { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
    'seek'  { $null = Await ($s.TryChangePlaybackPositionAsync([int64]([double]$c.t * 10000000))) ([bool]) }
    default { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
  }
  return $true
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
        rate    = $(if ($pb.PlaybackRate) { [double]$pb.PlaybackRate } else { 1 })
        updated = [int64]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      })
    } catch {}
  }
  $json = ConvertTo-Json -Compress -Depth 3 -InputObject @($list.ToArray())
  if ([string]::IsNullOrEmpty($json)) { $json = '[]' }
  Say ('{"sessions":' + $json + ',"now":' + [DateTimeOffset]::Now.ToUnixTimeMilliseconds() + '}')
  for ($i = 0; $i -lt 4; $i++) { if (Control) { Start-Sleep -Milliseconds 250; break }; Start-Sleep -Milliseconds 200 }
}
