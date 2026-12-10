# fix-bug.ps1 (BUGFIX1c): paste a Telegram error alert (or one sentence about a screen bug) and the local LLM
# (Aider + Ollama, same settings as E:\Projects\runner2.ps1) writes a failing test, then the fix, runs every test
# and opens a PR with auto-merge. Anything it cannot do ends in HANDOFF.md for Gemini, Claude or a person.
# Start: double-click E:\Projects\fix-bug.bat, paste, press Enter on an empty line. Spec: tasks/specs/BUGFIX1-local-llm-bug-fixer.md
#   -Text "..." / -FromClipboard   input without typing
#   -DryRun       stop after writing context.md (no worktree, Aider, GitHub or Telegram)
#   -NoAider      run every step but skip the Aider calls (plumbing test: ends at "reproduce")
#   -NoPr         do everything but keep the fix on the local branch (no push, no PR)
#   -DrillPatch   fire drill: a .patch applied to the work copy first (planted bug), implies -NoPr
# Windows PowerShell 5.1. ASCII only in this file (5.1 reads BOM-less files as ANSI).
param(
  [string]$Text,
  [switch]$FromClipboard,
  [switch]$DryRun,
  [switch]$NoAider,
  [switch]$NoPr,
  [string]$DrillPatch,
  [string]$Id,
  [string]$Repo = (Split-Path $PSScriptRoot -Parent),
  [string]$QueueDir = "E:\Projects\tasks\queue",
  [string]$BugsDir = "E:\Projects\tasks\bugs",
  [string]$WorkRoot = $env:TEMP,
  [string]$RunnerLock = (Join-Path $env:USERPROFILE "runner.lock"),
  [string]$LogFile = (Join-Path $env:USERPROFILE "aider-logs\fix-bug.log"),
  [string]$MapsDir,
  [int]$WaitSeconds = 120,
  [int]$MaxWaitMinutes = 120,
  [int]$AiderTimeoutMinutes = 30
)
$ErrorActionPreference = "Continue"

# ---- Aider settings: copied from E:\Projects\runner2.ps1 (keep in step with it; runner2.ps1 itself is not changed) ----
$script:AiderModel = "ollama/qwen2.5-coder:14b"
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"
if (-not $env:OLLAMA_API_BASE) { $env:OLLAMA_API_BASE = "http://127.0.0.1:11434" }
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)

# Words a user would say, per module folder. Used only when docs/module-map.json does not exist yet (BUGFIX1b).
$script:DefaultKeywords = @{
  Billing      = @('bill', 'bills', 'invoice', 'payment', 'pay', 'paid', 'upi', 'gst', 'cgst', 'sgst', 'tax', 'credit note', 'refund', 'void', 'day close', 'z report', 'day report', 'report', 'reports', 'total', 'round off', 'discount', 'receipt', 'shift', 'cash', 'expense', 'expenses', 'tip', 'tips', 'tally', 'approval', 'feedback')
  Inventory    = @('stock', 'recipe', 'recipes', 'inventory', 'ingredient', 'purchase', 'supplier', 'low stock', 'warn level')
  Loyalty      = @('loyalty', 'points', 'reward', 'rewards', 'redeem')
  Menu         = @('menu', 'dish', 'dishes', 'item', 'items', 'category', 'categories', 'favourite', 'favorite', 'combo', 'combos', 'size', 'sizes', 'extra', 'extras', 'add-on', 'price', 'station', 'menu scan')
  Orders       = @('order', 'orders', 'kot', 'kitchen', 'token', 'table', 'tables', 'takeaway', 'dine-in', 'qr', 'merge', 'split', 'running tab', 'food delivered', 'handed over')
  Platform     = @('platform', 'business', 'businesses', 'outlet', 'outlets', 'licence', 'license', 'subscription', 'plan', 'support', 'demo', 'signup', 'sign up', 'trial', 'capability', 'feature', 'shop pc', 'backup')
  Reservations = @('reservation', 'reservations', 'booking', 'advance', 'pickup', 'party order')
  Staff        = @('staff', 'user', 'users', 'login', 'log in', 'sign in', 'password', 'pin', 'role', 'waiter', 'manager', 'authenticator', 'two-step', '2-step')
}
$script:ScreenWords = '(?i)\b(screen|button|page|shows?|showing|displays?|dialog|window|tap|click|phone|tablet|layout|chip|toast|label|icon|colou?r)\b'
$script:TestPathPattern = '(?i)(^RestaurantPOS\.Tests/|\.test\.jsx?$|\.spec\.[jt]sx?$|^e2e/|/__tests__/)'

if (-not $Id) { $Id = Get-Date -Format "yyyyMMdd-HHmm" }
$script:State = @{
  Id = $Id; Dir = (Join-Path $WorkRoot "pos-bug-$Id"); Step = 'input'; Why = ''; Input = ''; Parsed = $null
  Located = $null; Kind = 'backend'; Files = @(); Allowed = @(); Editable = @(); TestFile = ''; TestClass = "Bug$($Id -replace '\D', '')Tests"
  Branch = "fix/bug-$Id"; Worktree = ''; WorktreeAdded = $false; Junction = ''; LockOwned = $false; LastOut = ''; StepLog = @()
}

# ================= small helpers =================
function Write-Utf8([string]$path, [string]$text) {
  $dir = Split-Path $path -Parent
  if ($dir) { New-Item -ItemType Directory -Force $dir | Out-Null }
  [IO.File]::WriteAllText($path, $text, $script:Utf8)
}

function Write-StepLog([string]$step, [string]$result) {
  $line = "{0}  bug {1}  {2}  {3}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $script:State.Id, $step, $result
  $script:State.StepLog += $line
  try {
    New-Item -ItemType Directory -Force (Split-Path $LogFile -Parent) | Out-Null
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
  } catch { }
  Write-Host $line
}

function Send-Telegram([string]$text) {
  if ($DryRun) { Write-Host "[telegram, dry run] $text"; return }
  if (-not $env:POS_TG_TOKEN -or -not $env:POS_TG_CHAT) { Write-StepLog 'telegram' 'not set (POS_TG_TOKEN / POS_TG_CHAT)'; return }
  try {
    $json = @{ chat_id = $env:POS_TG_CHAT; text = $text } | ConvertTo-Json
    Invoke-RestMethod -Uri ("https://api.telegram.org/bot" + $env:POS_TG_TOKEN + "/sendMessage") -Method Post `
      -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($json)) | Out-Null
  } catch { Write-StepLog 'telegram' "failed: $($_.Exception.Message)" }
}

# Runs a command line through cmd so stderr is plain text (no PowerShell error records). Returns @{ code; out }.
function Invoke-Cmd([string]$dir, [string]$command) {
  Push-Location $dir
  try {
    $o = (cmd /c "$command 2>&1" | Out-String)
    return @{ code = $LASTEXITCODE; out = $o }
  } finally { Pop-Location }
}

# Last lines plus any error lines, so a small model (and HANDOFF.md) gets what matters.
function Get-ShortOutput([string]$out, [int]$max = 60) {
  if (-not $out) { return '' }
  # BUGFIX3: build warnings (CS/xUnit/NU/CA codes) buried the Expected/Actual lines in the drill; drop them.
  $lines = @($out -split "\r?\n" | Where-Object { $_.Trim() -ne '' -and $_ -notmatch ': warning [A-Za-z]+\d+' })
  $errors = @($lines | Where-Object { $_ -match '(?i)error|exception|failed|fail |expected|assert' } | Select-Object -First 25)
  $tail = @($lines | Select-Object -Last $max)
  return ((@($errors) + @('...') + @($tail)) | Select-Object -Unique) -join "`n"
}

function Test-LivePidFile([string]$path, [int]$ignorePid = -1) {
  if (-not $path -or -not (Test-Path $path)) { return $false }
  $v = ("" + (Get-Content $path -TotalCount 1 -ErrorAction SilentlyContinue)).Trim()
  if ($v -notmatch '^\d+$') { return $false }
  $n = [int]$v
  if ($n -le 0 -or $n -eq $ignorePid) { return $false }
  return [bool](Get-Process -Id $n -ErrorAction SilentlyContinue)
}

# ================= 1. input =================
function Read-BugInput {
  if ($Text) { return $Text.Trim() }
  if ($FromClipboard) { return ("" + (Get-Clipboard -Raw)).Trim() }
  if ([Console]::IsInputRedirected) { return ([Console]::In.ReadToEnd()).Trim() }
  try { [Console]::InputEncoding = [Text.Encoding]::UTF8 } catch { }
  Write-Host "Paste the Telegram alert (or one sentence about the bug), then press Enter on an empty line:"
  $lines = New-Object System.Collections.Generic.List[string]
  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ($line.Trim() -eq '') {
      if ($lines.Count -eq 0) { continue }
      # A Telegram alert has blank lines inside it: while pasting, more keys are already waiting.
      Start-Sleep -Milliseconds 400
      $more = $false
      try { $more = [Console]::KeyAvailable } catch { }
      $onlyHeader = ($lines.Count -eq 1 -and $lines[0] -match 'error\(s\) in the last minute')
      if ($more -or $onlyHeader) { $lines.Add(''); continue }
      break
    }
    $lines.Add($line)
  }
  return ($lines -join "`n").Trim()
}

