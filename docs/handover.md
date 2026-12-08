# Handover guide (AllInOne POS)

Claude is not available for about 6 months starting Dec 2026 (Mahesh, 3 Dec). This guide explains who runs the queue now, what is automated, how to write and fix tasks, how releases and rollbacks work, and what decisions still wait for Mahesh.

## 1. Who does what now

- **Gemini** runs the roadmap queue following `E:\Projects\GEMINI.md`. Ownership and heartbeat live in `E:\Projects\tasks\AGENT.txt` (`active`, `since`, `last-run`, `handback-requested`) and every run appends one summary line to `E:\Projects\tasks\agent-log.md`.
- **Aider is no longer used for the roadmap queue**: Gemini writes all tests and feature code directly inside task files (`@@file` and `@@replace` blocks, with no `files:` or `readonly:` lines). (`scripts/fix-bug.ps1` / `E:\Projects\fix-bug.bat` still uses local models interactively when Mahesh pastes a bug alert.)
- **Mahesh decides**: `STOP` lines, changing outlet type defaults, deleting data or files, new outside accounts or paid services, editing `runner2.ps1` / `queue-watch.ps1` / `watch-pos.ps1`, and all deployments or rollbacks.

## 2. What runs by itself

- **Queue runner**: `E:\Projects\queue-watch.ps1` runs every 5 minutes via Windows Task Scheduler. When `.txt` task files exist in `E:\Projects\tasks\queue`, it runs `E:\Projects\runner2.ps1` in alphabetical order: applies `@@file`/`@@replace` blocks on a feature branch, runs section checks, runs the final check (`dotnet build`, `dotnet test`, `npm run build`, `npm test`), pushes the branch, opens a PR, waits for GitHub checks (re-running one failed check once), and merges when checks are green and `mergeStateStatus` is `CLEAN`.
- **Releases**: when no `.txt` task files are waiting and `E:\Projects\tasks\queue\release.req` exists, `queue-watch.ps1` verifies `e2e.yml` passed on `master`, creates tag `vX.Y.Z`, and pushes it.
- **Monitors**: Telegram `/status` bot and `E:\Projects\watch-pos.bat` (`E:\Projects\watch-pos.ps1`), refreshed every 20 seconds.
- **Logs and lock files**:
  - `C:\Users\yadav\aider-logs\queue-watch.log`: watcher and release activity
  - `C:\Users\yadav\aider-logs\runner-summary.txt`: latest completed task result
  - `C:\Users\yadav\aider-logs\pr-checks.txt`: failing PR check details when a PR does not merge
  - `C:\Users\yadav\aider-logs\<step>-tryN.check.txt` (UTF-16) and `final-check.txt`: build/test failure output
  - `C:\Users\yadav\aider-logs\clean-temp.log`: daily `%TEMP%` cleanup log (`E:\Projects\clean-temp.ps1`)
  - `C:\Users\yadav\runner.log` (live step log) and `C:\Users\yadav\runner.lock` (running PID lock)

## 3. Where the plan lives

