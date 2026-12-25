# WIN1c: builds the installers of the Windows app and windows.json, which names them for the server and for updates.
# On a PC: windows\installer\build.ps1 -Version 3.2.1   (needs the .NET 10 SDK and Inno Setup 6 or 7)
param([Parameter(Mandatory)][string]$Version, [string]$Out = 'out/installers')
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Not a release number: $Version" }

$windows = Split-Path $PSScriptRoot
$work = Join-Path ([IO.Path]::GetTempPath()) "allinone-pos-$Version"
New-Item -ItemType Directory -Force $Out, $work | Out-Null
$Out = (Resolve-Path $Out).Path

$iscc = @("$env:ProgramFiles\Inno Setup 7\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup is not installed (winget install JRSoftware.InnoSetup)' }

# Microsoft's small installer of WebView2, only used on a PC that does not have it. It must really be Microsoft's.
$webView2 = Join-Path $work 'webview2.exe'
Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $webView2
$signature = Get-AuthenticodeSignature $webView2
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw 'The WebView2 installer is not signed by Microsoft' }

$installers = foreach ($edition in 'restaurant', 'grocery') {
  $files = Join-Path $work $edition
  # Out-Host: what these programs print must not end up in $installers, and so in windows.json (v3.2.1 failed on that).
  dotnet publish "$windows/AllInOnePOS.Windows" -c Release --self-contained -p:PosEdition=$edition -p:Version=$Version -p:DebugType=none -o $files | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "The $edition app does not build" }
  $name = "AllInOnePOS-$($edition.Substring(0, 1).ToUpper())$($edition.Substring(1))-Setup-$Version"
  $icon = "$windows/AllInOnePOS.Windows/obj/edition/$($edition)false/pos.ico"
  & $iscc /Qp "/DEdition=$edition" "/DAppVersion=$Version" "/DFiles=$files" "/DIcon=$icon" "/DWebView2=$webView2" "/DSetupName=$name" "/O$Out" "$PSScriptRoot/pos.iss" | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "The $edition installer does not build" }
  $file = Get-Item (Join-Path $Out "$name.exe")
  [ordered]@{ edition = $edition; shop = $false; file = $file.Name; sha256 = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant(); size = $file.Length }
}
if (@($installers).Count -ne 2) { throw "windows.json must name 2 installers, not $(@($installers).Count)" }
[ordered]@{ version = $Version; installers = @($installers) } | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $Out 'windows.json') -Encoding utf8
Get-ChildItem $Out | Format-Table Name, Length
