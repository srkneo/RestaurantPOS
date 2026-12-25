# Starts the app against a small local web page. The page says itself what it sees: which address was opened, and whether the app
# has told it who it is. No POS server is needed: the app only shows what its server sends. (Looking in from outside, with
# WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, does not work for an administrator, and on GitHub everything runs as one.)
param([Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Edition)
$ErrorActionPreference = 'Stop'

$port = 5099
$name = "AllInOnePOS.$($Edition.Substring(0, 1).ToUpper())$($Edition.Substring(1))"
$folder = Join-Path $env:LOCALAPPDATA $name
New-Item -ItemType Directory -Force $folder | Out-Null
Set-Content -Path (Join-Path $folder 'settings.json') -Value "{`"server`":`"http://localhost:$port`",`"startWithWindows`":false}"

$web = Start-Job -ArgumentList $port {
  param($port)
  $listener = [System.Net.HttpListener]::new()
  $listener.Prefixes.Add("http://localhost:$port/")
  $listener.Start()
  $page = [Text.Encoding]::UTF8.GetBytes(@'
<!doctype html><title>pos</title><h1>POS</h1>
<script>
const app = window.allInOnePos ?? {};
fetch('/said', { method: 'POST', body: JSON.stringify([location.pathname, app.platform, app.edition, navigator.userAgent.includes('AllInOnePOS-Windows/')]) });
</script>
'@)
  while ($true) {
    # In small steps, so that the job can be stopped.
    $next = $listener.GetContextAsync()
    while (-not $next.Wait(200)) { }
    $call = $next.Result
    if ($call.Request.Url.AbsolutePath -eq '/said') {
      Write-Output "said $([IO.StreamReader]::new($call.Request.InputStream).ReadToEnd())"
    }
    else {
      Write-Output "asked for $($call.Request.Url.AbsolutePath)"
      $call.Response.ContentType = 'text/html'
      $call.Response.OutputStream.Write($page, 0, $page.Length)
    }
    $call.Response.Close()
  }
}

$process = Start-Process -FilePath (Resolve-Path $App) -PassThru

# What a person would look at when the window stays empty: the windows, the browser parts and the last errors of this PC.
function Show-Reason {
  Write-Host "Page server: $($web.State)"
  $lines | Out-Host
  Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Id, ProcessName, Responding, MainWindowTitle | Format-Table | Out-Host
  Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe'" | ForEach-Object { Write-Host "$($_.ProcessId) $($_.CommandLine)" }
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = (Get-Date).AddMinutes(-5); Level = 1, 2 } -ErrorAction SilentlyContinue |
    Select-Object -First 5 | ForEach-Object { Write-Host "$($_.ProviderName): $($_.Message)" }
}

try {
  $lines = @()
  $answer = $null
  foreach ($try in 1..90) {
    Start-Sleep -Seconds 1
    if ($process.HasExited) { throw "The app closed by itself (exit code $($process.ExitCode))" }
    $lines += @(Receive-Job $web)
    $answer = $lines | Where-Object { $_ -like 'said *' } | Select-Object -First 1
    if ($answer) { break }
  }
  if (-not $answer) {
    Show-Reason
    throw 'The app did not open the POS page within 90 seconds'
  }
  $start = if ($Edition -eq 'grocery') { '/retail/billing' } else { '/pos' }
  $expected = "said [`"$start`",`"windows`",`"$Edition`",true]"
  if ($answer -ne $expected) { throw "Expected $expected but the page $answer" }
  Write-Host "$Edition app: OK $answer"
}
finally {
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
  Stop-Job $web
  Remove-Job $web -Force
  Remove-Item -Recurse -Force $folder -ErrorAction SilentlyContinue
}
