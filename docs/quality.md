# Code quality checks

Every pull request and every push to master runs these checks on GitHub. The runner (`runner2.ps1`) merges only when they pass.

| Check | Workflow | What it finds |
| --- | --- | --- |
| build-test | `.github/workflows/ci.yml` | Server build, xUnit tests, screens build and Vitest tests, vulnerable NuGet/npm packages |
| e2e | `.github/workflows/e2e.yml` | Playwright tests against the full app in Docker (every step has its own time limit) |
| CodeQL | GitHub code scanning | Security bugs in C#, JavaScript and workflows |
| secrets | gitleaks | Passwords or keys committed by mistake |
| zap | OWASP ZAP baseline | Missing security headers on the running app |
| Sonar | `.github/workflows/sonar.yml` | Bugs, code smells, security hotspots, duplication and coverage (SonarQube Cloud) |

## SonarQube Cloud (SQ1)

- Project: https://sonarcloud.io/project/overview?id=srkneo_RestaurantPOS (organization `srkneo`, free plan while the repo is public).
- Runs on every pull request and on master. Coverage comes from `dotnet test --collect "XPlat Code Coverage"` (OpenCover) and `vitest --coverage` (lcov).
- Quality gate "Sonar way", clean as you code: a pull request is judged only on its NEW code (new issues, hotspots, duplication, coverage of new lines). Old issues do not fail a PR.
- The token is only in the GitHub secret `SONAR_TOKEN`. Dependabot and fork pull requests get no secrets: the Sonar job prints "Sonar skipped: no token" and passes.
- Not scanned: migrations, `wwwroot`, `node_modules`, build output, e2e tests and docs. Test files do not count for coverage.
- `RestaurantPOS.Tests/SonarWorkflowTests.cs` checks the workflow keeps these rules.

## When the Sonar check fails on a pull request

1. Open the SonarCloud check on the pull request; it lists the new issues.
2. The runner treats it like a failed test: the next letter of the task fixes those issues.
3. Never add `// NOSONAR` or `#pragma warning disable`, and never mark an issue "won't fix" automatically. A real false positive goes to `docs/sonar-false-positives.md` (in the repo, with the reason) for Mahesh to mark in SonarCloud.

## Sonar issues become fix tasks (SQ2)

- `scripts/sonar-issues.ps1` reads the PUBLIC SonarQube Cloud API (no token) and writes `E:\Projects\tasks\sonar\issues.json` and `issues.md`: counts per level, then one line per issue (level, rule, line, message, key), grouped by file, worst files first.
  - Master: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sonar-issues.ps1`
  - A pull request: add `-PullRequest 12`; a branch: `-Branch name`.
- Levels: impacts BLOCKER/HIGH and security hotspots = High; MEDIUM = Medium; LOW/INFO = Low (old severities: BLOCKER/CRITICAL = High, MAJOR = Medium, MINOR/INFO = Low). Reads every page, at most 10,000 issues.
- The runner (rules in `E:\Projects\GEMINI.md`, section SONAR) turns them into tasks: High first, before roadmap work (max 10 issues per task); Medium one task of up to 10 after each roadmap task; Low at most one task of up to 20 a day. Fix tasks keep every test green and name the issue keys in their title.
- Tests: `scripts\sonar\sonar-issues.tests.ps1` (plain PowerShell, no network, saved sample JSON).