- Live roadmap list: `E:\Projects\tasks\roadmap-status.md` (mirrored into the repo as [docs/status.md](status.md) with every task).
- Task specs for every planned task to the end of the roadmap: `E:\Projects\tasks\specs\` (start with `E:\Projects\tasks\specs\README.md`).
- Design and architecture: [docs/architecture.md](architecture.md), [docs/build-plan.md](build-plan.md), [docs/product-structure.md](product-structure.md), and `E:\Projects\tasks\research\`.

## 4. How to write a task file by hand

If Gemini is also unavailable, create a `.txt` file following `E:\Projects\GEMINI.md` section 5:
- Line 1: `branch: <feature|fix|docs>/<id>-<name>`, Line 2: `# <ID>: <title>` (no double quotes in the title).
- Sections `=== <ID>-<step> ===` with `check: backend|frontend|both|none`, `---`, then `@@file:` / `@@replace:` blocks (no `files:` or `readonly:` lines; note `E:\Projects\tasks\templates\` contains older Aider templates—reuse the block syntax without `files:`/`readonly:`).
- Order: migration section first (if schema changes), then `tests`, then code sections (`backend` / `frontend`), then `docs` (`check: none`, updating user guide + `docs/status.md` + `docs/runner-lessons.md`).
- Rule: write the full file under a NEW name in `%TEMP%` first, verify its `@@replace` blocks match `origin/master`, then move it into `E:\Projects\tasks\queue`.

15-line example (indented here for clarity; in the `.txt` file start each line at column 0):

   ```text
   branch: fix/example-copy
   # EX1: Update welcome subtitle
   === EX1-tests ===
   check: none
   ---
   @@file: RestaurantPOS.Tests/ExampleTests.cs
   // Complete xUnit test file contents here
   @@end
   === EX1-ui ===
   check: frontend
   ---
   @@replace: ClientApp/ClientApp/src/App.jsx
   const oldLine = "Before";
   @@with
   const oldLine = "After";
   @@end
   === EX1-docs ===
   check: none
   ---
   @@file: docs/status.md
   <!-- full copy of roadmap-status.md -->
   @@end
   ```

## 5. How a release works

1. Queue a docs task that adds the release entry at the top of [docs/CHANGELOG.md](CHANGELOG.md) and updates [docs/user-guide/README.md](user-guide/README.md), and wait for its PR to merge and pass `e2e.yml` on `master`.
2. Write `E:\Projects\tasks\queue\release.req` containing only the version number (e.g. `2.5.8`).
3. `queue-watch.ps1` checks that `e2e.yml` succeeded on the current `master`, pulls `master`, and pushes tag `vX.Y.Z`.
4. `.github/workflows/release.yml` builds Docker images (`ghcr.io/srkneo/restaurantpos-api` and `ghcr.io/srkneo/restaurantpos-web`) and deploys to Lightsail.
5. **Peak-hour guard**: if `E:\Projects\tasks\peak-guard.on` exists (currently off as `peak-guard.off`), non-forced releases wait outside India lunch (`11:30-15:00` IST) and dinner (`19:00-23:00` IST) hours.
6. **Staging releases**: pushing an `-rc` tag (e.g. `v2.5.8-rc.1`) deploys to the `staging` GitHub environment; tagging the same commit as `v2.5.8` reuses those tested images for production.

## 6. How to roll back

See [deploy/RUNBOOK.md](../deploy/RUNBOOK.md) (once QA5b lands, see its "Roll back a release" section). Current 3 steps:
1. Re-deploy the previous version via GitHub Actions -> **Release** (`release.yml`) -> **Run workflow** with the previous version (e.g. `2.5.6`), OR write that version in `E:\Projects\tasks\queue\rollback.req`.
2. Or on the server (`ssh` then `cd ~/pos`): run `./deploy.sh <previous version>` (which backs up the database first).
3. Verify the running version on `/health/version` (or `/api/about`).

## 7. When the queue stops

- **FAILED task** (`E:\Projects\tasks\queue\failed`): read `runner-summary.txt`, `pr-checks.txt`, the latest `<step>-tryN.check.txt` / `final-check.txt`, and [docs/runner-lessons.md](runner-lessons.md). Fix the root cause under the next branch letter (`X` -> `Xb` -> `Xc`), then move remaining waiting `.txt` files from `failed\` back to `queue\`. Under the **two-strikes rule** (original + `b` + `c` all failed), move the newest failed file to `E:\Projects\tasks\hold`, mark the roadmap line `parked: <cause>`, let the rest of the queue continue, and tell Mahesh.
- **`NOT merged (OPEN)` with no failing check**: GitHub CI was still running or auto-merge lagged. Check `gh pr checks <n> -R srkneo/RestaurantPOS`; if all checks passed and `mergeStateStatus` is `CLEAN`, merge with `gh pr merge <n> --merge --delete-branch`. (`NOT merged ()` with empty state indicates an offline/DNS timeout contacting GitHub.)
- **Ollama / Aider errors**: obsolete for roadmap queue runs (Aider is disabled there).
- **Docker not running**: PostgreSQL tests in `RestaurantPOS.Tests` fail if Docker Desktop is stopped; start Docker Desktop before re-running.
- **GitHub token expired**: run `gh auth status`; if unauthenticated, run `gh auth login`.
- **If the scheduled Gemini check stops**: run `E:\Projects\tasks\AGENT.txt` heartbeat checks and restart the scheduled prompt using `E:\Projects\GEMINI.md`.

## 8. Open STOP decisions waiting for Mahesh

At the time of writing (`E:\Projects\tasks\roadmap-status.md`):
- **STOP: APP1-publish on Google Play**: Mahesh decides on Google Play publishing (one-time ~USD 25 developer fee, privacy policy, and store listing).
- **STOP: M4a-e move tables into schemas**: Risky database schema migration affecting shop PCs; waits for Mahesh's go after `M3` (`docs/schema-plan.md`) is reviewed.
- **STOP: ONL3 online payment**: Mahesh opens a payment gateway account (Razorpay, PhonePe, or Cashfree) and provides the credentials before gateway integration begins.
- **STOP: ONL4 Swiggy and Zomato orders in the POS**: Mahesh applies as an integration partner with middleware such as UrbanPiper before order/menu sync is built.
- **STOP: PRIVATE repo**: After the whole roadmap is complete, Mahesh decides when to switch `srkneo/RestaurantPOS` to private (needs self-hosted Actions runner, replacing paid CodeQL/secret scanning, GHCR docker login on servers, and GitHub Pro for branch protection).

## 9. Accounts and keys (names only, never values)

Never commit values, tokens, passwords, or IP addresses to git (`srkneo/RestaurantPOS` is public). Configure only secret names in GitHub Secrets / Environments or `~/pos/.env` on the server:
- **GitHub repo (`srkneo/RestaurantPOS`) & GHCR**: repo secrets `DEPLOY_SSH_KEY`, `DEPLOY_USER`; `staging` / `production` environment values `DEPLOY_HOST`, `SITE_URL`, optional `POS_TG_TOKEN`, `POS_TG_CHAT`.
- **Lightsail server (`~/pos/.env`)**: `SITE_ADDRESS`, `POSTGRES_PASSWORD`, `PLATFORM_EMAIL`, `PLATFORM_PASSWORD`, optional `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
- **Backups (S3)**: `BACKUP_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`.
- **Monitoring & alerts**: Sentry (`SENTRY_DSN`), Grafana Cloud OpenTelemetry (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`), Grafana Loki (`GRAFANA_LOKI_URL`, `GRAFANA_LOKI_USER`, `GRAFANA_LOKI_TOKEN`), Telegram alerts (`TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID`).
- **AI / stock photos**: Gemini menu scan (`GEMINI_API_KEY`, optional `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`), Pixabay Find photo (`PIXABAY_API_KEY` in `~/pos/.env`, passed as `Pixabay__ApiKey` by deploy/docker-compose.prod.yml; without it Find photo is hidden).
- **Local PC & DNS**: `POS_TG_TOKEN`, `POS_TG_CHAT` (Telegram monitor), `gh` CLI login, and domain / `sslip.io` DNS pointing to Lightsail.
