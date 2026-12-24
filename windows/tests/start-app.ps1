# Starts the app against a small local web page and checks from inside its window (Chrome DevTools) that the page is open and
# knows the app. No POS server is needed: the app only shows what its server sends.
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Edition)
$ErrorActionPreference = 'Stop'

$port = 5099
$devtools = 9222
$name = "AllInOnePOS.$($Edition.Substring(0, 1).ToUpper())$($Edition.Substring(1))"
$folder = Join-Path $env:LOCALAPPDATA $name
New-Item -ItemType Directory -Force $folder | Out-Null
Set-Content -Path (Join-Path $folder 'settings.json') -Value "{`"server`":`"http://localhost:$port`",`"startWithWindows`":false}"

$web = Start-Job -ArgumentList $port {
  param($port)
  $listener = [System.Net.HttpListener]::new()
  $listener.Prefixes.Add("http://localhost:$port/")
  $listener.Start()
  $page = [Text.Encoding]::UTF8.GetBytes('<!doctype html><title>pos</title><h1>POS</h1>')
  while ($true) {
    $call = $listener.GetContext()
    $call.Response.ContentType = 'text/html'
    $call.Response.OutputStream.Write($page, 0, $page.Length)
    $call.Response.Close()
  }
}

$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$devtools"
$process = Start-Process -FilePath (Resolve-Path $App) -PassThru
try {
  $tab = $null
  foreach ($try in 1..60) {
    Start-Sleep -Seconds 1
    if ($process.HasExited) { throw "The app closed by itself (exit code $($process.ExitCode))" }
    try { $tab = (Invoke-RestMethod "http://localhost:$devtools/json") | Where-Object { $_.url -like "http://localhost:$port/*" } | Select-Object -First 1 } catch { $tab = $null }
    if ($tab -and $tab.title -eq 'pos') { break }
  }
  if (-not $tab) { throw 'The app did not open the POS page within a minute' }

  $socket = [System.Net.WebSockets.ClientWebSocket]::new()
  $socket.ConnectAsync($tab.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
  $ask = '{"id":1,"method":"Runtime.evaluate","params":{"expression":"JSON.stringify([location.pathname, allInOnePos.platform, allInOnePos.edition, navigator.userAgent.includes(\"AllInOnePOS-Windows/\")])"}}'
  $socket.SendAsync([ArraySegment[byte]][Text.Encoding]::UTF8.GetBytes($ask), 'Text', $true, [Threading.CancellationToken]::None).Wait()
  $buffer = [byte[]]::new(65536)
  $got = $socket.ReceiveAsync([ArraySegment[byte]]$buffer, [Threading.CancellationToken]::None).Result
  $answer = ([Text.Encoding]::UTF8.GetString($buffer, 0, $got.Count) | ConvertFrom-Json).result.result.value
  $start = if ($Edition -eq 'grocery') { '/retail/billing' } else { '/pos' }
  $expected = "[`"$start`",`"windows`",`"$Edition`",true]"
  if ($answer -ne $expected) { throw "Expected $expected but the page says $answer" }
  Write-Host "$Edition app: OK $answer"
}
finally {
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
  Stop-Job $web
  Remove-Job $web -Force
  Remove-Item -Recurse -Force $folder -ErrorAction SilentlyContinue
}
