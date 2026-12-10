# Tests for scripts/fix-bug.ps1 (BUGFIX1c). Plain Windows PowerShell 5.1, no Pester. Exit 1 on any failure.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\fix-bug\fix-bug.tests.ps1
# No Aider, GitHub or Telegram: everything runs on temp folders with -DryRun / -NoAider. ASCII only.
$ErrorActionPreference = 'Continue'
$fixBug = Join-Path (Split-Path $PSScriptRoot -Parent) 'fix-bug.ps1'
$tmp = Join-Path $env:TEMP ("fixbug-test-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
$script:failures = 0

function Assert-True([string]$name, $cond) {
  if ($cond) { Write-Host "PASS  $name" } else { Write-Host "FAIL  $name"; $script:failures++ }
}
function Assert-Equal([string]$name, $expected, $actual) {
  if ("$expected" -eq "$actual") { Write-Host "PASS  $name" } else { Write-Host "FAIL  $name (expected '$expected', got '$actual')"; $script:failures++ }
}
function New-TextFile([string]$path, [string]$text) {
  New-Item -ItemType Directory -Force (Split-Path $path -Parent) | Out-Null
  [IO.File]::WriteAllText($path, $text)
}

# Load the functions only (the script does not run its main part when dot-sourced).
. $fixBug -DryRun -NoAider -QueueDir (Join-Path $tmp 'queue') -BugsDir (Join-Path $tmp 'bugs') -WorkRoot $tmp -LogFile (Join-Path $tmp 'fix-bug.log') -Id 'unit'

$bullet = [string][char]0x2022
$warn = [string][char]0x26A0

# ---------------- parsing ----------------
$oldAlert = "$warn AllInOne POS: 2 error(s) in the last minute`n`n$bullet Error in POSSystem.Billing.BillService: Could not save bill | DbUpdateException: An error occurred while saving the entity changes.`n`n$bullet Error in Microsoft.AspNetCore.Server.Kestrel: Connection reset"
$p = ConvertFrom-BugText $oldAlert
Assert-Equal 'old alert: kind' 'alert' $p.Kind
Assert-Equal 'old alert: category' 'POSSystem.Billing.BillService' $p.Category
Assert-Equal 'old alert: exception type' 'DbUpdateException' $p.ExceptionType
Assert-Equal 'old alert: message' 'Could not save bill' $p.Message
Assert-Equal 'old alert: no frames' 0 @($p.Frames).Count

$newAlert = "$warn AllInOne POS: 1 error(s) in the last minute`n`n$bullet Error in POSSystem.Billing.BillService: Could not save bill | DbUpdateException: duplicate key`n  where: Modules/Billing/BillService.cs:334 SaveBill < Modules/Billing/BillEndpoints.cs:110 < Shared/AuthSetup.cs:118`n  request: POST /api/bills/12/pay?phone=9876543210  id: 0HN8ABC:00000002  v2.5.6"
$p = ConvertFrom-BugText $newAlert
Assert-Equal 'where: three frames' 3 @($p.Frames).Count
Assert-Equal 'where: first file' 'Modules/Billing/BillService.cs' $p.Frames[0].File
Assert-Equal 'where: first line' 334 $p.Frames[0].Line
Assert-Equal 'where: first method' 'SaveBill' $p.Frames[0].Method
Assert-Equal 'where: third file without method' 'Shared/AuthSetup.cs' $p.Frames[2].File
Assert-Equal 'request: method' 'POST' $p.HttpMethod
Assert-Equal 'request: path without query string' '/api/bills/12/pay' $p.Path
Assert-Equal 'request: id' '0HN8ABC:00000002' $p.RequestId
Assert-Equal 'request: version' '2.5.6' $p.Version

$failedIn = "Error in POSSystem.Inventory.StockService: Stock went negative | InvalidOperationException: Not enough stock`nFailed in: Modules/Inventory/Stock.cs:88 TakeStock`nCalled by: Modules/Orders/OrderService.cs:210 Place < Modules/Orders/OrderEndpoints.cs:55"
$p = ConvertFrom-BugText $failedIn
Assert-Equal 'failed in/called by: three frames' 3 @($p.Frames).Count
Assert-Equal 'failed in: first file' 'Modules/Inventory/Stock.cs' $p.Frames[0].File
Assert-Equal 'called by: second method' 'Place' $p.Frames[1].Method
Assert-Equal 'failed in: exception' 'InvalidOperationException' $p.ExceptionShort

$p = ConvertFrom-BugText "Error in POSSystem.Billing.BillService: x | NullReferenceException: y`nwhere: POSSystem.Billing.BillService.SaveBill < POSSystem.Billing.BillEndpoints.Pay"
Assert-Equal 'frame without line info: type' 'POSSystem.Billing.BillService' $p.Frames[0].Type
Assert-Equal 'frame without line info: method' 'SaveBill' $p.Frames[0].Method
Assert-True 'frame without line info: no file' (-not $p.Frames[0].File)

$p = ConvertFrom-BugText "System.InvalidOperationException: boom`n   at POSSystem.Billing.DayCloseService.Close(Int32 id) in E:\Projects\RestaurantPOS\Modules\Billing\DayCloseService.cs:line 77"
Assert-Equal 'stack trace: file' 'Modules/Billing/DayCloseService.cs' $p.Frames[0].File
Assert-Equal 'stack trace: line' 77 $p.Frames[0].Line

$p = ConvertFrom-BugText "Z report shows the wrong total"
Assert-Equal 'sentence: kind' 'sentence' $p.Kind
Assert-Equal 'sentence: no frames' 0 @($p.Frames).Count
Assert-True 'sentence: no exception' (-not $p.ExceptionType)

# ---------------- locating (fake repo, no module-map.json yet) ----------------
$fake = Join-Path $tmp 'repo'
New-TextFile "$fake\Modules\Billing\BillService.cs" "namespace POSSystem.Billing { public class BillService { } }"
New-TextFile "$fake\Modules\Billing\BillEndpoints.cs" "namespace POSSystem.Billing { static class BillEndpoints { static void Map(object app) { var x = `"/api/bills/{id}/pay`"; } } }"
New-TextFile "$fake\Modules\Billing\DayCloseService.cs" "namespace POSSystem.Billing { public class DayCloseService { } }"
New-TextFile "$fake\Modules\Menu\MenuEndpoints.cs" "namespace POSSystem.Menu { public class MenuItemService { } static class MenuEndpoints { const string P = `"/api/menu`"; } }"
New-TextFile "$fake\Modules\Inventory\Stock.cs" "namespace POSSystem.Inventory { public class StockService { } }"
New-TextFile "$fake\Shared\AppDbContext.cs" "namespace POSSystem.Data { public partial class AppDbContext { } }"
New-TextFile "$fake\ClientApp\ClientApp\src\components\StockPage.jsx" "export default function StockPage() { return null }"
New-TextFile "$fake\CONVENTIONS.md" "# rules"
$map = Get-ModuleMap $fake
Assert-True 'fallback map: built from folders' ($map.Source -like 'folders*')
Assert-True 'fallback map: Billing has /api/bills' ((@($map.Entries | Where-Object { $_.Module -eq 'Billing' })[0].ApiPrefixes) -contains '/api/bills')

