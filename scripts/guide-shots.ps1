# GUIDE2: the pictures of the public user guide. Sample data first, then every picture, written to docs\user-guide\img\<name>.jpg
# (commit them; a page shows one with ![what it shows](img/<name>.jpg)). Run it before a release that changes these screens.
# Uses the E2E Docker copy with its test-only platform login, never a real shop; it is removed afterwards.
#   powershell -ExecutionPolicy Bypass -File scripts\guide-shots.ps1
$env:PLATFORM_EMAIL = 'platform-e2e@pos.local'
$env:PLATFORM_PASSWORD = 'Platform#E2E12345'
$env:E2E_PLATFORM_EMAIL = $env:PLATFORM_EMAIL
$env:E2E_PLATFORM_PASSWORD = $env:PLATFORM_PASSWORD
$env:SEED = '1'
$env:SHOTS = '1'
& "$PSScriptRoot/e2e-local.ps1" -Specs seed-data, zz-guide-shots
exit $LASTEXITCODE
