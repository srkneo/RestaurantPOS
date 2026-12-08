# Tests for scripts/sonar-issues.ps1 (SQ2). Plain Windows PowerShell 5.1, no Pester, no network. Exit 1 on any failure.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sonar\sonar-issues.tests.ps1
$ErrorActionPreference = 'Continue'
$script:failures = 0
function Assert-True([string]$name, $cond) {
  if ($cond) { Write-Host "PASS  $name" } else { Write-Host "FAIL  $name"; $script:failures++ }
}
function Assert-Equal([string]$name, $expected, $actual) {
  if ("$expected" -eq "$actual") { Write-Host "PASS  $name" } else { Write-Host "FAIL  $name (expected '$expected', got '$actual')"; $script:failures++ }
}

$scriptPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'sonar-issues.ps1'
. $scriptPath -LoadOnly
$issuesJson = Get-Content -Raw (Join-Path $PSScriptRoot 'sample-issues.json') | ConvertFrom-Json
$hotspotsJson = Get-Content -Raw (Join-Path $PSScriptRoot 'sample-hotspots.json') | ConvertFrom-Json

# ---------------- level mapping ----------------
$items = ConvertTo-SonarItems $issuesJson.issues $hotspotsJson.hotspots
$byKey = @{}; foreach ($i in $items) { $byKey[$i.Key] = $i }
Assert-Equal 'impact HIGH -> High (old severity MAJOR ignored)' 'High' $byKey['AY-1'].Level
Assert-Equal 'impact LOW -> Low' 'Low' $byKey['AY-2'].Level
Assert-Equal 'impact MEDIUM -> Medium (old CRITICAL ignored)' 'Medium' $byKey['AY-3'].Level
Assert-Equal 'no impacts: old CRITICAL -> High' 'High' $byKey['AY-4'].Level
Assert-Equal 'impact INFO -> Low' 'Low' $byKey['AY-5'].Level
Assert-Equal 'security hotspot -> High' 'High' $byKey['HS-1'].Level
Assert-Equal 'hotspot kind' 'hotspot' $byKey['HS-1'].Kind
Assert-Equal 'old BLOCKER -> High' 'High' (Get-SonarLevel ([pscustomobject]@{ severity = 'BLOCKER' }))
Assert-Equal 'old MAJOR -> Medium' 'Medium' (Get-SonarLevel ([pscustomobject]@{ severity = 'MAJOR' }))
Assert-Equal 'old MINOR -> Low' 'Low' (Get-SonarLevel ([pscustomobject]@{ severity = 'MINOR' }))
Assert-Equal 'impact BLOCKER -> High' 'High' (Get-SonarLevel ([pscustomobject]@{ impacts = @([pscustomobject]@{ severity = 'BLOCKER' }) }))
Assert-Equal 'worst impact wins' 'High' (Get-SonarLevel ([pscustomobject]@{ impacts = @([pscustomobject]@{ severity = 'LOW' }, [pscustomobject]@{ severity = 'HIGH' }) }))

# ---------------- file and line ----------------
Assert-Equal 'project prefix removed from file' 'Modules/Billing/BillService.cs' $byKey['AY-1'].File
Assert-Equal 'line kept' 334 $byKey['AY-1'].Line
Assert-Equal 'missing line -> 0' 0 $byKey['AY-5'].Line
$c = Get-SonarCounts $items
Assert-Equal 'counts High' 3 $c.High
Assert-Equal 'counts Medium' 1 $c.Medium
Assert-Equal 'counts Low' 2 $c.Low

# ---------------- scope ----------------
Assert-Equal 'pull request scope' '&pullRequest=12' (Get-SonarScope 12 '')
Assert-Equal 'branch scope' '&branch=master' (Get-SonarScope 0 'master')
Assert-Equal 'no scope' '' (Get-SonarScope 0 '')