$p = ConvertFrom-BugText "Error in POSSystem.Billing.BillService: x | InvalidOperationException: y`nwhere: Modules/Inventory/Stock.cs:5 Take"
$loc = Find-BugModule $p $map $fake
Assert-Equal 'frame file wins over category' 'Inventory' $loc.Entry.Module

$p = ConvertFrom-BugText "Error in POSSystem.Menu.MenuItemService: could not save the bill total | InvalidOperationException: y"
$loc = Find-BugModule $p $map $fake
Assert-Equal 'category wins over keywords' 'Menu' $loc.Entry.Module
Assert-True 'category: reason says category' ($loc.Reason -like 'category*')

$p = ConvertFrom-BugText "Error in POSSystem.Data.AppDbContext: save failed | DbUpdateException: y"
$loc = Find-BugModule $p $map $fake
Assert-Equal 'category class in Shared' 'Shared' $loc.Entry.Module

$p = ConvertFrom-BugText "Error in Microsoft.AspNetCore.Diagnostics.ExceptionHandlerMiddleware: unhandled | NullReferenceException: y`nrequest: GET /api/menu/5  id: abc  v2.5.6"
$loc = Find-BugModule $p $map $fake
Assert-Equal 'API path when category is not ours' 'Menu' $loc.Entry.Module

