# SQ2: list open SonarQube Cloud issues and security hotspots as High / Medium / Low, for fix tasks.
# Reads the PUBLIC web API (no token: the project is public). Never reads, prints or writes a token.
# Run:  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sonar-issues.ps1 [-PullRequest 12] [-Branch master]
# Out:  <OutDir>\issues.json and <OutDir>\issues.md (default E:\Projects\tasks\sonar). ASCII only.
param(
  [string]$Project = 'srkneo_RestaurantPOS',
  [int]$PullRequest = 0,
  [string]$Branch = '',
  [string]$OutDir = 'E:\Projects\tasks\sonar',
  [string]$BaseUrl = 'https://sonarcloud.io',
  [switch]$LoadOnly
)

$script:PageSize = 500
$script:MaxItems = 10000
$script:LevelOrder = @{ High = 0; Medium = 1; Low = 2 }

# New impacts model first (BLOCKER/HIGH -> High, MEDIUM -> Medium, LOW/INFO -> Low), then the old severity.
function Get-SonarLevel($issue) {
  $sev = @($issue.impacts | Where-Object { $_ } | ForEach-Object { "$($_.severity)".ToUpper() })
  if ($sev.Count -gt 0) {
    if ($sev -contains 'BLOCKER' -or $sev -contains 'HIGH') { return 'High' }
    if ($sev -contains 'MEDIUM') { return 'Medium' }
    return 'Low'
  }
  $old = "$($issue.severity)".ToUpper()
  if ($old -eq 'BLOCKER' -or $old -eq 'CRITICAL') { return 'High' }
  if ($old -eq 'MAJOR') { return 'Medium' }
  return 'Low'
}

# "srkneo_RestaurantPOS:Modules/Billing/BillService.cs" -> "Modules/Billing/BillService.cs"
function Get-SonarFile([string]$component) {
  if (-not $component) { return '' }
  $i = $component.IndexOf(':')
  if ($i -ge 0) { return $component.Substring($i + 1) }
  return $component
}

function Get-SonarScope([int]$pr, [string]$branch) {
  if ($pr -gt 0) { return "&pullRequest=$pr" }
  if ($branch) { return "&branch=$([uri]::EscapeDataString($branch))" }
  return ''
}

# Calls $Fetch (a scriptblock: url -> parsed JSON) page by page until every item is read (max 10,000).
function Get-SonarPages([scriptblock]$Fetch, [string]$UrlWithoutPage, [string]$ListName) {
  $all = New-Object System.Collections.ArrayList
  $page = 1
  while ($true) {
    $res = & $Fetch "$UrlWithoutPage&ps=$($script:PageSize)&p=$page"
    $items = @($res.$ListName | Where-Object { $_ })
    foreach ($it in $items) { [void]$all.Add($it) }
    $total = 0
    if ($res.paging -and $null -ne $res.paging.total) { $total = [int]$res.paging.total }
    elseif ($null -ne $res.total) { $total = [int]$res.total }
    if ($items.Count -eq 0 -or $all.Count -ge $total -or $all.Count -ge $script:MaxItems) { break }
    $page++
  }
  if ($all.Count -gt $script:MaxItems) { return @($all | Select-Object -First $script:MaxItems) }
  return @($all)
}

function ConvertTo-SonarItems($issues, $hotspots) {
  $out = @()
  foreach ($i in @($issues | Where-Object { $_ })) {
    $out += [pscustomobject]@{ Level = (Get-SonarLevel $i); Kind = 'issue'; Rule = "$($i.rule)"; File = (Get-SonarFile "$($i.component)"); Line = [int]("0" + "$($i.line)"); Message = "$($i.message)"; Key = "$($i.key)" }
  }
  foreach ($h in @($hotspots | Where-Object { $_ })) {
    $out += [pscustomobject]@{ Level = 'High'; Kind = 'hotspot'; Rule = "$($h.ruleKey)"; File = (Get-SonarFile "$($h.component)"); Line = [int]("0" + "$($h.line)"); Message = "$($h.message)"; Key = "$($h.key)" }
  }
  return $out
}

function Get-SonarCounts($items) {
  $c = [ordered]@{ High = 0; Medium = 0; Low = 0 }
  foreach ($i in @($items)) { if ($i) { $c[$i.Level]++ } }
  return $c
}

# Grouped by file; files with the worst issues first, then by name; inside a file by level, then line.
function Format-SonarMarkdown($items, [string]$project, [string]$scope) {
  $items = @($items | Where-Object { $_ })
  $c = Get-SonarCounts $items
  $lines = @("# Sonar issues: $project$scope", '', "High: $($c.High), Medium: $($c.Medium), Low: $($c.Low)", '')
  if ($items.Count -eq 0) { return (($lines + 'No open issues.') -join "`n") + "`n" }
  $groups = $items | Group-Object File | Sort-Object @{ Expression = { ($_.Group | ForEach-Object { $script:LevelOrder[$_.Level] } | Measure-Object -Minimum).Minimum } }, Name
  foreach ($g in $groups) {
    $name = $g.Name; if (-not $name) { $name = '(project)' }
    $lines += "## $name"
    foreach ($i in ($g.Group | Sort-Object @{ Expression = { $script:LevelOrder[$_.Level] } }, Line)) {
      $lines += "- $($i.Level) $($i.Rule) line $($i.Line): $($i.Message) ($($i.Key))"
    }
    $lines += ''
  }
  return ($lines -join "`n")
}

function Write-SonarReport($items, [string]$outDir, [string]$project, [string]$scope) {
  New-Item -ItemType Directory -Force $outDir | Out-Null
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  $json = ConvertTo-Json -InputObject @($items) -Depth 4
  [IO.File]::WriteAllText((Join-Path $outDir 'issues.json'), $json, $utf8)
  [IO.File]::WriteAllText((Join-Path $outDir 'issues.md'), (Format-SonarMarkdown $items $project $scope), $utf8)
}

function Invoke-SonarIssues([scriptblock]$Fetch, [string]$project, [int]$pr, [string]$branch, [string]$baseUrl) {
  $scope = Get-SonarScope $pr $branch
  $issues = Get-SonarPages $Fetch "$baseUrl/api/issues/search?componentKeys=$project&resolved=false$scope" 'issues'
  $hotspots = Get-SonarPages $Fetch "$baseUrl/api/hotspots/search?projectKey=$project&status=TO_REVIEW$scope" 'hotspots'
  return ConvertTo-SonarItems $issues $hotspots
}

if ($LoadOnly) { return }

try {
  $fetch = { param($url) Invoke-RestMethod -Uri $url -Method Get -TimeoutSec 60 -ErrorAction Stop }
  $items = Invoke-SonarIssues $fetch $Project $PullRequest $Branch $BaseUrl
  $scope = ''
  if ($PullRequest -gt 0) { $scope = " (pull request $PullRequest)" } elseif ($Branch) { $scope = " (branch $Branch)" }
  Write-SonarReport $items $OutDir $Project $scope
  $c = Get-SonarCounts $items
  Write-Host "Sonar: High $($c.High), Medium $($c.Medium), Low $($c.Low) -> $OutDir\issues.md"
  exit 0
} catch {
  Write-Host "Sonar issues could not be read: $($_.Exception.Message)"
  exit 1
}
