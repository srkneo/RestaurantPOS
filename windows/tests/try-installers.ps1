# Installs each installer of a folder without windows, installs it again over itself (an update), and removes it.
param([Parameter(Mandatory)][string]$Folder)
$ErrorActionPreference = 'Stop'

function Run([string]$File, [string]$Arguments) {
  $process = Start-Process $File -ArgumentList $Arguments -PassThru
  if (-not $process.WaitForExit(300000)) { $process.Kill(); throw "$File did not finish within 5 minutes" }
  if ($process.ExitCode -ne 0) { throw "$File ended with code $($process.ExitCode)" }
}

$list = Get-Content (Join-Path $Folder 'windows.json') -Raw | ConvertFrom-Json
$apps = @($list.installers | Where-Object { -not $_.shop })
if ($apps.Count -lt 2) { throw 'There must be an installer for each edition' }
foreach ($installer in $apps) {
  $file = (Resolve-Path (Join-Path $Folder $installer.file)).Path
  if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $installer.sha256 -or (Get-Item $file).Length -ne $installer.size) { throw "windows.json does not match $($installer.file)" }
  $name = "AllInOnePOS.$($installer.edition.Substring(0, 1).ToUpper())$($installer.edition.Substring(1))"
  $app = Join-Path $env:LOCALAPPDATA "Programs\$name"
  $silent = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /open=no'

  Run $file $silent
  if (-not (Test-Path "$app\AllInOnePOS.exe")) { throw "$name is not installed" }
  if ((Get-Content "$app\edition.json" -Raw | ConvertFrom-Json).edition -ne $installer.edition) { throw "$name has the wrong edition" }
  if ((Get-Item "$app\AllInOnePOS.exe").VersionInfo.FileVersion -notlike "$($list.version)*") { throw "$name has the wrong version" }
  $shortcut = Get-ChildItem ([Environment]::GetFolderPath('Desktop')) -Filter "AllInOne POS $($installer.edition).lnk"
  if (-not $shortcut) { throw "$name has no icon on the desktop" }

  Set-Content "$app\left-over.dll" 'old'
  Run $file $silent
  if (Test-Path "$app\left-over.dll") { throw "The update of $name kept an old file" }

  Run (Get-ChildItem "$app\uninstall\unins*.exe" | Select-Object -First 1).FullName '/VERYSILENT /SUPPRESSMSGBOXES'
  foreach ($try in 1..40) { if (Test-Path "$app\AllInOnePOS.exe") { Start-Sleep -Milliseconds 500 } }
  if (Test-Path "$app\AllInOnePOS.exe") { throw "$name was not removed" }
  Write-Host "$name $($list.version): installed, updated and removed"
}