$loc = Find-BugModule (ConvertFrom-BugText "Z report wrong total") $map $fake
Assert-Equal 'keywords: Z report wrong total' 'Billing' $loc.Entry.Module

$loc = Find-BugModule (ConvertFrom-BugText "xyzzy plugh frobnicate") $map $fake
Assert-True 'unknown text: no module' ($null -eq $loc)

$sel = Select-BugFiles (ConvertFrom-BugText "Error in POSSystem.Billing.BillService: x | InvalidOperationException: y`nwhere: Modules/Billing/BillService.cs:1 A < Modules/Missing.cs:2") (Find-BugModule (ConvertFrom-BugText "where: Modules/Billing/BillService.cs:1 A") $map $fake) 'backend' $fake
Assert-Equal 'files: frame file first' 'Modules/Billing/BillService.cs' $sel[0]
Assert-True 'files: at most 4, only existing' ($sel.Count -le 4 -and -not ($sel -contains 'Modules/Missing.cs'))

$sp = ConvertFrom-BugText "Stock page shows the wrong unit"
$sl = Find-BugModule $sp $map $fake
Assert-Equal 'screen sentence: frontend test' 'frontend' (Get-BugKind $sp $sl $fake)

# With docs/module-map.json (BUGFIX1b) the map decides.
$fake2 = Join-Path $tmp 'repo2'
New-TextFile "$fake2\Modules\Billing\DayCloseService.cs" "namespace POSSystem.Billing { public class DayCloseService { } }"
New-TextFile "$fake2\Modules\Menu\MenuEndpoints.cs" "namespace POSSystem.Menu { }"
New-TextFile "$fake2\docs\module-map.json" '[{"module":"Billing","folder":"Modules/Billing","namespaces":["POSSystem.Billing"],"apiPrefixes":["/api/bills"],"files":["Modules/Billing/DayCloseService.cs"],"tests":[],"frontend":[],"keywords":["z report","day report"]},{"module":"Menu","folder":"Modules/Menu","namespaces":["POSSystem.Menu"],"apiPrefixes":["/api/menu"],"files":["Modules/Menu/MenuEndpoints.cs"],"tests":[],"frontend":[],"keywords":["dish"]}]'
$map2 = Get-ModuleMap $fake2
Assert-Equal 'module-map.json: used' 'docs/module-map.json' $map2.Source
Assert-Equal 'module-map.json: Day report keyword' 'Billing' (Find-BugModule (ConvertFrom-BugText "Day report total is wrong") $map2 $fake2).Entry.Module
Assert-Equal 'module-map.json: dish keyword' 'Menu' (Find-BugModule (ConvertFrom-BugText "dish price wrong") $map2 $fake2).Entry.Module