# ================= 2. wait for the queue =================
function Get-QueueBusy([string]$Queue, [string]$Lock) {
  $why = @()
  if ($Queue -and (Test-Path $Queue)) {
    $t = @(Get-ChildItem $Queue -Filter *.txt -File -ErrorAction SilentlyContinue)
    if ($t.Count -gt 0) { $why += "task files in the queue ($($t.Name -join ', '))" }
  }
  if (Test-LivePidFile $Lock) { $why += "runner2 is running" }
  if ($Queue -and (Test-LivePidFile (Join-Path $Queue 'bugfix.lock') $PID)) { $why += "another fix-bug is running" }
  return , $why
}

function Wait-ForQueue([string]$Queue, [int]$IntervalSeconds, [int]$MaxWaitSeconds, [string]$Lock) {
  $start = Get-Date
  $told = $false
  while ($true) {
    $busy = Get-QueueBusy $Queue $Lock
    if ($busy.Count -eq 0) { return $true }
    if (-not $told) { Write-StepLog 'wait' ("waiting: " + ($busy -join '; ')); $told = $true }
    if (((Get-Date) - $start).TotalSeconds -ge $MaxWaitSeconds) { return $false }
    Start-Sleep -Seconds $IntervalSeconds
  }
}

# Waits, then writes tasks\queue\bugfix.lock (our PID) so queue-watch.ps1 leaves the repo alone until we finish.
function Enter-BugLock {
  New-Item -ItemType Directory -Force $QueueDir | Out-Null
  $lockPath = Join-Path $QueueDir 'bugfix.lock'
  $deadline = (Get-Date).AddMinutes($MaxWaitMinutes)
  while ($true) {
    $left = [int][Math]::Max(0, ($deadline - (Get-Date)).TotalSeconds)
    if (-not (Wait-ForQueue $QueueDir $WaitSeconds $left $RunnerLock)) { return $false }
    Set-Content -Path $lockPath -Value $PID -Encoding ASCII
    $script:State.LockOwned = $true
    # queue-watch may have started the runner a moment before the lock appeared.
    if ((Get-QueueBusy $QueueDir $RunnerLock).Count -eq 0) { Write-StepLog 'wait' 'queue free, bugfix.lock written'; return $true }
    Remove-Item $lockPath -Force -ErrorAction SilentlyContinue
    $script:State.LockOwned = $false
    if ((Get-Date) -ge $deadline) { return $false }
  }
}

# ================= 3. parse =================
function ConvertTo-RepoPath([string]$p) {
  $p = ($p.Trim().Trim('"') -replace '\\', '/')
  foreach ($root in @('Modules/', 'Shared/', 'ClientApp/', 'RestaurantPOS.Tests/', 'Migrations/', 'Program.cs')) {
    $i = $p.IndexOf($root, [StringComparison]::OrdinalIgnoreCase)
    if ($i -ge 0) { return $p.Substring($i) }
  }
  return ($p -replace '^\./', '')
}

function ConvertFrom-Frame([string]$part) {
  $part = $part.Trim()
  if (-not $part) { return $null }
  $m = [regex]::Match($part, '^(?<file>[\w./\\:-]+?\.(?:cs|jsx|js|tsx|ts))(?::(?:line\s*)?(?<line>\d+))?(?:\s+(?<method>[\w.<>`]+))?')
  if ($m.Success) {
    $line = 0
    if ($m.Groups['line'].Success) { $line = [int]$m.Groups['line'].Value }
    $method = $null
    if ($m.Groups['method'].Success) { $method = $m.Groups['method'].Value }
    return @{ File = (ConvertTo-RepoPath $m.Groups['file'].Value); Line = $line; Method = $method; Type = $null }
  }
  # Without line info BUGFIX1a writes Type.Method only.
  $m = [regex]::Match($part, '^(?<full>[A-Za-z_][\w`+<>]*(?:\.[A-Za-z_<][\w`+<>]*)+)$')
  if ($m.Success) {
    $full = $m.Groups['full'].Value
    $i = $full.LastIndexOf('.')
    return @{ File = $null; Line = 0; Method = $full.Substring($i + 1); Type = $full.Substring(0, $i) }
  }
  return $null
}

# Understands today's alert (Shared/ErrorAlerts.cs), BUGFIX1a's "where:" / "Failed in:" + "Called by:" lines,
# a pasted .NET stack trace, or a plain sentence.
function ConvertFrom-BugText([string]$text) {
  $r = @{ Kind = 'sentence'; Category = $null; Message = $null; ExceptionType = $null; ExceptionShort = $null; ExceptionMessage = $null
          Frames = @(); JsStackLines = @(); PagePath = $null; IsBrowser = $false; MapNote = $null
          HttpMethod = $null; Path = $null; RequestId = $null; Version = $null; Text = ("" + $text).Trim() }
  $frames = New-Object System.Collections.ArrayList
  $jsStack = New-Object System.Collections.ArrayList
  foreach ($raw in @($r.Text -split "\r?\n")) {
    $l = $raw.Trim()
    if (-not $l) { continue }
    if (-not $r.Category) {
      $m = [regex]::Match($l, '\b(?:Critical|Error|Warning)\s+in\s+(?<cat>[A-Za-z_][\w.`+]*)\s*:\s*(?<rest>.*)$')
      if ($m.Success) {
        $r.Category = $m.Groups['cat'].Value
        $rest = $m.Groups['rest'].Value
        $i = $rest.LastIndexOf(' | ')
        if ($i -ge 0) {
          $em = [regex]::Match($rest.Substring($i + 3), '^(?<type>[A-Za-z_][\w.`]*(?:Exception|Error))\s*:\s*(?<msg>.*)$')
          if ($em.Success) {
            $r.ExceptionType = $em.Groups['type'].Value
            $r.ExceptionMessage = $em.Groups['msg'].Value.Trim()
            $rest = $rest.Substring(0, $i)
          }
        }
        $bp = [regex]::Match($rest, '\s+on\s+(?<bp>/\S*)\s+\((?:error|promise|react)\)')
        if ($bp.Success) { $r.PagePath = ($bp.Groups['bp'].Value -split '\?')[0] }
        if (-not $r.ExceptionType) {
          $jem = [regex]::Match($rest, '^(?<jt>(?:Type|Reference|Range|Syntax|URI|Eval|Aggregate|ChunkLoad)?Error)\s*:\s*(?<jm>.*)$')
          if ($jem.Success) {
            $r.ExceptionType = $jem.Groups['jt'].Value
            $msgPart = $jem.Groups['jm'].Value.Trim()
            if ($bp.Success) { $msgPart = $msgPart.Substring(0, [Math]::Max(0, $msgPart.IndexOf($bp.Value))).Trim() }
            $r.ExceptionMessage = $msgPart
          }
        }
        $r.Message = $rest.Trim()
        continue
      }
    }
    $fm = [regex]::Match($l, '^(?:where|failed in|called by)\s*:\s*(?<v>.+)$', 'IgnoreCase')
    if ($fm.Success) {
      foreach ($part in ($fm.Groups['v'].Value -split '\s+<\s+')) {
        $f = ConvertFrom-Frame $part
        if ($f) { [void]$frames.Add($f) }
      }
      continue
    }
    $st = [regex]::Match($l, '^at\s+(?<tm>POSSystem[\w.`+<>]*)\(.*?\)(?:\s+in\s+(?<file>.+?):line\s+(?<line>\d+))?')
    if ($st.Success) {
      $tm = $st.Groups['tm'].Value
      $j = $tm.LastIndexOf('.')
      if ($st.Groups['file'].Success) {
        [void]$frames.Add(@{ File = (ConvertTo-RepoPath $st.Groups['file'].Value); Line = [int]$st.Groups['line'].Value; Method = $tm.Substring($j + 1); Type = $tm.Substring(0, $j) })
      } else {
        [void]$frames.Add(@{ File = $null; Line = 0; Method = $tm.Substring($j + 1); Type = $tm.Substring(0, $j) })
      }
      continue
    }
    if ($l -match '^at\s+(?:async\s+)?(?:.+?\s+\()?(?:https?://[^\s)]+|/[^\s)]+\.(?:jsx?|tsx?)):\d+:\d+\)?$' -or
        $l -match '^[^@\s]*@(?:https?://\S+|/\S+\.(?:jsx?|tsx?)):\d+:\d+$') {
      [void]$jsStack.Add($l)
      continue
    }
    $rq = [regex]::Match($l, '^request\s*:\s*(?<m>GET|POST|PUT|PATCH|DELETE)\s+(?<p>/\S*)', 'IgnoreCase')
    if ($rq.Success) {
      $r.HttpMethod = $rq.Groups['m'].Value.ToUpper()
      $r.Path = $rq.Groups['p'].Value
      $idm = [regex]::Match($l, '\bid\s*:\s*(?<id>\S+)')
      if ($idm.Success) { $r.RequestId = $idm.Groups['id'].Value }
    }
  }
  if (-not $r.Path) {
    $pm = [regex]::Match($r.Text, '\b(?<m>GET|POST|PUT|PATCH|DELETE)\s+(?<p>/api/\S+)')
    if ($pm.Success) { $r.HttpMethod = $pm.Groups['m'].Value; $r.Path = $pm.Groups['p'].Value }
  }
  if ($r.Path) { $r.Path = ($r.Path -split '\?')[0] }
  $vm = [regex]::Match($r.Text, '(?<![\w.])v(?<v>\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)\b')
  if ($vm.Success) { $r.Version = $vm.Groups['v'].Value }
  if (-not $r.ExceptionType) {
    $xm = [regex]::Match($r.Text, '\b(?<t>(?:[A-Za-z_]\w*\.)*[A-Z]\w*Exception)\b')
    if ($xm.Success) { $r.ExceptionType = $xm.Groups['t'].Value }
  }
  if (-not $r.ExceptionType) {
    $jxm = [regex]::Match($r.Text, '\b(?<t>(?:Type|Reference|Range|Syntax|URI|Eval|Aggregate|ChunkLoad)Error)\b')
    if ($jxm.Success) { $r.ExceptionType = $jxm.Groups['t'].Value }
    elseif ($jsStack.Count -gt 0 -and $r.Text -match '(?m)^Error\s*:\s*(?<jm>.+)$') {
      $r.ExceptionType = 'Error'
      if (-not $r.ExceptionMessage) { $r.ExceptionMessage = $Matches['jm'].Trim() }
    }
  }
  if ($r.ExceptionType) { $r.ExceptionShort = ($r.ExceptionType -split '\.')[-1] }
  $r.Frames = @($frames)
  $r.JsStackLines = @($jsStack)
  $r.IsBrowser = ($r.Category -eq 'BrowserErrors' -or $r.JsStackLines.Count -gt 0 -or $r.ExceptionType -match '^(?:Type|Reference|Range|Syntax|URI|Eval|ChunkLoad)Error$')
  if ($r.IsBrowser -or $r.Category -or $r.ExceptionType -or $r.Frames.Count -gt 0) { $r.Kind = 'alert' }
  return $r
}

