# WIN2d: installs each offline shop PC on this machine without windows and uses it: services, the POS and its first-start
# page, sign in, the answer to a searching till, Back up now, a repair, removing it and getting the bills back.
param([Parameter(Mandatory)][string]$Folder)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:ProgramData 'AllInOnePOS'

function Run([string]$File, [string]$Arguments, [int]$Expected = 0) {
  $process = Start-Process $File -ArgumentList $Arguments -PassThru
  if (-not $process.WaitForExit(900000)) { $process.Kill(); throw "$File did not finish within 15 minutes" }
  if ($process.ExitCode -ne $Expected) { throw "$File ended with code $($process.ExitCode)" }
}

# Whatever goes wrong: what the installer, the database and the POS wrote, the services, and the last errors of Windows.
trap {
  Write-Host "Failed: $_"
  foreach ($file in @(Get-ChildItem "$data\logs" -File -ErrorAction SilentlyContinue)) {
    Write-Host "---- $($file.Name)"
    Get-Content $file.FullName -Tail 60 -ErrorAction SilentlyContinue | Out-Host
  }
  Get-CimInstance Win32_Service -Filter "Name LIKE 'AllInOnePOS%'" | Select-Object Name, State, ExitCode, PathName | Format-List | Out-Host
  Get-WinEvent -FilterHashtable @{ LogName = 'Application', 'System'; StartTime = (Get-Date).AddMinutes(-20); Level = 1, 2 } -ErrorAction SilentlyContinue |
    Select-Object -First 15 | ForEach-Object { Write-Host "$($_.TimeCreated) $($_.ProviderName): $($_.Message)" }
  break
}
function Expect($What, $Expected, $Got) { if ("$Got" -ne "$Expected") { throw "${What}: expected $Expected, got $Got" } }
function Code([scriptblock]$Call) { try { (& $Call).StatusCode } catch { [int]$_.Exception.Response.StatusCode } }