# ---------------- the reproduce check ----------------
Assert-True 'repro: passing test is not a reproduction' (-not (Test-ReproOk 'Passed!' 0 $null).Ok)
Assert-True 'repro: compile error is not a reproduction' (-not (Test-ReproOk 'error CS1002: ; expected' 1 $null).Ok)
$pa = ConvertFrom-BugText "Error in POSSystem.Billing.BillService: x | DbUpdateException: y"
Assert-True 'repro: other exception is not enough' (-not (Test-ReproOk 'Failed X [1 ms] System.InvalidOperationException: z' 1 $pa).Ok)
Assert-True 'repro: same exception counts' (Test-ReproOk 'Failed X [1 ms] Microsoft.EntityFrameworkCore.DbUpdateException: z' 1 $pa).Ok
Assert-True 'title: at most 60 characters' ((Get-BugTitle (ConvertFrom-BugText ("x" * 200))).Length -le 60)

# ---------------- the guard: a changed test file in the fix step is put back ----------------
$g = Join-Path $tmp 'guard'
New-TextFile "$g\Modules\Billing\BillService.cs" "class A { }"
New-TextFile "$g\Modules\Menu\Other.cs" "class B { }"
New-TextFile "$g\RestaurantPOS.Tests\Bugs\Bug1Tests.cs" "class T { }"
[void](Invoke-Cmd $g "git init -q")
[void](Invoke-Cmd $g "git config user.email t@example.com")
[void](Invoke-Cmd $g "git config user.name test")
[void](Invoke-Cmd $g "git add -A")
[void](Invoke-Cmd $g "git commit -qm base")
[IO.File]::WriteAllText("$g\Modules\Billing\BillService.cs", "class A { int fixedIt; }")
[IO.File]::WriteAllText("$g\RestaurantPOS.Tests\Bugs\Bug1Tests.cs", "class T { /* weakened */ }")
[IO.File]::WriteAllText("$g\Modules\Menu\Other.cs", "class B { int notAllowed; }")
New-TextFile "$g\ClientApp\ClientApp\src\bugs\New.test.jsx" "test('x', () => {})"
$r = Invoke-TestGuard -WorkDir $g -Allowed @('Modules/Billing/BillService.cs') -BlockTests
Assert-True 'guard: try rejected' $r.Rejected
Assert-Equal 'guard: changed test file put back' 'class T { }' ([IO.File]::ReadAllText("$g\RestaurantPOS.Tests\Bugs\Bug1Tests.cs").Trim())
Assert-True 'guard: new test file removed' (-not (Test-Path "$g\ClientApp\ClientApp\src\bugs\New.test.jsx"))
Assert-Equal 'guard: file outside the allowed list put back' 'class B { }' ([IO.File]::ReadAllText("$g\Modules\Menu\Other.cs").Trim())
Assert-Equal 'guard: the allowed fix is kept' 'class A { int fixedIt; }' ([IO.File]::ReadAllText("$g\Modules\Billing\BillService.cs").Trim())
$r = Invoke-TestGuard -WorkDir $g -Allowed @('Modules/Billing/BillService.cs') -BlockTests
Assert-True 'guard: clean try is not rejected' (-not $r.Rejected)

# ---------------- waiting for the queue ----------------
$q = Join-Path $tmp 'q'
New-Item -ItemType Directory -Force $q | Out-Null
$noLock = Join-Path $tmp 'no-runner.lock'
$sw = [Diagnostics.Stopwatch]::StartNew()
Assert-True 'queue: empty queue -> go at once' (Wait-ForQueue $q 1 5 $noLock)
Assert-True 'queue: empty queue did not wait' ($sw.Elapsed.TotalSeconds -lt 2)
New-TextFile "$q\v2.5-0X1-task.txt" "branch: x"
$sw = [Diagnostics.Stopwatch]::StartNew()
Assert-True 'queue: task file present -> waits, then gives up' (-not (Wait-ForQueue $q 1 2 $noLock))
Assert-True 'queue: it really waited' ($sw.Elapsed.TotalSeconds -ge 2)
Remove-Item "$q\v2.5-0X1-task.txt" -Force
$liveLock = Join-Path $tmp 'runner.lock'
Set-Content $liveLock $PID
Assert-True 'queue: runner2 running (live runner.lock) -> waits' (-not (Wait-ForQueue $q 1 1 $liveLock))
Set-Content $liveLock '999999'
Assert-True 'queue: stale runner.lock is ignored' (Wait-ForQueue $q 1 1 $liveLock)

