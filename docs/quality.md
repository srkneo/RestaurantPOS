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
3. Never add `// NOSONAR` or `#pragma warning disable`, and never mark an issue "won't fix" automatically. A real false positive goes to `E:\Projects\tasks\sonar\false-positives.md` for Mahesh.

Existing issues on master become fix tasks automatically in SQ2 (High first, before roadmap work).