# ================= 4. locate =================
function New-MapEntry($module, $folder, $namespaces, $apiPrefixes, $files, $tests, $frontend, $keywords) {
  return [pscustomobject]@{
    Module = [string]$module; Folder = ((("" + $folder) -replace '\\', '/').TrimEnd('/'))
    Namespaces = @($namespaces | Where-Object { $_ }); ApiPrefixes = @($apiPrefixes | Where-Object { $_ })
    Files = @($files | Where-Object { $_ } | ForEach-Object { $_ -replace '\\', '/' }); Tests = @($tests | Where-Object { $_ })
    Frontend = @($frontend | Where-Object { $_ } | ForEach-Object { $_ -replace '\\', '/' }); Keywords = @($keywords | Where-Object { $_ })
  }
}

function Get-RelPath([string]$root, [string]$full) {
  $root = (Resolve-Path $root).Path.TrimEnd('\', '/')
  return ($full.Substring($root.Length + 1) -replace '\\', '/')
}

function Get-ApiPrefixes($files) {
  if (@($files).Count -eq 0) { return @() }
  $found = @()
  foreach ($m in @(Select-String -Path @($files | ForEach-Object { $_.FullName }) -Pattern '"(/api/[A-Za-z0-9_-]+)' -AllMatches -ErrorAction SilentlyContinue)) {
    foreach ($x in $m.Matches) { $found += $x.Groups[1].Value }
  }
  return @($found | Select-Object -Unique)
}

# docs/module-map.json (BUGFIX1b) when it exists; otherwise a map built from the folders, namespaces and endpoints.
function Get-ModuleMap([string]$repoDir) {
  $json = Join-Path $repoDir 'docs/module-map.json'
  if (Test-Path $json) {
    try {
      $raw = Get-Content $json -Raw -Encoding UTF8 | ConvertFrom-Json
      $entries = @()
      foreach ($e in $raw) { $entries += New-MapEntry $e.module $e.folder $e.namespaces $e.apiPrefixes $e.files $e.tests $e.frontend $e.keywords }
      if ($entries.Count -gt 0) { return @{ Source = 'docs/module-map.json'; Entries = $entries } }
    } catch { Write-StepLog 'locate' "docs/module-map.json unreadable, using folders: $($_.Exception.Message)" }
  }
  $entries = @()
  $modDir = Join-Path $repoDir 'Modules'
  if (Test-Path $modDir) {
    foreach ($d in @(Get-ChildItem $modDir -Directory)) {
      $cs = @(Get-ChildItem $d.FullName -Recurse -File -Filter *.cs -ErrorAction SilentlyContinue | Sort-Object Length -Descending)
      $kw = @()
      if ($script:DefaultKeywords.ContainsKey($d.Name)) { $kw = $script:DefaultKeywords[$d.Name] }
      $entries += New-MapEntry $d.Name "Modules/$($d.Name)" @("POSSystem.$($d.Name)", "POSSystem.Modules.$($d.Name)") (Get-ApiPrefixes $cs) @($cs | ForEach-Object { Get-RelPath $repoDir $_.FullName }) @() @() $kw
    }
  }
  $shared = Join-Path $repoDir 'Shared'
  if (Test-Path $shared) {
    $cs = @(Get-ChildItem $shared -Recurse -File -Filter *.cs -ErrorAction SilentlyContinue | Sort-Object Length -Descending)
    $entries += New-MapEntry 'Shared' 'Shared' @('POSSystem.Data', 'POSSystem.Alerts', 'POSSystem.Logging') (Get-ApiPrefixes $cs) @($cs | ForEach-Object { Get-RelPath $repoDir $_.FullName }) @() @() @()
  }
  if (Test-Path (Join-Path $repoDir 'ClientApp/ClientApp/src')) {
    $entries += New-MapEntry 'ClientApp' 'ClientApp/ClientApp/src' @() @() @() @() @() @()
  }
  return @{ Source = 'folders (no docs/module-map.json yet)'; Entries = $entries }
}

function Expand-MapsArchive([string]$zipPath, [string]$destDir) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  if (Test-Path $destDir) { Remove-Item $destDir -Recurse -Force -ErrorAction SilentlyContinue }
  New-Item -ItemType Directory -Force $destDir | Out-Null
  [IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $destDir)
}