# ---------------- whole script: unknown text stops at "locate" with HANDOFF, lock removed ----------------
$ps = (Get-Process -Id $PID).Path
$bugs = Join-Path $tmp 'bugs-run'
$q2 = Join-Path $tmp 'q2'
& $ps -NoProfile -ExecutionPolicy Bypass -File $fixBug -Text "xyzzy plugh frobnicate" -DryRun -Repo $fake -QueueDir $q2 -BugsDir $bugs -WorkRoot $tmp -LogFile (Join-Path $tmp 'run.log') -RunnerLock $noLock -Id 'run1' | Out-Null
Assert-Equal 'run: exit code 1 when it cannot locate' 1 $LASTEXITCODE
Assert-True 'run: HANDOFF copy in tasks\bugs' (Test-Path (Join-Path $bugs 'run1.md'))
Assert-True 'run: HANDOFF says locate' ((Test-Path (Join-Path $bugs 'run1.md')) -and ([IO.File]::ReadAllText((Join-Path $bugs 'run1.md')) -match 'Stopped at: locate'))
Assert-True 'run: HANDOFF in the bug folder' (Test-Path (Join-Path $tmp 'pos-bug-run1\HANDOFF.md'))
Assert-True 'run: bugfix.lock removed' (-not (Test-Path (Join-Path $q2 'bugfix.lock')))

# Dry run on a real alert: context.md names the module and the file.
& $ps -NoProfile -ExecutionPolicy Bypass -File $fixBug -Text $newAlert -DryRun -Repo $fake -QueueDir $q2 -BugsDir $bugs -WorkRoot $tmp -LogFile (Join-Path $tmp 'run.log') -RunnerLock $noLock -Id 'run2' | Out-Null
Assert-Equal 'dry run: exit code 0' 0 $LASTEXITCODE
$ctx = Join-Path $tmp 'pos-bug-run2\context.md'
Assert-True 'dry run: context.md written' (Test-Path $ctx)
Assert-True 'dry run: context names Billing and BillService.cs' ((Test-Path $ctx) -and ([IO.File]::ReadAllText($ctx) -match 'Module: Billing') -and ([IO.File]::ReadAllText($ctx) -match 'Modules/Billing/BillService.cs'))
Assert-True 'dry run: bugfix.lock removed' (-not (Test-Path (Join-Path $q2 'bugfix.lock')))

