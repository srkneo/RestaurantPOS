# DEMO1: screenshots per outlet type (bakery, dairy, takeaway counter) for the WhatsApp demo videos.
# Saved as PNG files in E:\Projects\guide-screens\<type>\ (next to the repo, never committed).
# Uses the E2E Docker copy (port 18080, project pos-e2e); it is removed afterwards. Docker Desktop must be running.
#   powershell -ExecutionPolicy Bypass -File scripts\type-shots.ps1
# The platform account below is the LOCAL test account of the throwaway E2E copy (same test values as
# .github/workflows/e2e.yml), never a production account.
$env:PLATFORM_EMAIL = 'platform-e2e@pos.local'
$env:PLATFORM_PASSWORD = 'Platform#E2E12345'
$env:E2E_PLATFORM_EMAIL = $env:PLATFORM_EMAIL
$env:E2E_PLATFORM_PASSWORD = $env:PLATFORM_PASSWORD
$env:SHOTS = '1'
& "$PSScriptRoot/e2e-local.ps1" -Specs zz-type-shots
exit $LASTEXITCODE
