# WIN2c: builds the two offline shop PC installers and adds them to windows.json (run build.ps1 first).
# On a PC: windows\installer\build-shop.ps1 -Version 3.2.2   (needs the .NET 10 SDK, Node 22, Inno Setup, and PostgreSQL 17 or internet)
param([Parameter(Mandatory)][string]$Version, [string]$Out = 'out/installers')
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Not a release number: $Version" }

# The main version of the database. Its files on the shop PCs can only be opened by the same main version.
$postgresMain = 17
$postgresZip = 'https://get.enterprisedb.com/postgresql/postgresql-17.6-1-windows-x64-binaries.zip'

$windows = Split-Path $PSScriptRoot
$root = Split-Path $windows
$work = Join-Path ([IO.Path]::GetTempPath()) "allinone-pos-$Version"
New-Item -ItemType Directory -Force $Out, $work | Out-Null
$Out = (Resolve-Path $Out).Path
$listFile = Join-Path $Out 'windows.json'
if (-not (Test-Path $listFile) -or -not (Test-Path "$work/webview2.exe")) { throw 'Run build.ps1 first' }

function Check([string]$what) { if ($LASTEXITCODE -ne 0) { throw "$what does not build" } }

# 1. The server with the screens, and the set-up tool next to it (they share the .NET files).
$shop = Join-Path $work 'shop'
if (Test-Path $shop) { Remove-Item -Recurse -Force $shop }
dotnet publish "$root/RestaurantPOS.csproj" -c Release -r win-x64 --self-contained -p:DebugType=none -o "$shop/server"; Check 'The server'
dotnet publish "$windows/AllInOnePOS.ShopPc" -c Release --self-contained -p:Version=$Version -p:DebugType=none -o "$shop/server"; Check 'The set-up tool'
Push-Location "$root/ClientApp/ClientApp"
try {
  $env:VITE_APP_VERSION = $Version
  npm ci --no-audit --no-fund; Check 'The screens (npm ci)'
  npm run build -- --outDir "$shop/server/web" --emptyOutDir; Check 'The screens'
}
finally { Pop-Location }
Get-ChildItem "$shop/server/web" -Recurse -Filter *.map | Remove-Item
$key = (Get-Content "$root/deploy/licence-public.key" -Raw) -replace '\s', ''
@{ App = @{ Version = $Version }; Licence = @{ PublicKey = $key }; Shop = @{ WebRoot = 'web'; PgBin = '../pgsql/bin' } } |
  ConvertTo-Json -Depth 4 | Set-Content "$shop/server/shop-build.json" -Encoding utf8

# 2. PostgreSQL: the official Windows build, from this PC when it has the right version (GitHub's machines do), else downloaded.
$postgres = $env:PGROOT
if (-not $postgres -or -not (Test-Path "$postgres/bin/postgres.exe") -or (& "$postgres/bin/postgres.exe" --version) -notmatch " $postgresMain\.") {
  Invoke-WebRequest $postgresZip -OutFile "$work/postgres.zip"
  Expand-Archive "$work/postgres.zip" "$work/postgres" -Force
  $postgres = "$work/postgres/pgsql"
}
New-Item -ItemType Directory -Force "$shop/pgsql/bin" | Out-Null
foreach ($name in 'postgres', 'initdb', 'pg_ctl', 'pg_dump', 'pg_restore', 'createdb', 'dropdb', 'pg_isready', 'psql') { Copy-Item "$postgres/bin/$name.exe" "$shop/pgsql/bin" }
Get-ChildItem "$postgres/bin" -Filter *.dll | Where-Object Name -notlike 'wx*' | Copy-Item -Destination "$shop/pgsql/bin"
Copy-Item "$postgres/lib" "$shop/pgsql/lib" -Recurse
Get-ChildItem "$shop/pgsql/lib" -Recurse -Include *.lib, *.a | Remove-Item
Copy-Item "$postgres/share" "$shop/pgsql/share" -Recurse
foreach ($name in 'doc', 'man', 'locale') { if (Test-Path "$shop/pgsql/share/$name") { Remove-Item -Recurse -Force "$shop/pgsql/share/$name" } }
Get-ChildItem $postgres -Filter '*licen*' -File | Copy-Item -Destination "$shop/pgsql"
# The database programs need Microsoft's C++ files, which a new PC may not have.
foreach ($name in 'vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll') {
  if (-not (Test-Path "$shop/pgsql/bin/$name")) { Copy-Item "$env:SystemRoot/System32/$name" "$shop/pgsql/bin" }
}
if ((& "$shop/pgsql/bin/postgres.exe" --version) -notmatch " $postgresMain\.") { throw "This is not PostgreSQL $postgresMain" }
if (-not (Test-Path "$shop/pgsql/share/extension/pg_trgm.control")) { throw 'PostgreSQL has no pg_trgm, which the product search needs' }

# 3. The app of each edition, and its installer.
$iscc = @("$env:ProgramFiles\Inno Setup 7\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
# HELP2: the tick "Help with AI" is in the installers only after the model was measured and released.
$ai = Get-Content "$root/Modules/Platform/help-ai.json" -Raw | ConvertFrom-Json
foreach ($name in 'GB', 'MODEL', 'PROGRAM', 'MEMORY_GB', 'DISK_GB') { [Environment]::SetEnvironmentVariable("POS_AI_$name", $null) }
if ($ai.released) {
  $env:POS_AI_GB = [math]::Round(($ai.program.bytes + $ai.model.bytes) / 1e9, 1).ToString([cultureinfo]::InvariantCulture)
  $env:POS_AI_MODEL = $ai.model.file
  $env:POS_AI_PROGRAM = $ai.program.file
  $env:POS_AI_MEMORY_GB = $ai.minMemoryGb
  $env:POS_AI_DISK_GB = $ai.minFreeDiskGb
}
$list = Get-Content $listFile -Raw | ConvertFrom-Json
$installers = @($list.installers | Where-Object { -not $_.shop })
foreach ($edition in 'restaurant', 'grocery') {
  if (Test-Path "$shop/app") { Remove-Item -Recurse -Force "$shop/app" }
  dotnet publish "$windows/AllInOnePOS.Windows" -c Release --self-contained -p:PosEdition=$edition -p:PosShop=true -p:Version=$Version -p:DebugType=none -o "$shop/app"; Check "The $edition app"
  $name = "AllInOnePOS-$($edition.Substring(0, 1).ToUpper())$($edition.Substring(1))-ShopPC-Setup-$Version"
  $icon = "$windows/AllInOnePOS.Windows/obj/edition/$($edition)true/pos.ico"
  & $iscc /Qp "/DEdition=$edition" "/DAppVersion=$Version" "/DFiles=$shop" "/DIcon=$icon" "/DWebView2=$work/webview2.exe" "/DSetupName=$name" "/O$Out" "$PSScriptRoot/shop.iss"; Check "The $edition shop PC installer"
  $file = Get-Item (Join-Path $Out "$name.exe")
  $installers += [ordered]@{ edition = $edition; shop = $true; file = $file.Name; sha256 = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant(); size = $file.Length }
}
[ordered]@{ version = $Version; installers = $installers } | ConvertTo-Json -Depth 4 | Set-Content $listFile -Encoding utf8
Get-ChildItem $Out | Format-Table Name, Length