# ---------------- BUGFIX1d3: browser alert parsing, source map resolution and no-maps fallback ----------------
$brChrome = @"
Error in BrowserErrors: TypeError: Cannot read properties of undefined (reading 'price') on /pos (error) v2.5.8
  at addItem (https://shop.example.com/assets/index-abc123.js:1:23456)
  at render (https://shop.example.com/assets/index-abc123.js:1:11)
  request: POST /api/client-errors  id: br-1  v2.5.8
"@
$pc = ConvertFrom-BugText $brChrome
Assert-Equal 'browser chrome: category BrowserErrors' 'BrowserErrors' $pc.Category
Assert-Equal 'browser chrome: TypeError' 'TypeError' $pc.ExceptionShort
Assert-Equal 'browser chrome: version 2.5.8' '2.5.8' $pc.Version
Assert-Equal 'browser chrome: page path /pos' '/pos' $pc.PagePath
Assert-Equal 'browser chrome: 2 JS stack lines' 2 @($pc.JsStackLines).Count
Assert-True 'browser chrome: marked IsBrowser' $pc.IsBrowser

$brFirefox = @"
Error in BrowserErrors: ReferenceError: qty is not defined on /pos (error) v2.5.8
  addItem@https://shop.example.com/assets/index-abc123.js:1:23456
  render@https://shop.example.com/assets/index-abc123.js:1:11
"@
$pf = ConvertFrom-BugText $brFirefox
Assert-Equal 'browser firefox: ReferenceError' 'ReferenceError' $pf.ExceptionShort
Assert-Equal 'browser firefox: 2 JS stack lines' 2 @($pf.JsStackLines).Count

$fakeWeb = Join-Path $tmp 'repo-web'
New-TextFile "$fakeWeb\ClientApp\ClientApp\src\components\POSMenu.jsx" "export function addItem(x) { return x.price; }"
New-TextFile "$fakeWeb\ClientApp\ClientApp\src\components\StockPage.jsx" "export function StockPage() { return null; }"
New-TextFile "$fakeWeb\CONVENTIONS.md" "# rules"

$mapsSrc = Join-Path $tmp 'maps-src'
New-TextFile "$mapsSrc\index-abc123.js.map" '{"version":3,"file":"index-abc123.js","sources":["../../node_modules/react-dom/index.js","../../src/components/POSMenu.jsx"],"names":["render","addItem"],"mappings":"UAiDAA,q5tBCkKAC"}'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$mapsZip = Join-Path $tmp 'maps-2.5.8.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($mapsSrc, $mapsZip)

$bugsWeb = Join-Path $tmp 'bugs-web'
$qWeb = Join-Path $tmp 'q-web'
& $ps -NoProfile -ExecutionPolicy Bypass -File $fixBug -Text $brChrome -MapsDir $mapsZip -DryRun -Repo $fakeWeb -QueueDir $qWeb -BugsDir $bugsWeb -WorkRoot $tmp -LogFile (Join-Path $tmp 'web.log') -RunnerLock $noLock -Id 'web1' | Out-Null
Assert-Equal 'browser mapped chrome: exit 0' 0 $LASTEXITCODE
$ctxWeb1 = [IO.File]::ReadAllText((Join-Path $tmp 'pos-bug-web1\context.md'))
Assert-True 'browser mapped chrome: kind frontend' ($ctxWeb1 -match 'Test kind:\s*frontend')
Assert-True 'browser mapped chrome: resolved POSMenu.jsx:212 addItem' ($ctxWeb1 -match 'ClientApp/ClientApp/src/components/POSMenu\.jsx:212 addItem')
Assert-True 'browser mapped chrome: node_modules skipped' (-not ($ctxWeb1 -match 'node_modules/react-dom'))

& $ps -NoProfile -ExecutionPolicy Bypass -File $fixBug -Text $brFirefox -MapsDir $mapsZip -DryRun -Repo $fakeWeb -QueueDir $qWeb -BugsDir $bugsWeb -WorkRoot $tmp -LogFile (Join-Path $tmp 'web.log') -RunnerLock $noLock -Id 'web2' | Out-Null
Assert-Equal 'browser mapped firefox: exit 0' 0 $LASTEXITCODE
$ctxWeb2 = [IO.File]::ReadAllText((Join-Path $tmp 'pos-bug-web2\context.md'))
Assert-True 'browser mapped firefox: resolved POSMenu.jsx:212' ($ctxWeb2 -match 'ClientApp/ClientApp/src/components/POSMenu\.jsx:212 addItem')
Assert-True 'browser mapped firefox: kind frontend' ($ctxWeb2 -match 'Test kind:\s*frontend')

$emptyMaps = Join-Path $tmp 'empty-maps'
New-Item -ItemType Directory -Force $emptyMaps | Out-Null
& $ps -NoProfile -ExecutionPolicy Bypass -File $fixBug -Text $brChrome -MapsDir $emptyMaps -DryRun -Repo $fakeWeb -QueueDir $qWeb -BugsDir $bugsWeb -WorkRoot $tmp -LogFile (Join-Path $tmp 'web.log') -RunnerLock $noLock -Id 'web3' | Out-Null
Assert-Equal 'browser no-maps fallback: exit 0' 0 $LASTEXITCODE
$ctxWeb3 = [IO.File]::ReadAllText((Join-Path $tmp 'pos-bug-web3\context.md'))
Assert-True 'browser no-maps fallback: note in context.md' ($ctxWeb3 -match 'No source maps available' -and $ctxWeb3 -match 'fell back to message keywords and page path /pos')
Assert-True 'browser no-maps fallback: locates POSMenu.jsx and frontend' ($ctxWeb3 -match 'POSMenu\.jsx' -and $ctxWeb3 -match 'Test kind:\s*frontend')
# ---------------- BUGFIX3: the reproduce check is not fooled ----------------
$pd = ConvertFrom-BugText "Error in POSSystem.Billing.BillCalculator: x | DivideByZeroException: Attempted to divide by zero."
Assert-True 'BUGFIX3 repro negative: exception only in the test name does not count' (-not (Test-ReproOk "Failed RestaurantPOS.Tests.Bugs.BugXTests.Pay_Throws_DivideByZeroException [2 s]`n Expected: OK`n Actual: BadRequest" 1 $pd 'BugXTests' 'Assert.Equal(HttpStatusCode.OK, r.StatusCode);').Ok)
Assert-True 'BUGFIX3 repro: exception in the error message counts' (Test-ReproOk "Failed RestaurantPOS.Tests.Bugs.BugXTests.Pay [2 s]`n Error Message:`n System.DivideByZeroException : Attempted to divide by zero." 1 $pd 'BugXTests' 'Assert.Equal(0m, total);').Ok
Assert-True 'BUGFIX3 repro negative: a test asserting the 500 is refused' (-not (Test-ReproOk 'System.DivideByZeroException' 1 $pd 'BugXTests' 'Assert.Equal(HttpStatusCode.InternalServerError, r.StatusCode);').Ok)
Assert-True 'BUGFIX3 repro negative: Assert.Throws of the bug exception is refused' (-not (Test-ReproOk 'System.DivideByZeroException' 1 $pd 'BugXTests' 'Assert.Throws<DivideByZeroException>(() => X());').Ok)
$pr = ConvertFrom-BugText "$warn AllInOne POS: 1 error(s) in the last minute`n`n$bullet Error in POSSystem.Billing.BillCalculator: x | DivideByZeroException: y`n  request: POST /api/bills/12/pay  id: 0HN8ABC:00000002  v2.5.14"
Assert-True 'BUGFIX3 repro: a 500 from the failing request counts' (Test-ReproOk "Failed BugXTests.Pay [2 s]`n Expected: OK`n Actual: InternalServerError" 1 $pr 'BugXTests' 'Assert.Equal(HttpStatusCode.OK, r.StatusCode);').Ok
Assert-True 'BUGFIX3 repro negative: a BadRequest from the failing request does not count' (-not (Test-ReproOk "Failed BugXTests.Pay [2 s]`n Expected: OK`n Actual: BadRequest" 1 $pr 'BugXTests' 'Assert.Equal(HttpStatusCode.OK, r.StatusCode);').Ok)
$noisy = "a.cs(1,2): warning CS8620: Assert.Equal expected`nx.csproj : warning NU1902: Package`nb.cs(3,4): warning xUnit2013: Do not use Assert.Equal`n  Error Message:`n Expected: OK`n Actual: BadRequest"
$short = Get-ShortOutput $noisy
Assert-True 'BUGFIX3 short output: build warnings dropped' ($short -notmatch 'warning (CS8620|NU1902|xUnit2013)')
Assert-True 'BUGFIX3 short output: Expected/Actual kept' ($short -match 'Expected: OK' -and $short -match 'Actual: BadRequest')

# ---------------- BUGFIX3: drill reverse check ----------------
$dr = Join-Path $tmp 'drill'
New-TextFile "$dr\Calc.cs" "a`nif (total == 0) return;`nb`n"
& git -C $dr -c core.autocrlf=false init -q
& git -C $dr -c core.autocrlf=false add -A
& git -C $dr -c core.autocrlf=false -c user.email=t@t -c user.name=t commit -qm base
[IO.File]::WriteAllText("$dr\Calc.cs", "a`nb`n")
$drPatch = Join-Path $tmp 'drill.patch'
[IO.File]::WriteAllText($drPatch, (((& git -C $dr -c core.autocrlf=false diff) -join "`n") + "`n"))
& git -C $dr -c core.autocrlf=false -c user.email=t@t -c user.name=t commit -qam planted
$saveState = $script:State; $saveDrill = $DrillPatch
$script:State = @{ Worktree = $dr; Dir = $tmp; LastOut = '' }
$DrillPatch = $drPatch
function Invoke-BugTest { if ([IO.File]::ReadAllText("$dr\Calc.cs") -match 'total == 0') { @{ code = 0; out = 'Passed!' } } else { @{ code = 1; out = 'Failed' } } }
Assert-True 'BUGFIX3 drill: a test that passes without the bug counts' (Test-DrillReverse).Ok
Assert-True 'BUGFIX3 drill: the planted bug is back after the check' (-not ([IO.File]::ReadAllText("$dr\Calc.cs") -match 'total == 0'))
function Invoke-BugTest { @{ code = 1; out = 'Failed: Expected OK Actual BadRequest' } }
Assert-True 'BUGFIX3 drill negative: a test that also fails without the bug is refused' (-not (Test-DrillReverse).Ok)
Assert-True 'BUGFIX3 drill negative: the planted bug is back after a refused check' (-not ([IO.File]::ReadAllText("$dr\Calc.cs") -match 'total == 0'))
$script:State = $saveState; $DrillPatch = $saveDrill

# ---------------- BUGFIX4: empty test file, reply saved in the wrong place ----------------
Assert-True 'BUGFIX4 repro negative: no test found is not a passing test' ((Test-ReproOk 'No test matches the given testcase filter' 0 $null).Why -match 'not found')
$rt = Join-Path $tmp 'reply'
$rtFile = "$rt\RestaurantPOS.Tests\Bugs\BugRTests.cs"
New-Item -ItemType Directory -Force (Split-Path $rtFile -Parent) | Out-Null
[IO.File]::WriteAllText($rtFile, '')
$saveState4 = $script:State
$script:State = @{ Worktree = $rt; Dir = $tmp; TestFile = 'RestaurantPOS.Tests/Bugs/BugRTests.cs'; Step = 'reproduce'; Id = 'unit' }
$fence = '```'
$reply = "Added BugRTests.cs to the chat.`n`nRestaurantPOS.Tests/Bugs/BugRTests.cs`n" + $fence + "csharp`nnamespace RestaurantPOS.Tests { public class BugRTests { } }`n" + $fence + "`nTokens: 18k sent"
Assert-True 'BUGFIX4 reply: test taken from the reply when the file is empty' (Restore-TestFromReply $reply)
Assert-True 'BUGFIX4 reply: file has the class' ([IO.File]::ReadAllText($rtFile) -match 'public class BugRTests')
Assert-True 'BUGFIX4 reply negative: a written file is never overwritten' (-not (Restore-TestFromReply ($reply -replace 'BugRTests \{', 'BugRTests { int x;')))
Assert-True 'BUGFIX4 reply negative: the written file kept its content' (-not ([IO.File]::ReadAllText($rtFile) -match 'int x'))
[IO.File]::WriteAllText($rtFile, '')
Assert-True 'BUGFIX4 reply negative: a reply without the file name gives nothing' (-not (Restore-TestFromReply ($fence + "csharp`nclass X {}`n" + $fence)))
$script:State = $saveState4

Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
if ($script:failures -gt 0) { Write-Host "$($script:failures) test(s) FAILED"; exit 1 }
Write-Host "All fix-bug tests passed"
exit 0
