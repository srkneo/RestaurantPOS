# Sonar findings that are safe as they are (SQ3d, 13 Dec 2026)

Reviewed by Claude from the SonarCloud list of former security hotspots on master (13 Dec 2026). Mahesh marks each one in SonarCloud (Issues, filter by rule, then **Accept** or **False positive** with the reason below). Nothing here uses `// NOSONAR`.

## Fixed in SQ3d (no action)

- shell:S6506 (3) `deploy/auto-update.sh` lines 48, 87, 124 and githubactions:S6506 (1) `.github/workflows/deploy-check.yml` line 79: curl now uses `--proto '=https' --proto-redir '=https'`, so a redirect can never go to plain http.
- githubactions:S6505 `npm ci` in `ci.yml` line 29, `e2e.yml` line 43, `sonar.yml` line 71 and docker:S6505 `ClientApp/ClientApp/Dockerfile` line 4: now `npm ci --ignore-scripts`. The only package with an install script is `fsevents` (macOS only), so nothing else changes.

## Safe as they are (mark in SonarCloud)

| Rule | Where | Mark as | Reason |
| --- | --- | --- | --- |
| kotlin:S1313 (13) | `mobile/android/app/src/test/.../UpdateLogicTest.kt`, `PrintLogicTest.kt` | False positive | Test data only: sample shop-PC addresses like 192.168.1.20 that the tests feed in. No app code has a fixed address. |
| javascript:S2245 (4) | `loadtest/pos-load.js` lines 125, 129, 145 | False positive | Math.random only picks dishes and order sizes for the load test. Nothing secret or security related uses it. |
| shell:S2612 (3) | `deploy/auto-update.sh` 19, `deploy/copy-backup.sh` 15, `deploy/deploy.sh` 55 (`chmod 777 update`) | Accept | The `update` folder is shared with the app container, which runs as another user and writes the update request and status there. It holds no secrets and nothing in it is run. |
| githubactions:S2612 (1) | `.github/workflows/security-scan.yml` 35 (`chmod 777 zap`) | False positive | Throwaway folder on the GitHub test machine; the ZAP container (another user) writes its report there. |
| githubactions:S6505 (2) | `sonar.yml` 73 (`npx vitest`), `e2e.yml` 46 (`npx playwright install`) | False positive | Both tools are already installed from the lock file by `npm ci`, so npx runs the local copy and installs nothing new. |
| terraform:S6258 (1) | `infra/main.tf` 20 (backups S3 bucket) | Accept | The bucket only holds nightly backups, written by one key that can only add and read. Access logging would need a second bucket and costs money; turn it on when there are many shops. |
| yaml:S2068 (1) | `.github/workflows/deploy-check.yml` 67 | False positive | `Owner#2026x` is the owner password of a throwaway install on the GitHub test machine; it exists only during the check. |
| json:S2068, csharpsquid:S2068 (2) | `appsettings.json` line 10 | Accept | Local development connection string (localhost, postgres/postgres). Shops and the cloud set the real connection string in the environment, never in this file. |
| javascript:S3403 (1) | `ClientApp/ClientApp/src/components/POSMenu.jsx` 875 (`tableGrid === 'keys'`) | False positive | `tableGrid` starts as false but `setTableGrid('keys')` (line 568, the table-number key) sets it to the text 'keys', so the check can be true. |