function Resolve-BrowserFrames($parsed, [string]$workDir, [string]$explicitMapsDir) {
  if (-not $parsed -or -not $parsed.IsBrowser -or @($parsed.JsStackLines).Count -eq 0) { return }
  $mapsFolder = $null
  if ($explicitMapsDir) {
    if ((Test-Path $explicitMapsDir -PathType Leaf) -and ($explicitMapsDir -match '\.zip$')) {
      $mapsFolder = Join-Path $workDir 'maps'
      Expand-MapsArchive $explicitMapsDir $mapsFolder
    } elseif (Test-Path $explicitMapsDir -PathType Container) {
      $hasMaps = @(Get-ChildItem $explicitMapsDir -Recurse -Filter *.map -File -ErrorAction SilentlyContinue).Count -gt 0
      if ($hasMaps) {
        $mapsFolder = $explicitMapsDir
      } else {
        $zip = Get-ChildItem $explicitMapsDir -Filter *.zip -File -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($zip) {
          $mapsFolder = Join-Path $workDir 'maps'
          Expand-MapsArchive $zip.FullName $mapsFolder
        }
      }
    }
  } elseif ($parsed.Version) {
    $dlDir = Join-Path $workDir 'maps-zip'
    New-Item -ItemType Directory -Force $dlDir | Out-Null
    $zipName = "maps-$($parsed.Version).zip"
    [void](Invoke-Cmd $workDir "gh release download v$($parsed.Version) -p `"$zipName`" -R srkneo/RestaurantPOS -D `"$dlDir`"")
    $zipPath = Join-Path $dlDir $zipName
    if (Test-Path $zipPath) {
      $mapsFolder = Join-Path $workDir 'maps'
      Expand-MapsArchive $zipPath $mapsFolder
    }
  }

  $mappedFrames = @()
  if ($mapsFolder -and @(Get-ChildItem $mapsFolder -Recurse -Filter *.map -File -ErrorAction SilentlyContinue).Count -gt 0) {
    $stackFile = Join-Path $workDir 'stack.txt'
    Write-Utf8 $stackFile ($parsed.JsStackLines -join "`n")
    $mapper = Join-Path $PSScriptRoot 'fix-bug\map-stack.mjs'
    if (Test-Path $mapper) {
      $res = Invoke-Cmd $workDir "node `"$mapper`" `"$mapsFolder`" `"$stackFile`""
      if ($res.code -eq 0 -and $res.out) {
        foreach ($line in @($res.out -split "\r?\n")) {
          $f = ConvertFrom-Frame $line
          if ($f -and $f.File) { $mappedFrames += $f }
        }
      }
    }
  }

  if ($mappedFrames.Count -gt 0) {
    $parsed.Frames = @($mappedFrames) + @($parsed.Frames)
    $parsed.MapNote = "Mapped $(@($mappedFrames).Count) browser stack frame(s) via source maps."
  } else {
    $verLabel = if ($parsed.Version) { "v$($parsed.Version)" } else { "unknown version" }
    $pathLabel = if ($parsed.PagePath) { $parsed.PagePath } else { "(none)" }
    $parsed.MapNote = "No source maps available for $verLabel (or no repo frames in maps); fell back to message keywords and page path $pathLabel."
  }
}

function Get-EntryForPath($entries, [string]$rel) {
  foreach ($e in $entries) {
    foreach ($fe in @($e.Frontend)) {
      if ($rel -ieq $fe) { return $e }
    }
  }
  $best = $null; $len = -1
  foreach ($e in $entries) {
    if (-not $e.Folder) { continue }
    if ($rel -eq $e.Folder -or $rel.StartsWith($e.Folder + '/', [StringComparison]::OrdinalIgnoreCase)) {
      if ($e.Folder.Length -gt $len) { $best = $e; $len = $e.Folder.Length }
    }
  }
  return $best
}

function Find-ClassFile([string]$repoDir, [string]$type) {
  if (-not $type) { return $null }
  $type = ($type -replace '`\d+$', '') -replace '\+.*$', ''
  $dirs = @('Modules', 'Shared') | ForEach-Object { Join-Path $repoDir $_ } | Where-Object { Test-Path $_ }
  if (@($dirs).Count -eq 0) { return $null }
  $files = @(Get-ChildItem $dirs -Recurse -File -Filter *.cs -ErrorAction SilentlyContinue)
  if ($files.Count -eq 0) { return $null }
  $hit = Select-String -Path @($files | ForEach-Object { $_.FullName }) -Pattern ("\b(?:class|record|interface|struct|enum)\s+" + [regex]::Escape($type) + "\b") -List -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($hit) { return (Get-RelPath $repoDir $hit.Path) }
  return $null
}

function Get-KeywordScore([string]$text, $keywords) {
  $low = ("" + $text).ToLower()
  $score = 0; $hits = @()
  foreach ($k in @($keywords)) {
    $kl = ("" + $k).ToLower().Trim()
    if (-not $kl) { continue }
    if ([regex]::IsMatch($low, '(?<![a-z0-9])' + [regex]::Escape($kl) + '(?![a-z0-9])')) {
      $score += @($kl -split '\s+').Count
      $hits += $kl
    }
  }
  return @{ Score = $score; Hits = $hits }
}

# Order (spec step 4): frames' files, then the logger category (class, then namespace), then the API path, then keywords.
function Find-BugModule($parsed, $map, [string]$repoDir) {
  $entries = @($map.Entries)
  foreach ($f in @($parsed.Frames)) {
    if ($f.File) {
      $e = Get-EntryForPath $entries $f.File
      if ($e) { return @{ Entry = $e; Reason = "frame $($f.File)"; ClassFile = $null; Hits = @() } }
    }
  }
  $types = @()
  if ($parsed.Category) { $types += $parsed.Category }
  foreach ($f in @($parsed.Frames)) { if ($f.Type) { $types += $f.Type } }
  foreach ($t in $types) {
    $file = Find-ClassFile $repoDir (($t -split '\.')[-1])
    if ($file) {
      $e = Get-EntryForPath $entries $file
      if ($e) { return @{ Entry = $e; Reason = "category $t (class in $file)"; ClassFile = $file; Hits = @() } }
    }
    $best = $null; $len = -1
    foreach ($e in $entries) {
      foreach ($ns in $e.Namespaces) {
        if (($t -eq $ns -or $t.StartsWith("$ns.")) -and $ns.Length -gt $len) { $best = $e; $len = $ns.Length }
      }
    }
    if ($best) { return @{ Entry = $best; Reason = "category $t (namespace)"; ClassFile = $null; Hits = @() } }
  }
  if ($parsed.Path -and -not ($parsed.Category -eq 'BrowserErrors' -and $parsed.Path -eq '/api/client-errors')) {
    $best = $null; $len = -1
    foreach ($e in $entries) {
      foreach ($p in $e.ApiPrefixes) {
        $pp = ("" + $p).TrimEnd('/')
        if (($parsed.Path -eq $pp -or $parsed.Path.StartsWith("$pp/", [StringComparison]::OrdinalIgnoreCase)) -and $pp.Length -gt $len) { $best = $e; $len = $pp.Length }
      }
    }
    if ($best) { return @{ Entry = $best; Reason = "API path $($parsed.Path)"; ClassFile = $null; Hits = @() } }
  }
  if ($parsed.IsBrowser -and $parsed.PagePath) {
    $pageSegs = @($parsed.PagePath.ToLower().Split('/', [StringSplitOptions]::RemoveEmptyEntries) | Where-Object { $_ -notin @('admin', 'reports', 'print') })
    foreach ($seg in $pageSegs) {
      foreach ($e in $entries) {
        foreach ($fe in @($e.Frontend)) {
          if ([IO.Path]::GetFileNameWithoutExtension($fe).ToLower().Contains($seg) -and (Test-Path (Join-Path $repoDir $fe))) {
            return @{ Entry = $e; Reason = "page path $($parsed.PagePath)"; ClassFile = $null; Hits = @($seg) }
          }
        }
      }
    }
  }
  $kwText = $parsed.Text
  if ($parsed.IsBrowser) {
    $kwText = (@($parsed.Message, $parsed.ExceptionMessage, $parsed.PagePath) | Where-Object { $_ }) -join ' '
  }
  $best = $null; $top = 0; $bestHits = @()
  foreach ($e in $entries) {
    $s = Get-KeywordScore $kwText $e.Keywords
    if ($s.Score -gt $top) { $best = $e; $top = $s.Score; $bestHits = $s.Hits }
  }
  if ($best) { return @{ Entry = $best; Reason = "keywords: $($bestHits -join ', ')"; ClassFile = $null; Hits = $bestHits } }
  if ($parsed.IsBrowser) {
    $clientEntry = $entries | Where-Object { $_.Module -eq 'ClientApp' } | Select-Object -First 1
    if ($clientEntry) {
      $stubLoc = @{ Entry = $clientEntry; Reason = "browser path $($parsed.PagePath)"; ClassFile = $null; Hits = @() }
      $feHits = @(Find-FrontendFiles $repoDir $stubLoc $kwText $parsed)
      if ($feHits.Count -gt 0) { return $stubLoc }
    }
  }
  return $null
}

function Find-FrontendFiles([string]$repoDir, $located, [string]$text, $parsed = $null) {
  $pathWords = @()
  if ($parsed -and $parsed.PagePath) {
    $pathWords = @($parsed.PagePath.ToLower().Split('/', [StringSplitOptions]::RemoveEmptyEntries) | Where-Object { $_ -notin @('admin', 'print') })
  }
  $rawWords = @($pathWords) + @($located.Hits) + @([regex]::Matches($text.ToLower(), '[a-z]{3,}') | ForEach-Object { $_.Value })
  $words = @($rawWords | ForEach-Object { $_ -replace '[\s-]', '' } | Where-Object { $_.Length -ge 3 } | Select-Object -Unique)

  $have = @($located.Entry.Frontend | Where-Object { $_ -notmatch $script:TestPathPattern -and (Test-Path (Join-Path $repoDir $_)) })
  if ($have.Count -gt 0) {
    if ($pathWords.Count -gt 0) {
      $rankedHave = @($have | Sort-Object {
        $n = [IO.Path]::GetFileNameWithoutExtension($_).ToLower()
        (@($pathWords | Where-Object { $n.Contains($_) }).Count * -10) - (@($words | Where-Object { $n.Contains($_) }).Count)
      })
      return @($rankedHave | Select-Object -First 2)
    }
    return @($have | Select-Object -First 2)
  }
  $src = Join-Path $repoDir 'ClientApp/ClientApp/src'
  if (-not (Test-Path $src)) { return @() }
  $scored = @()
  foreach ($f in @(Get-ChildItem $src -Recurse -File -Include *.jsx, *.js -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch 'node_modules' -and $_.Name -notmatch '\.test\.' })) {
    $name = $f.BaseName.ToLower()
    $pScore = @($pathWords | Where-Object { $name.Contains($_) }).Count * 5
    $wScore = @($words | Where-Object { $name.Contains($_) }).Count
    $s = $pScore + $wScore
    if ($s -gt 0) { $scored += [pscustomobject]@{ Path = (Get-RelPath $repoDir $f.FullName); Score = $s; Size = $f.Length } }
  }
  return @($scored | Sort-Object @{ Expression = 'Score'; Descending = $true }, @{ Expression = 'Size'; Descending = $true } | Select-Object -First 2 | ForEach-Object { $_.Path })
}