# ---------------- paging ----------------
$script:urls = @()
$fake = {
  param($url)
  $script:urls += $url
  $p = [int]([regex]::Match($url, '[?&]p=(\d+)').Groups[1].Value)
  $n = [math]::Min(500, 1200 - ($p - 1) * 500)
  $list = @(); for ($k = 0; $k -lt $n; $k++) { $list += [pscustomobject]@{ key = "K$p-$k"; rule = 'r'; component = 'x:a.cs'; line = 1; message = 'm'; severity = 'MINOR' } }
  [pscustomobject]@{ paging = [pscustomobject]@{ total = 1200 }; issues = $list }
}
$all = Get-SonarPages $fake 'https://example.test/api/issues/search?componentKeys=p&resolved=false' 'issues'
Assert-Equal 'paging: all 1200 read' 1200 @($all).Count
Assert-Equal 'paging: 3 pages' 3 $script:urls.Count
Assert-True 'paging: page size 500' ($script:urls[0] -match '&ps=500&p=1$')

$script:calls = 0
$big = {
  param($url)
  $script:calls++
  $list = @(); for ($k = 0; $k -lt 500; $k++) { $list += [pscustomobject]@{ key = "B$k" } }
  [pscustomobject]@{ paging = [pscustomobject]@{ total = 25000 }; issues = $list }
}
$capped = Get-SonarPages $big 'https://example.test/api/issues/search?x=1' 'issues'
Assert-Equal 'paging: capped at 10000' 10000 @($capped).Count
Assert-Equal 'paging: stops after 20 pages' 20 $script:calls

$script:urls = @()
$capture = { param($url) $script:urls += $url; [pscustomobject]@{ paging = [pscustomobject]@{ total = 0 }; issues = @(); hotspots = @() } }
$none = Invoke-SonarIssues $capture 'srkneo_RestaurantPOS' 7 '' 'https://sonarcloud.io'
Assert-Equal 'empty project: no items' 0 @($none | Where-Object { $_ }).Count
Assert-True 'issues url has pull request and unresolved' (($script:urls | Where-Object { $_ -match '/api/issues/search\?componentKeys=srkneo_RestaurantPOS&resolved=false&pullRequest=7&ps=500&p=1' }).Count -eq 1)
Assert-True 'hotspots url to review' (($script:urls | Where-Object { $_ -match '/api/hotspots/search\?projectKey=srkneo_RestaurantPOS&status=TO_REVIEW&pullRequest=7' }).Count -eq 1)

# ---------------- markdown and files ----------------
$md = Format-SonarMarkdown $items 'srkneo_RestaurantPOS' ''
Assert-True 'markdown: counts line' ($md -match 'High: 3, Medium: 1, Low: 2')
$order = @([regex]::Matches($md, '(?m)^## (.+)$') | ForEach-Object { $_.Groups[1].Value })
Assert-Equal 'markdown: 4 files' 4 $order.Count
Assert-Equal 'markdown: worst files first, then by name' 'Modules/Billing/BillService.cs' $order[0]
Assert-Equal 'markdown: medium-only file last' 'ClientApp/ClientApp/src/pages/POSMenu.jsx' $order[3]
Assert-True 'markdown: High before Low in a file' ($md.IndexOf('(AY-1)') -lt $md.IndexOf('(AY-2)'))
Assert-True 'markdown: line format' ($md -match '- High csharpsquid:S2259 line 334: .+ \(AY-1\)')
Assert-True 'markdown: empty says no open issues' ((Format-SonarMarkdown @() 'p' '') -match 'No open issues\.')

$tmp = Join-Path $env:TEMP ("sonar-test-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
Write-SonarReport $items $tmp 'srkneo_RestaurantPOS' ''
Assert-True 'files: issues.json written' (Test-Path (Join-Path $tmp 'issues.json'))
Assert-True 'files: issues.md written' (Test-Path (Join-Path $tmp 'issues.md'))
$back = Get-Content -Raw (Join-Path $tmp 'issues.json') | ConvertFrom-Json
Assert-Equal 'files: json has every item' 6 @($back).Count
Write-SonarReport @() $tmp 'p' ''
$back = Get-Content -Raw (Join-Path $tmp 'issues.json') | ConvertFrom-Json
Assert-Equal 'files: empty json array' 0 @($back | Where-Object { $_ }).Count
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

# ---------------- never a token ----------------
$src = Get-Content -Raw $scriptPath
Assert-True 'script never uses a token' (-not ($src -match '(?i)SONAR_TOKEN|Authorization|-Headers'))

if ($script:failures -gt 0) { Write-Host "$($script:failures) test(s) FAILED"; exit 1 }
Write-Host "All sonar-issues tests passed"
exit 0