$list = Get-Content (Join-Path $Folder 'windows.json') -Raw | ConvertFrom-Json
$shops = @($list.installers | Where-Object shop)
Expect 'Shop PC installers' 2 $shops.Count
foreach ($shop in $shops) {
  $setup = (Resolve-Path (Join-Path $Folder $shop.file)).Path
  Expect "windows.json for $($shop.file)" $shop.sha256 (Get-FileHash $setup -Algorithm SHA256).Hash.ToLowerInvariant()
  $program = Join-Path $env:ProgramFiles "AllInOnePOS.$($shop.edition.Substring(0, 1).ToUpper())$($shop.edition.Substring(1)).Shop"
  $silent = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /open=no'

  $clock = [Diagnostics.Stopwatch]::StartNew()
  Run $setup $silent
  Write-Host "$($shop.edition): installed in $([int]$clock.Elapsed.TotalSeconds) seconds"
  $site = (Get-Content "$program\address.txt" -Raw).Trim()
  foreach ($name in 'AllInOnePOS-Database', 'AllInOnePOS') {
    $service = Get-CimInstance Win32_Service -Filter "Name='$name'"
    Expect "$name state" 'Running' $service.State
    Expect "$name start" 'Auto' $service.StartMode
    Expect "$name account" 'NT AUTHORITY\NetworkService' $service.StartName
  }

  # The first start: the screens, the page that asks for the shop, and the owner. A second time there is no such page.
  Expect 'version' $list.version (Invoke-RestMethod "$site/api/about").version
  if ((Invoke-WebRequest "$site/").Content -notmatch '<div id="root">') { throw 'The POS page is not there' }
  $types = (Invoke-RestMethod "$site/api/setup").types
  Expect 'grocery offered' ($shop.edition -eq 'grocery') ($types -contains 'grocery')
  $owner = @{ restaurantName = 'Test shop'; outletType = $types[0]; ownerName = 'Asha'; ownerEmail = 'asha@example.com'; ownerPassword = 'Shop#12345' }
  Invoke-RestMethod "$site/api/setup" -Method Post -ContentType 'application/json' -Body ($owner | ConvertTo-Json) | Out-Null
  Expect 'set-up page afterwards' 404 (Code { Invoke-WebRequest "$site/api/setup" })
  $signIn = @{ email = 'asha@example.com'; password = 'Shop#12345' } | ConvertTo-Json
  $login = { Invoke-WebRequest "$site/api/auth/login" -Method Post -ContentType 'application/json' -Body $signIn -SessionVariable Script:session }
  Expect 'sign in' 200 (Code $login)
  Expect 'the business' 1 (Invoke-RestMethod "$site/api/auth/me" -WebSession $session).tenantId
  $wrong = @{ email = 'asha@example.com'; password = 'wrong' } | ConvertTo-Json
  Expect 'a wrong password' 401 (Code { Invoke-WebRequest "$site/api/auth/login" -Method Post -ContentType 'application/json' -Body $wrong })

  # A till that looks for the shop PC.
  $udp = [Net.Sockets.UdpClient]::new()
  $udp.Client.ReceiveTimeout = 5000
  $question = [Text.Encoding]::ASCII.GetBytes('AllInOnePOS?')
  $udp.Send($question, $question.Length, '127.0.0.1', 47815) | Out-Null
  $from = [Net.IPEndPoint]::new([Net.IPAddress]::Any, 0)
  Expect 'the answer to a till' 'Test shop' ([Text.Encoding]::UTF8.GetString($udp.Receive([ref]$from)) | ConvertFrom-Json).name
  $udp.Dispose()

  # The bills are only for administrators and the services.
  $readers = (Get-Acl $data).Access | Where-Object { $_.IdentityReference -match 'Users$|Everyone' }
  if ($readers) { throw 'Every user of this PC can read the shop data' }

  # Back up now: a new backup within 3 minutes. The POS makes its first one by itself a few seconds after it started, maybe before
  # the shop had its owner. That one is left out here: restored, it knows no sign-in (this stopped the installers of v3.2.4).
  $dumps = { @(Get-ChildItem "$data\backups" -Filter 'pos-*.dump' -ErrorAction SilentlyContinue | Sort-Object Name) }
  foreach ($try in 1..60) { if ((& $dumps).Count -gt 0) { break }; Start-Sleep -Seconds 1 }
  $first = @((& $dumps).Name)
  if ($first.Count -eq 0) { throw 'The POS made no first backup by itself' }
  Set-Content "$data\update\backup-request" 'now'
  foreach ($try in 1..180) {
    $backup = & $dumps | Where-Object { $_.Name -notin $first } | Select-Object -Last 1
    if ($backup -and -not (Test-Path "$data\update\backup-request")) { break }
    Start-Sleep -Seconds 1
  }
  if (-not $backup) { throw 'Back up now made no backup' }
  & "$program\$($list.version)\server\pos-shop.exe" restore $backup.FullName
  Expect 'restore' 0 $LASTEXITCODE
  Expect 'sign in after the restore' 200 (Code $login)

  # The same installer again repairs; removing keeps the bills; installing again brings them back.
  Run $setup $silent
  Expect 'sign in after a repair' 200 (Code $login)
  $uninstall = { Run (Get-ChildItem "$program\uninstall\unins*.exe" | Select-Object -First 1).FullName '/VERYSILENT /SUPPRESSMSGBOXES'; foreach ($try in 1..60) { if (Test-Path $program) { Start-Sleep -Seconds 1 } } }
  & $uninstall
  if (Test-Path $program) { throw 'The program folder is still there' }
  if (Get-Service 'AllInOnePOS*') { throw 'The services are still there' }
  if (-not (Test-Path "$data\database\PG_VERSION")) { throw 'Removing the POS deleted the bills' }
  Run $setup $silent
  Expect 'sign in after installing again' 200 (Code $login)

  # Another edition is refused while this shop is here, and changes nothing.
  $other = $shops | Where-Object edition -ne $shop.edition
  Run (Resolve-Path (Join-Path $Folder $other.file)).Path $silent 11
  Expect 'sign in after the other edition was refused' 200 (Code $login)

  & "$program\$($list.version)\server\pos-shop.exe" uninstall --edition $($shop.edition) --delete-data
  Expect 'removing with the data' 0 $LASTEXITCODE
  if (Test-Path "$data\database") { throw 'The data is still there' }
  & $uninstall
  $rest = Join-Path $env:ProgramFiles "AllInOnePOS.$($other.edition.Substring(0, 1).ToUpper())$($other.edition.Substring(1)).Shop"
  if (Test-Path $rest) { Run (Get-ChildItem "$rest\uninstall\unins*.exe" | Select-Object -First 1).FullName '/VERYSILENT /SUPPRESSMSGBOXES' }
  Write-Host "$($shop.edition) shop PC: everything works"
}