function Get-BugKind($parsed, $located, [string]$repoDir) {
  if ($located.Entry.Module -eq 'ClientApp') { return 'frontend' }
  if ($parsed.IsBrowser) { return 'frontend' }
  $jsFrame = @($parsed.Frames | Where-Object { $_.File -and $_.File -match '\.(jsx?|tsx?)$' }).Count -gt 0
  if ($jsFrame) { return 'frontend' }
  if ($parsed.Kind -eq 'alert') { return 'backend' }
  if ($parsed.Text -match $script:ScreenWords -and @(Find-FrontendFiles $repoDir $located $parsed.Text $parsed).Count -gt 0) { return 'frontend' }
  return 'backend'
}

# Frames' files first, then the class file, then the module's main files; at most 4, never a test file.
function Select-BugFiles($parsed, $located, [string]$kind, [string]$repoDir) {
  $list = @()
  foreach ($f in @($parsed.Frames)) { if ($f.File) { $list += $f.File } }
  if ($located.ClassFile) { $list += $located.ClassFile }
  # BUGFIX2 (10 Dec 2026): when the alert names files (stack frames), give the model only those, not the whole module:
  # 4 whole files made a 32k-token prompt that spilled a third of the 14B model onto the CPU.
  $hasFrames = $list.Count -gt 0
  if ($kind -eq 'frontend') {
    $search = if ($parsed.IsBrowser) { (@($parsed.PagePath, $parsed.Message, $parsed.ExceptionMessage) | Where-Object { $_ }) -join ' ' } else { $parsed.Text }
    $list += @(Find-FrontendFiles $repoDir $located $search $parsed)
  }
  if (-not $hasFrames -and -not ($kind -eq 'frontend' -and $parsed.IsBrowser -and $list.Count -gt 0)) {
    $list += @($located.Entry.Files | Select-Object -First 6)
  }
  $out = @()
  foreach ($p in $list) {
    if ($out -contains $p) { continue }
    if ($p -match $script:TestPathPattern) { continue }
    if (-not (Test-Path (Join-Path $repoDir $p))) { continue }
    $out += $p
    if ($out.Count -ge 4) { break }
  }
  return , $out
}

function Get-Excerpt([string]$full, [int]$line) {
  $all = [IO.File]::ReadAllLines($full)
  $n = $all.Count
  $from = 1; $to = $n
  if ($n -gt 400) {
    if ($line -gt 0) { $from = [Math]::Max(1, $line - 120); $to = [Math]::Min($n, $line + 120) } else { $to = 240 }
  }
  $sb = New-Object System.Text.StringBuilder
  for ($i = $from; $i -le $to; $i++) {
    $t = $all[$i - 1]
    if ($line -gt 0 -and $i -eq $line) { $t += "    // <-- line $line (from the alert)" }
    [void]$sb.AppendLine($t)
  }
  return @{ Text = $sb.ToString(); From = $from; To = $to; Count = $n }
}

function Get-NotesPath($entry) {
  if (-not $entry -or -not $entry.Folder) { return $null }
  return ($entry.Folder + '/NOTES.md')
}

function Format-Parsed($p) {
  if (-not $p) { return '(not parsed)' }
  $fr = @($p.Frames | ForEach-Object { if ($_.File) { "$($_.File):$($_.Line) $($_.Method)" } else { "$($_.Type).$($_.Method)" } }) -join ' < '
  return @(
    "- Kind: $($p.Kind)",
    "- Exception: $($p.ExceptionType) $($p.ExceptionMessage)",
    "- Logger category: $($p.Category)",
    "- Message: $($p.Message)",
    "- Where: $fr",
    "- Request: $($p.HttpMethod) $($p.Path) id $($p.RequestId)",
    "- Page path: $($p.PagePath)",
    "- Version: $($p.Version)" + ($(if ($p.MapNote) { "`n- Source maps: $($p.MapNote)" } else { "" }))
  ) -join "`n"
}

function Write-BugContext([string]$repoDir) {
  $S = $script:State
  $e = $S.Located.Entry
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.AppendLine("# Bug $($S.Id): context for the fix")
  [void]$sb.AppendLine("`n## What Mahesh pasted`n``````text`n$($S.Input)`n``````")
  [void]$sb.AppendLine("`n## Parsed`n$(Format-Parsed $S.Parsed)")
  [void]$sb.AppendLine("`n## Module: $($e.Module) ($($e.Folder)), found by $($S.Located.Reason)")
  [void]$sb.AppendLine("Test kind: $($S.Kind). Test file: $($S.TestFile). Files: $($S.Files -join ', ')")
  $notes = Get-NotesPath $e
  if ($notes -and (Test-Path (Join-Path $repoDir $notes))) {
    [void]$sb.AppendLine("`n## Module notes ($notes)`n" + [IO.File]::ReadAllText((Join-Path $repoDir $notes)))
  }
  $conv = Join-Path $repoDir 'CONVENTIONS.md'
  if (Test-Path $conv) { [void]$sb.AppendLine("`n## Rules (CONVENTIONS.md)`n" + [IO.File]::ReadAllText($conv)) }
  [void]$sb.AppendLine("`n## Code")
  foreach ($f in $S.Files) {
    $line = 0
    foreach ($fr in @($S.Parsed.Frames)) { if ($fr.File -eq $f -and $line -eq 0) { $line = $fr.Line } }
    $x = Get-Excerpt (Join-Path $repoDir $f) $line
    $lang = 'csharp'; if ($f -match '\.jsx?$') { $lang = 'jsx' }
    [void]$sb.AppendLine("`n### $f (lines $($x.From)-$($x.To) of $($x.Count))`n``````$lang`n$($x.Text)``````")
  }
  Write-Utf8 (Join-Path $S.Dir 'context.md') $sb.ToString()
}

# ================= 5. work copy =================
function New-BugWorktree {
  $S = $script:State
  $S.Worktree = Join-Path $S.Dir 'repo'
  $r = Invoke-Cmd $Repo "git fetch origin master --quiet"
  if ($r.code -ne 0) { Stop-Bug "git fetch failed: $(Get-ShortOutput $r.out 5)" }
  $r = Invoke-Cmd $Repo "git worktree add `"$($S.Worktree)`" -b $($S.Branch) origin/master"
  if ($r.code -ne 0) { Stop-Bug "git worktree add failed: $(Get-ShortOutput $r.out 5)" }
  $S.WorktreeAdded = $true
  # npm packages: a junction to the main copy (removed again before the worktree is deleted).
  $nm = Join-Path $Repo 'ClientApp\ClientApp\node_modules'
  $target = Join-Path $S.Worktree 'ClientApp\ClientApp\node_modules'
  if ((Test-Path $nm) -and -not (Test-Path $target)) {
    $j = Invoke-Cmd $S.Worktree "mklink /J `"$target`" `"$nm`""
    if ($j.code -eq 0) { $S.Junction = $target }
  }
  if ($DrillPatch) {
    $a = Invoke-Cmd $S.Worktree "git apply `"$DrillPatch`""
    if ($a.code -ne 0) { Stop-Bug "drill patch did not apply: $(Get-ShortOutput $a.out 5)" }
    [void](Invoke-Cmd $S.Worktree "git commit -qam `"drill: planted bug`"")
  }
  Write-StepLog 'worktree' "$($S.Worktree) on $($S.Branch)"
}

# ================= Aider =================
function Invoke-Aider([string[]]$files, [string[]]$readOnly, [string]$prompt, [string]$format, [string]$tag) {
  $S = $script:State
  $rule = "Output SEARCH/REPLACE edits only. Change nothing else."
  if ($format -eq 'whole') { $rule = "Reply with the complete content of the file, in one code block. Change no other file." }
  $msg = Join-Path $S.Dir "$tag.prompt.txt"
  Write-Utf8 $msg "$prompt`n$rule"
  if ($NoAider) { Write-StepLog $S.Step "$tag Aider skipped (-NoAider)"; return @{ ok = $true; out = '' } }
  $a = @("-m", "aider", "--model", $script:AiderModel, "--map-tokens", "0", "--edit-format", $format, "--yes-always", "--no-pretty",
         "--no-auto-commits", "--no-auto-lint", "--no-suggest-shell-commands", "--no-detect-urls",
         "--no-show-model-warnings", "--no-check-update", "--message-file", $msg,
         "--model-settings-file", (Join-Path $PSScriptRoot "fix-bug\aider.model.settings.yml"))
  foreach ($r in $readOnly) { if ($r) { $a += @("--read", $r) } }
  $a += $files
  $outFile = Join-Path $S.Dir "$tag.out.txt"
  $p = Start-Process python -ArgumentList $a -WorkingDirectory $S.Worktree -NoNewWindow -PassThru `
        -RedirectStandardOutput $outFile -RedirectStandardError (Join-Path $S.Dir "$tag.err.txt")
  if (-not $p.WaitForExit($AiderTimeoutMinutes * 60000)) { Stop-Process $p -Force -ErrorAction SilentlyContinue; return @{ ok = $false; out = 'Aider timeout' } }
  $out = ''
  if (Test-Path $outFile) { $out = [IO.File]::ReadAllText($outFile) }
  return @{ ok = $true; out = $out }
}

function Format-Prompt([string]$name, [hashtable]$values) {
  $t = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "fix-bug\prompts\$name"))
  foreach ($k in $values.Keys) { $t = $t.Replace("{$k}", [string]$values[$k]) }
  return $t
}

# ================= the guard =================
function Get-ChangedFiles([string]$dir) {
  $r = Invoke-Cmd $dir "git status --porcelain --untracked-files=all"
  $list = @()
  foreach ($l in @($r.out -split "\r?\n")) {
    if ($l.Length -lt 4) { continue }
    $code = $l.Substring(0, 2)
    $path = $l.Substring(3).Trim()
    if ($path.Contains(' -> ')) { $path = ($path -split ' -> ')[-1] }
    $path = $path.Trim('"')
    if ($path -like '.aider*') { continue }
    $list += [pscustomobject]@{ Code = $code; Path = $path }
  }
  return , $list
}

# Puts back every changed file that is not allowed, and (with -BlockTests) every changed test file.
function Invoke-TestGuard([string]$WorkDir, [string[]]$Allowed, [switch]$BlockTests) {
  $reverted = @()
  foreach ($c in (Get-ChangedFiles $WorkDir)) {
    $isTest = $c.Path -match $script:TestPathPattern
    $ok = ($Allowed -contains $c.Path) -and -not ($BlockTests -and $isTest)
    if ($ok) { continue }
    if ($c.Code -match '\?\?|A') {
      [void](Invoke-Cmd $WorkDir "git rm -q --cached --ignore-unmatch -- `"$($c.Path)`"")
      Remove-Item (Join-Path $WorkDir $c.Path) -Force -Recurse -ErrorAction SilentlyContinue
    } else {
      [void](Invoke-Cmd $WorkDir "git checkout HEAD -- `"$($c.Path)`"")
    }
    $reverted += $c.Path
  }
  return @{ Rejected = ($reverted.Count -gt 0); Reverted = $reverted }
}

# ================= 6. reproduce =================
function Invoke-BugTest {
  $S = $script:State
  if ($S.Kind -eq 'frontend') {
    $rel = $S.TestFile -replace '^ClientApp/ClientApp/', ''
    return (Invoke-Cmd (Join-Path $S.Worktree 'ClientApp\ClientApp') "npx vitest run $rel")
  }
  return (Invoke-Cmd $S.Worktree "dotnet test RestaurantPOS.Tests --nologo --filter `"FullyQualifiedName~$($S.TestClass)`"")
}

# The new test must compile, run and fail; for an alert the failure must show the same exception type.
# BUGFIX3: $testName lines are ignored (a test NAMED after the exception fooled the check); $testText refuses tests that assert the bug.
function Test-ReproOk([string]$out, [int]$code, $parsed, [string]$testName = '', [string]$testText = '') {
  # BUGFIX4: "No test matches" exits 0, so check it before "passed" (an empty test file was counted as a passing test).
  if ($out -match 'No test matches|No test files found|No test is available') { return @{ Ok = $false; Why = 'the test was not found (empty file, or wrong class or file name)' } }
  if ($code -eq 0) { return @{ Ok = $false; Why = 'the test passed (it must fail while the bug is there)' } }
  if ($out -match 'error CS\d{4}|Build FAILED|Failed to resolve import|SyntaxError|Transform failed|Cannot find module') { return @{ Ok = $false; Why = 'the test does not compile' } }
  if ($out -match 'No test matches|No test files found|No test is available') { return @{ Ok = $false; Why = 'the test was not found (wrong class or file name)' } }
  if ($testText -match 'HttpStatusCode\.InternalServerError') {
    return @{ Ok = $false; Why = "the test checks for a 500 error (the bug's behaviour); it must check the CORRECT result, so it fails now and passes after the fix" }
  }
  if ($parsed -and $parsed.ExceptionShort -and $testText -match ('Assert\.Throws(Any)?(Async)?<[\w.]*' + [regex]::Escape($parsed.ExceptionShort))) {
    return @{ Ok = $false; Why = "the test expects $($parsed.ExceptionShort) (the bug's behaviour); it must check the CORRECT result, so it fails now and passes after the fix" }
  }
  $seen = $out
  if ($testName) { $seen = (@($out -split "\r?\n" | Where-Object { $_ -notmatch [regex]::Escape($testName) }) -join "`n") }
  $serverError = $parsed -and $parsed.Path -and ($seen -match '\bInternalServerError\b|\b500\b')
  if ($parsed -and $parsed.ExceptionShort -and $seen -notmatch [regex]::Escape($parsed.ExceptionShort) -and -not $serverError) {
    return @{ Ok = $false; Why = "the test fails, but not with $($parsed.ExceptionShort)" }
  }
  return @{ Ok = $true; Why = '' }
}

# BUGFIX3: in a drill the planted bug is known. With it taken out again the test must PASS, otherwise it tests something else.
function Test-DrillReverse {
  $S = $script:State
  $r = Invoke-Cmd $S.Worktree "git apply -R `"$DrillPatch`""
  if ($r.code -ne 0) { return @{ Ok = $false; Why = 'the drill patch could not be taken out to check the test' } }
  try {
    $t = Invoke-BugTest
    Write-Utf8 (Join-Path $S.Dir 'reproduce-drill-reverse.test.txt') $t.out
    if ($t.code -ne 0) {
      $S.LastOut = $t.out
      return @{ Ok = $false; Why = 'the test also fails WITHOUT the bug, so it does not test the bug; assert the correct result so it fails only because of the bug' }
    }
    return @{ Ok = $true; Why = '' }
  } finally { [void](Invoke-Cmd $S.Worktree "git apply `"$DrillPatch`"") }
}

# BUGFIX4: Aider (whole format) sometimes saves its reply under the wrong folder (it ran with "Git repo: none" and its root
# in Bugs/), so the test file stays empty. Then take the code block that follows the test file's name in Aider's reply.
function Restore-TestFromReply([string]$reply) {
  $S = $script:State
  $path = Join-Path $S.Worktree $S.TestFile
  if ((Test-Path $path) -and ((Get-Item $path).Length -gt 0)) { return $false }
  if (-not $reply) { return $false }
  $fence = '```'
  $name = [regex]::Escape([IO.Path]::GetFileName($S.TestFile))
  $pattern = '(?m)^[^\r\n]*' + $name + '[ \t]*\r?\n' + $fence + '[\w+-]*[ \t]*\r?\n(?<code>[\s\S]*?)\r?\n' + $fence
  $m = [regex]::Match($reply, $pattern)
  if (-not $m.Success) { return $false }
  New-Item -ItemType Directory -Force (Split-Path $path -Parent) | Out-Null
  Write-Utf8 $path ($m.Groups['code'].Value + "`n")
  Write-StepLog 'reproduce' 'took the test from the reply (Aider saved it in the wrong place)'
  return $true
}

function Get-PromptValues {
  $S = $script:State
  $p = $S.Parsed
  $summary = $p.Text
  if ($p.Kind -eq 'alert') { $summary = ("$($p.ExceptionType): $($p.ExceptionMessage) $($p.Message)").Trim() }
  if ($summary.Length -gt 300) { $summary = $summary.Substring(0, 300) }
  $expect = ''
  if ($p.ExceptionShort) { $expect = " with $($p.ExceptionShort)" }
  $request = ("$($p.HttpMethod) $($p.Path)").Trim()
  if (-not $request) { $request = 'none' }
  $skeleton = 'RestaurantPOS.Tests/DayCloseTests.cs'
  $how = "namespace RestaurantPOS.Tests; public class $($S.TestClass); copy Build/As/Json/Read from $skeleton."
  if ($S.Kind -eq 'frontend') {
    $skeleton = 'ClientApp/ClientApp/src/components/DayClosePage.test.jsx'
    $how = "first line // @vitest-environment jsdom; import the component with a relative path from src/bugs/ (for example ../components/X); copy the set-up from $skeleton."
  }
  return @{ TEST_FILE = $S.TestFile; TEST_NAME = $S.TestClass; SUMMARY = $summary; MODULE = $S.Located.Entry.Module; FILES = ($S.Editable -join ', ')
            ALLOWED = ($S.Allowed -join ', '); EXPECT = $expect; SKELETON = $skeleton; HOW = $how; NOTES = (Get-NotesPath $S.Located.Entry); REQUEST = $request }
}

function Invoke-Reproduce {
  $S = $script:State
  $v = Get-PromptValues
  $readOnly = @((Join-Path $S.Dir 'context.md'), $v.SKELETON) + @($S.Files)
  $problem = ''
  for ($i = 1; $i -le 3; $i++) {
    if ($i -eq 1) { $prompt = Format-Prompt 'reproduce.txt' $v }
    else {
      $v2 = $v.Clone(); $v2.PROBLEM = $problem; $v2.OUTPUT = (Get-ShortOutput $S.LastOut 60)
      $v2.TASK = "Write $($S.TestFile) again so it compiles, asserts the CORRECT result and so FAILS because of the bug$($v.EXPECT); it must pass once the bug is fixed. Never assert a 500 or the exception. Change only $($S.TestFile)."
      $prompt = Format-Prompt 'retry.txt' $v2
    }
    $a = Invoke-Aider @($S.TestFile) $readOnly $prompt 'whole' "reproduce-try$i"
    if (-not $a.ok) { $problem = 'Aider timed out'; $S.LastOut = ''; Write-StepLog 'reproduce' "try ${i}: $problem"; continue }
    $g = Invoke-TestGuard -WorkDir $S.Worktree -Allowed @($S.TestFile)
    if ($g.Rejected) { Write-StepLog 'reproduce' "try ${i}: put back $($g.Reverted -join ', ')" }
    [void](Restore-TestFromReply $a.out)
    if (-not (Test-Path (Join-Path $S.Worktree $S.TestFile))) { $problem = 'the test file was not written'; $S.LastOut = $a.out; Write-StepLog 'reproduce' "try ${i}: $problem"; continue }
    $t = Invoke-BugTest
    $S.LastOut = $t.out
    Write-Utf8 (Join-Path $S.Dir "reproduce-try$i.test.txt") $t.out
    $testText = [IO.File]::ReadAllText((Join-Path $S.Worktree $S.TestFile))
    $ok = Test-ReproOk $t.out $t.code $S.Parsed $S.TestClass $testText
    if ($ok.Ok -and $DrillPatch) { $ok = Test-DrillReverse }
    if ($ok.Ok) {
      [void](Invoke-Cmd $S.Worktree "git add -- `"$($S.TestFile)`"")
      [void](Invoke-Cmd $S.Worktree "git commit -qm `"test: reproduce bug $($S.Id)`"")
      Write-StepLog 'reproduce' "try ${i}: test fails as expected"
      return
    }
    $problem = $ok.Why
    Write-StepLog 'reproduce' "try ${i}: $problem"
  }
  Stop-Bug "no test that shows the bug after 3 tries ($problem)"
}

# ================= 7. fix =================
function Invoke-Fix([int]$round, [string]$extra) {
  $S = $script:State
  $v = Get-PromptValues
  $readOnly = @((Join-Path $S.Dir 'context.md'), $S.TestFile)
  $problem = $extra
  $extraUsed = $false
  for ($i = 1; $i -le 3; $i++) {
    $v = Get-PromptValues
    if ($i -eq 1 -and -not $extra) { $prompt = Format-Prompt 'fix.txt' $v }
    else {
      $v2 = $v.Clone(); $v2.PROBLEM = $problem; $v2.OUTPUT = (Get-ShortOutput $S.LastOut 60)
      $v2.TASK = "Make $($S.TestClass) pass. Edit only: $($S.Editable -join ', '). Never edit any test file. Smallest change."
      $prompt = Format-Prompt 'retry.txt' $v2
    }
    $a = Invoke-Aider $S.Editable $readOnly $prompt 'diff' "fix$round-try$i"
    if (-not $a.ok) { $problem = 'Aider timed out'; Write-StepLog 'fix' "try ${i}: $problem"; continue }
    $g = Invoke-TestGuard -WorkDir $S.Worktree -Allowed $S.Editable -BlockTests
    if ($g.Rejected) {
      $problem = "you changed files you may not change ($($g.Reverted -join ', ')); they were put back"
      Write-StepLog 'fix' "try $i rejected: $problem"
      continue
    }
    $need = [regex]::Match($a.out, 'NEED FILE:\s*(?<f>[\w./\\-]+)')
    if ($need.Success -and -not $extraUsed) {
      $want = ConvertTo-RepoPath $need.Groups['f'].Value
      if (($S.Allowed -contains $want) -and -not ($S.Editable -contains $want)) {
        $S.Editable += $want; $extraUsed = $true
        $problem = "$want is added now; make the fix"
        Write-StepLog 'fix' "try ${i}: added $want"
        continue
      }
    }
    $now = Get-ChangedFiles $S.Worktree
    if ($now.Count -eq 0) { $problem = 'no change was made'; Write-StepLog 'fix' "try ${i}: $problem"; continue }
    $t = Invoke-BugTest
    $S.LastOut = $t.out
    Write-Utf8 (Join-Path $S.Dir "fix$round-try$i.test.txt") $t.out
    if ($t.code -eq 0) { Write-StepLog 'fix' "try ${i}: $($S.TestClass) passes"; return }
    $problem = "$($S.TestClass) still fails"
    Write-StepLog 'fix' "try ${i}: $problem"
  }
  Stop-Bug "the bug test still fails after 3 tries ($problem)"
}

# ================= 8. check =================
function Get-FailedNames([string]$out) {
  $names = @()
  foreach ($m in [regex]::Matches($out, '(?m)^\s*Failed\s+(?<n>[\w.]+)')) { $names += $m.Groups['n'].Value }
  foreach ($m in [regex]::Matches($out, '(?m)FAIL\s+(?<n>\S+.*)$')) { $names += $m.Groups['n'].Value.Trim() }
  return @($names | Select-Object -Unique | Select-Object -First 10)
}

function Invoke-Checks {
  $S = $script:State
  $wt = $S.Worktree
  $tests = @($S.Located.Entry.Tests | Where-Object { $_ -match '\.cs$' } | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_) })
  if ($tests.Count -gt 0) {
    $filter = ($tests | ForEach-Object { "FullyQualifiedName~$_" }) -join '|'
    $r = Invoke-Cmd $wt "dotnet test RestaurantPOS.Tests --nologo --filter `"$filter`""
    if ($r.code -ne 0) { return @{ ok = $false; out = $r.out; failed = (Get-FailedNames $r.out); what = 'module tests' } }
    Write-StepLog 'check' "module tests pass ($($tests.Count) classes)"
  }
  $r = Invoke-Cmd $wt "dotnet build RestaurantPOS.csproj --nologo"
  if ($r.code -ne 0) { return @{ ok = $false; out = $r.out; failed = @('dotnet build'); what = 'build' } }
  $r = Invoke-Cmd $wt "dotnet test RestaurantPOS.Tests --nologo"
  if ($r.code -ne 0) { return @{ ok = $false; out = $r.out; failed = (Get-FailedNames $r.out); what = 'backend tests' } }
  Write-StepLog 'check' 'all backend tests pass'
  $changed = Get-ChangedFiles $wt
  $client = @($changed | Where-Object { $_.Path -like 'ClientApp/*' }).Count -gt 0
  if ($client -or $S.Kind -eq 'frontend') {
    $cd = Join-Path $wt 'ClientApp\ClientApp'
    $r = Invoke-Cmd $cd "npm test"
    if ($r.code -ne 0) { return @{ ok = $false; out = $r.out; failed = (Get-FailedNames $r.out); what = 'npm test' } }
    $r = Invoke-Cmd $cd "npm run build"
    if ($r.code -ne 0) { return @{ ok = $false; out = $r.out; failed = @('npm run build'); what = 'npm run build' } }
    Write-StepLog 'check' 'npm test and npm run build pass'
  }
  return @{ ok = $true }
}

# ================= 9. ship =================
function Get-BugTitle($parsed) {
  $t = $parsed.Text
  if ($parsed.Kind -eq 'alert') {
    $t = $parsed.ExceptionShort
    if ($parsed.Message) { $t = (("" + $parsed.ExceptionShort + " " + $parsed.Message)).Trim() }
    if (-not $t) { $t = $parsed.Category }
  }
  $t = ((($t -replace '\s+', ' ') -replace '"', "'") -replace '[%^!]', '').Trim()
  if ($t.Length -gt 60) { $t = $t.Substring(0, 60).TrimEnd() }
  return $t
}

function Invoke-Ship {
  $S = $script:State
  $wt = $S.Worktree
  $title = "fix: $(Get-BugTitle $S.Parsed) (bug $($S.Id))"
  [void](Invoke-Cmd $wt "git add -A -- . `":(exclude).aider*`"")
  $c = Invoke-Cmd $wt "git commit -qm `"$title`""
  if ($c.code -ne 0) { Stop-Bug "git commit failed: $(Get-ShortOutput $c.out 5)" }
  if ($NoPr -or $DrillPatch) {
    Write-StepLog 'ship' "local branch $($S.Branch) ready (no PR: -NoPr / drill)"
    Send-Telegram "Bug fix drill passed: test + fix ready on local branch $($S.Branch) (not pushed). $title"
    return
  }
  $r = Invoke-Cmd $wt "git push -u origin $($S.Branch)"
  if ($r.code -ne 0) { Stop-Bug "git push failed: $(Get-ShortOutput $r.out 5)" }
  $body = @("Opened by scripts/fix-bug.ps1 (BUGFIX1c).", "", "## Pasted", '```', $S.Input, '```', "",
            "Module: $($S.Located.Entry.Module) (found by $($S.Located.Reason))", "Files: $($S.Editable -join ', ')", "New test: $($S.TestFile)", "",
            "## Step log", '```', ($S.StepLog -join "`n"), '```') -join "`n"
  $bodyFile = Join-Path $S.Dir 'pr-body.md'
  Write-Utf8 $bodyFile $body
  $r = Invoke-Cmd $wt "gh pr create --base master --head $($S.Branch) --title `"$title`" --body-file `"$bodyFile`""
  if ($r.code -ne 0) { Stop-Bug "gh pr create failed: $(Get-ShortOutput $r.out 5)" }
  [void](Invoke-Cmd $wt "gh pr merge $($S.Branch) --merge --auto --delete-branch")
  $n = ((Invoke-Cmd $wt "gh pr view $($S.Branch) --json number --jq .number").out).Trim()
  Write-StepLog 'ship' "PR #$n opened, auto-merge on"
  Send-Telegram "Bug fix PR #$n opened: $title (test + fix, all tests passed)"
}

# ================= 10. stop anywhere =================
function Write-Handoff {
  $S = $script:State
  New-Item -ItemType Directory -Force $S.Dir | Out-Null
  $test = ''
  if ($S.Worktree -and $S.TestFile -and (Test-Path (Join-Path $S.Worktree $S.TestFile))) { $test = [IO.File]::ReadAllText((Join-Path $S.Worktree $S.TestFile)) }
  $mod = '(not found)'; $notes = ''
  if ($S.Located) { $mod = "$($S.Located.Entry.Module) ($($S.Located.Entry.Folder)), found by $($S.Located.Reason)"; $notes = Get-NotesPath $S.Located.Entry }
  $h = @(
    "# Bug $($S.Id): could not fix automatically",
    "",
    "Stopped at: $($S.Step)",
    "Why: $($S.Why)",
    "Branch: $($S.Branch) (local; it holds the reproducing test when the step 'reproduce' passed)",
    "Bug folder: $($S.Dir) (context.md, prompts and Aider output; removed by clean-temp.ps1 after 12 hours)",
    "",
    "## What Mahesh pasted", '```text', $S.Input, '```',
    "",
    "## Parsed", (Format-Parsed $S.Parsed),
    "",
    "## Module", $mod, "Files: $($S.Files -join ', ')", "Test kind: $($S.Kind), test file: $($S.TestFile)", "Module notes: $notes",
    "",
    "## The test so far", '```', $test, '```',
    "",
    "## Last output (shortened)", '```', (Get-ShortOutput $S.LastOut 80), '```',
    "",
    "## Step log", '```', ($S.StepLog -join "`n"), '```',
    "",
    "## Next",
    "Give this file to Gemini or Claude: fix this bug in AllInOne POS. Write (or keep) one failing test that shows it, then the smallest fix; never change other tests; deliver it as a queue task file."
  ) -join "`n"
  $handoff = Join-Path $S.Dir 'HANDOFF.md'
  Write-Utf8 $handoff $h
  try { Write-Utf8 (Join-Path $BugsDir "$($S.Id).md") $h } catch { }
  Write-StepLog $S.Step "STOPPED: $($S.Why)"
  Send-Telegram "Could not fix automatically at $($S.Step): $($S.Why). See $handoff (copy: $(Join-Path $BugsDir "$($S.Id).md")). Give that file to Gemini or Claude."
}

function Stop-Bug([string]$why) {
  $script:State.Why = $why
  Write-Handoff
  throw 'STOPBUG'
}

function Exit-Bug {
  $S = $script:State
  if ($S.Junction -and (Test-Path $S.Junction)) { [void](Invoke-Cmd $S.Dir "rmdir `"$($S.Junction)`"") }
  if ($S.WorktreeAdded) {
    [void](Invoke-Cmd $Repo "dotnet build-server shutdown")
    if (-not $S.Junction -or -not (Test-Path $S.Junction)) {
      [void](Invoke-Cmd $Repo "git worktree remove --force `"$($S.Worktree)`"")
    }
    [void](Invoke-Cmd $Repo "git worktree prune")
  }
  if ($S.LockOwned) { Remove-Item (Join-Path $QueueDir 'bugfix.lock') -Force -ErrorAction SilentlyContinue; $S.LockOwned = $false }
}

# ================= main =================
function Invoke-FixBug {
  $S = $script:State
  try {
    if ($DrillPatch) { $script:DrillPatch = (Resolve-Path $DrillPatch).Path }
    $S.Input = Read-BugInput
    if (-not $S.Input) { Write-Host "Nothing pasted, nothing to do."; return 1 }
    Write-Utf8 (Join-Path $S.Dir 'input.txt') $S.Input
    Write-StepLog 'input' "saved $(Join-Path $S.Dir 'input.txt')"

    $S.Step = 'wait'
    if (-not (Enter-BugLock)) { Stop-Bug "the queue or the runner stayed busy for $MaxWaitMinutes minutes" }

    $S.Step = 'parse'
    $S.Parsed = ConvertFrom-BugText $S.Input
    Write-StepLog 'parse' "$($S.Parsed.Kind) $($S.Parsed.ExceptionType) frames=$(@($S.Parsed.Frames).Count) jsFrames=$(@($S.Parsed.JsStackLines).Count) path=$($S.Parsed.Path)"

    $S.Step = 'locate'
    Resolve-BrowserFrames $S.Parsed $S.Dir $MapsDir
    $map = Get-ModuleMap $Repo
    $S.Located = Find-BugModule $S.Parsed $map $Repo
    if (-not $S.Located) { Stop-Bug "no module matched (no file, class, namespace, API path or keyword; map: $($map.Source))" }
    $S.Kind = Get-BugKind $S.Parsed $S.Located $Repo
    $S.Files = Select-BugFiles $S.Parsed $S.Located $S.Kind $Repo
    if (@($S.Files).Count -eq 0) { Stop-Bug "module $($S.Located.Entry.Module) found but no code file to give the model" }
    $S.Editable = @($S.Files)
    $S.Allowed = @(@($S.Files) + @($S.Located.Entry.Files) + @($S.Located.Entry.Frontend) | Where-Object { $_ -and $_ -notmatch $script:TestPathPattern } | Select-Object -Unique)
    $num = $S.Id -replace '\D', ''
    if ($S.Kind -eq 'frontend') { $S.TestFile = "ClientApp/ClientApp/src/bugs/Bug$num.test.jsx" } else { $S.TestFile = "RestaurantPOS.Tests/Bugs/$($S.TestClass).cs" }
    Write-BugContext $Repo
    Write-StepLog 'locate' "$($S.Located.Entry.Module) by $($S.Located.Reason); $($S.Kind); files: $($S.Files -join ', ') (map: $($map.Source))"
    if ($DryRun) { Write-Host "Dry run: stopped before the work copy. See $(Join-Path $S.Dir 'context.md')"; return 0 }

    $S.Step = 'worktree'; New-BugWorktree
    $S.Step = 'reproduce'; Invoke-Reproduce
    $S.Step = 'fix'; Invoke-Fix 1 ''
    $S.Step = 'check'
    $chk = Invoke-Checks
    if (-not $chk.ok) {
      $S.LastOut = $chk.out
      Write-StepLog 'check' "$($chk.what) failed: $($chk.failed -join ', ')"
      $S.Step = 'fix'; Invoke-Fix 2 "These fail after your change ($($chk.what)): $($chk.failed -join ', '). Fix the code so they pass too."
      $S.Step = 'check'
      $chk = Invoke-Checks
      if (-not $chk.ok) { $S.LastOut = $chk.out; Stop-Bug "$($chk.what) still fail after the fix: $($chk.failed -join ', ')" }
    }
    $S.Step = 'ship'; Invoke-Ship
    return 0
  } catch {
    if ("$_" -ne 'STOPBUG') { $S.Why = "script error: $($_.Exception.Message)"; Write-Handoff }
    return 1
  } finally {
    Exit-Bug
  }
}

if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-FixBug) }
