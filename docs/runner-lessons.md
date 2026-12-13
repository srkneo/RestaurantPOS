# Runner lessons (read before fixing any failed task)

Known failure patterns in the task queue and how to fix them. Claude adds to this file whenever a new pattern is solved.

## Task file rules
- `@@replace` old text must be WHOLE lines that occur exactly once, checked IN ORDER (an earlier replace can change the text a later one needs). Files may have CRLF endings: compare with `tr -d '\r'`.
- Title line (second line): no double quotes.
- Files run in alphabetical order; the queue stops at the first failure; unrun files of the batch go to `queue/failed` and must be moved back after a fix.
- A re-queued task needs a new branch letter (WT1b, WT1c ...).

## Build and setup failures
- `setup failed: dotnet ef migrations add X` with "Build failed": setup runs after the section's @@ blocks and before Aider. If the blocks reference code Aider has not written yet (Program.cs calling a new Map...Endpoints), the build fails. Fix: put model changes + migration in their own FIRST section with no `files:` (no Aider), and the wiring in a later section.
- Model change (new column) without a migration makes every Postgres test fail (pending model changes). The migration must be in the same task, in a section that runs before the backend check of the new code.
- `error CS0246 ... could not be found`: a missing using. Aider does not fix this by itself. The spec must list the exact usings (for example `using Microsoft.AspNetCore.Authentication;` for AuthenticationProperties).

## Test failures that are Claude's fault, not Aider's
- An old test expects an exact body or text (toEqual) and the new feature adds a field: update the old test in the same task (example: MenuPage.test.jsx needed `sellUnit: 'piece'`).
- An old test fixture lacks a new settings field, so a preset no longer matches: add the field to the fixture.
- TestAuthHandler gives one role per request (X-Test-Role). For a user with two roles add X-Test-Extra-Role (TestAuthHandler supports it once SUP1 is merged). Authorization runs before custom middleware, so a test user without the endpoint's role gets 403 with an empty body.
- Spec snippets must be correct code: never refer to a variable outside its scope (WT2: `prev` used outside the setCart callback).
- POST /api/orders/{id}/bill answers 201 Created (not 200): test helpers that make a bill assert HttpStatusCode.Created (ADD1a, 11 Dec: 4 tests failed, server code was right).
- Tests that sell and then read "today" (shifts, day report, expenses) fail when CI runs at the business-day start hour (4 AM IST = 22:30 UTC): the shift and its bills land in different business days (FIX1, DayCloseTests). New tests of that kind call `TestBusinessDay.AwayFromDayStart(factory)` or set `outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);` in their Build().
- A PR the PC passed but that shows `NOT merged (OPEN)` usually failed a GitHub check; this run cannot read GitHub, so tell Mahesh and fix the cause as a task.

## Keep Aider's passed work
- When some steps of a task passed, copy those files from the failed branch's working tree into `@@file` blocks of the re-queued task, so only the failed step is redone.

## Environment
- "working tree not clean": the runner now saves leftovers with git stash by itself.
- Aider "connection refused": Ollama is not running. Nothing to fix in the task; the task fails and is re-queued when Ollama is back.
- Release: `release.req` with the version inside (for example `2.3.2`); it runs only when no task files are waiting.

## Never leave a task (Mahesh, 8 Dec 2026; replaces the two-strikes rule)
- A failing task is never parked. It is fixed first, before any new roadmap task. After 2 failed fixes change the approach: reproduce the failing test yourself in a TEMP copy, compare what the test expects with what the app really does, or split the task (passing parts merge, the failing part becomes the very next small task). Message Mahesh after 6 failed fixes but keep going. Only "waits for Mahesh: <what>" (a key, a paid service, a STOP decision) may set a task aside.

## Test requirements for every task (Mahesh, 27 Nov)
- Unit tests (xUnit for the server, Vitest for screens) for the happy path AND negative cases: wrong input, missing fields, wrong role (403), other restaurant's data (404 or 403), limits (too long, zero, negative), switched-off settings.
- A Playwright test in e2e/tests/<feature>.spec.ts for every user-facing feature: the main flow plus at least one negative case (an error shown, a blocked action). The E2E tests run on GitHub on every push; a release only goes out when the E2E run for the current master passed.
- Never weaken or delete an existing test to make a task pass; if an old test is wrong because the feature changed it on purpose, update it and say so in the task title.
- E2E test data (FIX3, 29 Nov): every spec uses its own name prefix (for example `Bills Ravi ${id}`, table `TR${id}`) plus `uid()` from e2e/tests/support/pos.ts (time + random; never Date.now() alone, parallel workers collide); phone numbers come from `uniquePhone('9')`; every POS item click goes through `addOnPos(page, name)` (search first, click, clear the search); an item that opens a dialog (sizes, add-ons) is searched by hand and the search is left filled.

## In-memory tests miss PostgreSQL column types
- AuditLogs.Details (and other json/jsonb columns) must get valid JSON: use JsonSerializer.Serialize(new { ... }). The in-memory database accepts any text, so only PostgreSQL rejects it (production 500, 28 Nov). Tests that write such columns must parse the value with JsonDocument.Parse, or run in the Postgres test classes.

## Aider rewrites algorithms its own way
- C1: the spec described WithDependencies and Validate in words; Aider threw on a missing dependency instead of adding it, and checked unknown key / duplicate / dependency per key instead of in three passes (3 tries failed). Fix: for small algorithms where order or behaviour matters, put the exact method body in the spec as a code block and say "copy exactly".

## Rush-hour guard
- Off while there are no live customers (Mahesh, 28 Nov 2026): the file is tasks/peak-guard.off. When Mahesh says real customers are live, rename it back to peak-guard.on so releases wait until after 15:00 / 23:00 IST.

## Editing the status file
- Re-read roadmap-status.md just before writing it and change only your own lines; Claude in chat also edits it. A whole-file write from an old copy loses the other side's changes (happened 28 Nov).

## Wrong-type query values gave 500 (UI1b, 28 Nov)
- `?take=abc` on an `int?` parameter: tests run in Development, where minimal APIs throw BadHttpRequestException, and `app.UseExceptionHandler()` turned it into 500. Fixed in Program.cs with `ExceptionHandlerOptions.StatusCodeSelector` (BadHttpRequestException -> its own StatusCode, else 500). A test expecting 400 for a bad query value now works.

## Readonly example pages mislead Aider (UI1b, 28 Nov)
- UI1-page: FeedbackListPage (server answers `{ items, count }`) was readonly, so Aider read `data.items` / `data.count` although the audit API answers a plain array: nothing rendered, 3 tries failed. Fix: give the exact component code ("copy exactly") and do not list an example whose response shape differs.
- Vitest: when the heading is shown during loading, `await findByRole('heading')` does not wait for the data. Wait for loaded content (`await screen.findAllByRole('row')`) before synchronous getAllBy queries.

## Sending files to the PC
- device_commit_files may upload an older cached copy when a file name in /mnt/user-data/outputs is reused. Always write a NEW file name for changed content (for example release-v2.4.2.req) and read the file back on the PC before relying on it (28 Nov: release.req said 2.3.2 instead of 2.4.2).

## Test helpers must create the data they read (C7c, 29 Nov)
- StockCapabilityTests.MenuItemId did `db.MenuItems...First()`, but the WebApplicationFactory in-memory database has no menu items (only tenants and users are seeded): 8 tests failed with "Sequence contains no elements". Fix: the helper adds a MenuCategory and MenuItem when none exists (as RecipeTests.Build does). Before using First()/Single() in a test, check that the test itself (or a seeded fixture) creates that row.
- When a section with no `files:` fails its check, the runner drops that section's changes but still runs and pushes the later sections: the pushed branch lacks the failed part. Do not merge it; the re-queued letter replaces it.

## Startup seeds 10 tables (C7d, 29 Nov)
- Program.cs adds tables 1-10 when the database has none, so every WebApplicationFactory test database already has 10 tables (but no menu items). TableCapabilityTests added 2 more and expected 2: 8 tests failed (Expected 2, Actual 12). Fix: a test that counts or lists tables removes the seeded ones first in Build() (`db.RestaurantTables.RemoveRange(db.RestaurantTables.IgnoreQueryFilters().ToList())`). Check Program.cs startup seeding, not only the fixtures, before assuming an empty table.

## GitHub checks after the runner patch
- When runner2.ps1 has the PR-retry patch (function Failed-Checks), a pull request whose GitHub check fails is re-run once automatically; if it still fails, the task is FAILED and aider-logs\pr-checks.txt lists the failing checks and their error lines.
- New server features that touch columns (json/jsonb), raw SQL or migrations need a test in the PostgreSQL test classes; in-memory tests miss column types.
- Before each release a docs task adds the version to docs/CHANGELOG.md in plain English.

## E2E: long menus hide items
- Specs share one test database; items added by one spec make the POS menu longer and an item can sit under the sticky category bar ("... intercepts pointer events", then "locator.click: Test ended" after 45 s). POS item clicks must search first: fill "Search menu" with the name, click "Add <name>", clear the search.
- Update 29 Nov: the real cause was the layout - POS category buttons wrapped onto unlimited rows on wide screens and squeezed the item grid to nothing ("<main class=pos-menu> intercepts pointer events" even after searching). When e2e shows "intercepts pointer events", check the layout CSS before changing tests.

## E2E retries re-run beforeAll
- A failed test in a serial spec makes Playwright retry the file, which runs beforeAll again. Anything beforeAll creates must not clash with what the first attempt created (for example a manager PIN must be unique per run, not a constant). When renaming test data, change the matching expectations in the same edit.

## Engineering rules (29 Nov, see docs/architecture.md)
- Every task follows them: a feature lives in its own module behind its capability switch (off = 403 and hidden); the core never references a module and modules do not read each other's tables; outside services only through an adapter interface with a fake and contract tests, never inside the billing path; webhooks signed and idempotent. Tests per task: unit with negative cases, a real PostgreSQL test for column/JSON/migration changes, and once QA2/QA3 exist, extend the capability matrix and the e2e for the outlet types it touches. A new capability needs a short design note in docs/ first.

## Aider writes the tests (from 29 Nov 15:20)
- Task files carry a "Test cases" list in plain words; Aider writes the tests first (own section), then the code. The hourly check reviews merged tests against that list and queues TESTFIX-<task> when a case is missing, weak or wrong. Security, money, database and licence tests must be reviewed before the next release.

- E2E data (FIX4, 29 Nov): the E2E server has no platform account, so /api/platform returns 403 there. E2E specs create their data as the owner (ownerApi, addCategory, addItem; sellUnit 'kg' or 'litre' for items sold by weight). Playwright has getByLabel and toHaveText (not getByLabelText / toHaveTextContent, which are Testing Library), and boundingBox() must be awaited. Task specs for e2e tests name these calls.

## Aider-written tests and data code (OT1, 29 Nov)
- The test section has check: none, so Aider's compile errors in a test file (helpers it invented: Platform(f), Body(...)) show up only in the final check, after every other step ran. The spec must give helper bodies to copy exactly (or name the pattern file and say "copy these methods unchanged").
- Aider mangles Gujarati and Hindi strings (mixed scripts in one sentence). Non-English expected texts go into the task as @@file or @@replace blocks, never through Aider.
- Long data lists (demo menus, type lists) and one-line JSX changes: write them as @@replace blocks. Aider dropped a positional argument of a record constructor (DemoItem Veg) in every line, and its SEARCH failed on a JSX line that occurs twice (PlatformPage option lines): an @@replace with the line before or after makes it unique.
- Vitest: a list that loads after a click (outlet types in Add business) needs `await findByRole`, and a fetch mock must answer each URL the page calls with the right shape (SettingsPage calls /api/admin/settings and /api/admin/settings/outlet-type).
- Count rows before and after instead of expecting 0: the test database is seeded (tenants, users, 10 tables). A created business has its own outlet id; read it from the database (DemoDataPerTypeTests.Create).

- Tests (FIX5, 29 Nov): Aider wrote static helper methods that call instance helpers (As, Json) -> CS0120. Test specs say: all helper methods in a test class are private static.

- Test skeleton rule (Mahesh, 29 Nov): every test section gives Aider a ready @@file skeleton per new test file, copied from a working test class of the same area (usings, class, fixture, ALL helpers word for word, helpers private static); one empty test per Test case with a one-line comment; Aider fills in only the empty tests and adds no helpers or usings. Playwright skeletons list the allowed calls (getByRole, getByLabel, getByText, click, fill, awaited boundingBox, toBeVisible, toHaveCount, toHaveText).

## PR still being checked is not a failure (FIX5b, 29 Nov)
- runner-summary.txt said `NOT merged (OPEN) - failing:` with an EMPTY list, and pr-checks.txt listed no failing check: GitHub's build-test job was still running (about 8 minutes) when the runner stopped waiting. Automerge merged PR #291 a few minutes later. Before fixing anything, read the PR's check runs: if none failed and one is in_progress, wait for it; if the PR then merges, move the file to queue/done and mark the task done. Never re-queue it.

## A test file that does not compile fails every later step (ST5a, 30 Nov)
- ST5a-tests had check: none. Aider used As/Json/Read in StockLinkPostgresTests although only the in-memory class has them (the prompt listed the helpers of both files in one list), passed the factory where a helper takes Setup, declared an id inside a using block and reused scope/db names. The endpoints step (check: backend) then failed 3 times on those test errors, not on its own code; on try 3 Aider turned its correct `static readonly string[] Managers` into a `const` (CS0133). Fix: list the helpers PER test file, give the Postgres skeleton its exact client calls (client.PutAsJsonAsync, JsonDocument.Parse), and when the only errors are in the test files, correct them mechanically in the fix task and re-run the code step unchanged.

## Claude writes the tests, Aider only the code (Mahesh, 30 Nov - replaces "Aider writes the tests" and the skeleton rule)
- Every task's tests section is complete test files as @@file blocks written by Claude (check: none). Aider's code sections list the test files as readonly and must make them pass; Aider never writes or changes a test file.
- A failing test is first checked for Claude's own mistake (helper, setup data, expected value); a code failure gets a more exact Aider prompt. Messages to Mahesh: 2-3 short lines.

## Test data for another business must really belong to it (ST5a2, 30 Nov)
- AppDbContext.ApplyAuditFields sets TenantId and OutletId from CurrentTenantId/CurrentOutletId (default 1) on every Added row, so `new MenuItem { TenantId = other }` saved through a plain test scope is stored as business 1. StockLinkTests' 'another business' menu item and stock item were really business 1, so the 404/400 tests got 200 on all 3 tries although Aider's endpoint code was right. Fix: the helper sets `db.CurrentTenantId = tenantId;` before Add. A test that needs another business's row sets the context's CurrentTenantId first (a test that only checks 'not touched' passes either way and hides the bug).

## Final check fails on a slow first test, not on the task (DOC13, 30 Nov)
- DOC13 was docs only; the docs step passed but the final check failed on an unrelated Vitest (CustomersPageRoles 'manager forgets a guest', first test of its file): `findByRole` waits only 1 s by default and the page was still showing Loading... under 117 parallel workers. Not a code bug: give the first wait for loaded data `{ timeout: 5000 }` (third argument of findBy*) and re-queue the task with that one test fix as a first section, the passed steps copied unchanged. New Claude tests: the first `findBy*` after render that waits for fetched data passes `{ timeout: 5000 }`.

## Old negative tests using a newly-added key fail when that key ships (OT2, 3 Dec)
- C9/C9b used "food-truck" as an unknown outlet type, so OT2 failed on two existing tests (`PlatformFeaturesTests`, `PlatformOutletTypeTests`). When adding an outlet type or capability key, grep master tests for that key and update any old negative test expecting unknown to a non-roadmap key (e.g. "night-club"), and say why in the task title.

## Architecture test (QA1)
- QA1 fails with 'uses X from Y': do not add the line by reflex; call the other module through its service/interface or move the code; only add the line when the design really needs it, with the reason in the title. 'no longer happens': delete the line.

## Capability matrix (QA2)
- QA2 EveryCapabilityIsCoveredOrListed fails after adding a capability: put its endpoints behind RequireCapability (route or group) or list it as UI-only with a reason.

## One convention per RequireCapability (QA2a, 3 Dec 20:54)
- QA2a-metadata added the endpoint metadata as a second convention (`builder.Add(...)` + `AddEndpointFilter(...)`). The old test CapabilityFilterTests.RequireCapability_AddsOneFilter_AndReturnsTheSameBuilder asserts exactly ONE convention, so the section failed, its code was dropped, and the final check then failed to compile CapabilityMatrixTests (CapabilityMetadata missing). Fix: add the metadata AND the filter inside one convention (`e.Metadata.Add(...)` and `e.FilterFactories.Add(...)`), exact code in tasks/specs/QA2-capability-matrix.md. Before changing a shared helper, search the tests for the helper's name and read what they assert.

## POS search matches dish names only (FAV1b, 4 Dec 06:57)
An e2e test searched the POS for the category name ("Fav {id}") and expected dishes "Fav Alpha {id}" to show. POS search (POSMenu.jsx visibleItems) only matches `item.name`. In e2e tests search the POS by a text that is inside the dish NAME (the uid works).

## Fake IOtpSender with Ready = true triggers platform 2FA (SUB1b, 4 Dec 17:51)
- `PlatformOtp.Required` reads `IOtpSender.Ready`. In tests that inject a fake `IOtpSender` to inspect Telegram alerts and sign in as the platform owner with email/password only (no OTP step), set `Ready => false`; otherwise `POST /api/auth/login` returns `{ twoStep: true }` without a cookie and `/api/platform/*` answers 401.

- (5 Dec 2026, BUGFIX1a) The runner knows only @@file and @@replace. An unknown block such as @@create is ignored silently, so the section writes nothing and fails with "no change". Use @@file for new files.

- (6 Dec 2026, PR #340) GitHub auto-merge can fail to fire although all checks passed and the PR is CLEAN. runner2.ps1 now merges such a PR directly (Merge-IfGreen) instead of marking the task failed.

- (6 Dec 2026, BUGFIX1a3) Never @@replace a long line of docs/status.md: the roadmap line changes with every task, so the old text is often gone by the time the task runs. Always write docs/status.md as a full @@file copy of roadmap-status.md.

- (6 Dec 2026, PR #341) "NOT merged ()" with an empty state means GitHub was not reachable (internet dropped), not a failure: check the PR on GitHub; runner2.ps1 now keeps waiting up to 15 minutes while the state is empty.


- (7 Dec 2026, BUGFIX1d3) In Windows PowerShell 5.1, flags before binary operators like Test-Path $p -PathType Leaf -and $cond parse -and as a parameter of Test-Path. Always parenthesize: (Test-Path $p -PathType Leaf) -and ($cond). Also pass --no-audit --no-fund --prefer-offline to npm install in setup steps so cached packages avoid registry ECONNRESET resets.

- (7 Dec 2026, PRN0b) Vite 8 / Rolldown rejects JSX syntax inside `.js` and `.test.js` files (`Unexpected JSX expression`). Either name JSX-containing files `.jsx` / `.test.jsx`, or use `React.createElement(...)` when the spec mandates a `.js` / `.test.js` path.

- (7 Dec 2026, PRN0c) Adding a package to `ClientApp/ClientApp/package.json` `dependencies` requires adding its MIT/free entry to `ClientApp/ClientApp/src/about/licences.js` (`licences.test.js` asserts every dependency is listed). Also in jsdom Vitest, `document.createElement('canvas').getContext('2d')` returns `null`, so canvas helpers (such as `getGreyPixels`) must fall back when `ctx` is null.

- (7 Dec 2026, TOK1ab) `Modules/Platform/Platform.cs` is in `namespace POSSystem.Models` (kernel), not `POSSystem.Platform`. Methods on `OutletSettings` cannot reference `OutletTypes.*` without a `using`; keep kernel classes self-contained with string keys.
- (7 Dec 2026, TOK1ac) In Vitest tests using `AuthProvider`, wait for `/api/auth/me` to settle before triggering role-gated actions (`isWaiter` / `roles`), and only assert `Bill & pay` after placing an order. In Playwright, `BillDialog` has a sticky close header AND a footer `Close` button — use `last()` or `exact` and check `Print bill` (`bill.print`) rather than `Print`.
- (7 Dec 2026, PRN1) Under Vitest `vi.useFakeTimers()`, Node `CompressionStream('gzip')` and `MessageChannel`-backed React state updates do not settle cleanly if all globals are faked without `act`. When testing timers alongside WebStreams/`ToastProvider`, use `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`, `await` the async action promise first, and wrap `vi.advanceTimersByTimeAsync(...)` inside `act(async () => { ... })`.
- (8 Dec 2026, ANA1bc) `RequireRole.jsx` renders `'You do not have access to this page.'` on the same route instead of redirecting. Playwright negative role checks must assert that text (and missing heading/controls), not `expect(page).not.toHaveURL(...)`.
- (8 Dec 2026, ANA1bd) A task copied from an older failed try must be checked against CURRENT master before re-queueing: tasks merged in between change the anchors (IMG1 added keys at the end of en/gu/hi.json, so the old "last key + }" replace found 0 times). For i18n additions anchor on the current last key line + "}" and check every @@replace old text with `git show origin/master:<path>` (count must be 1).
- (8 Dec 2026, KDS1a) QA1 ArchitectureTests treat EVERY type name declared in a module (nested classes and enums too) as owned by that module and flag any other file that uses the same word: a nested `Entry` class in Modules/Staff made TallyExport.cs and AppDbContext.Audit.cs (EF `Entry`) look like Staff users. Give new types repo-unique names (KitchenPairCode, not Entry/State/Item/Result).
- (8 Dec 2026, IMG1d) A new server setting needs THREE places: the code (`builder.Configuration["X:Y"]`), deploy/docker-compose.prod.yml (`X__Y: ${X_Y:-}`, compose passes only listed variables) and deploy/.env.example (`X_Y=`). docker-compose.yml at the repo root is only for local runs. Tell Mahesh the .env name (upper case with underscores).
- (8 Dec 2026, IMG1e) Any new outside image, font or API host used by the browser must be added to the CSP in ClientApp/ClientApp/nginx.conf (img-src, font-src, connect-src) in the SAME task, only that exact host; unit tests with mocked fetch never catch a CSP block (IMG1c showed blank Pixabay thumbnails on the live site).
- (8 Dec 2026, KDS1b) In Playwright, after a button that calls the server, wait for that response and assert its status with the body in the message (`const [res] = await Promise.all([page.waitForResponse(...), button.click()]); expect(res.status(), await res.text()).toBe(200)`) BEFORE asserting a toast: a missing toast alone does not say why. Anchor i18n additions on a stable middle key (e.g. staff.unlocked), not the last line, when other queued tasks also add keys.
- (8 Dec 2026, IMG1g) CodeQL js/xss-through-dom (High) fires when data from a paste/drop (clipboardData, dataTransfer) can reach an `<img src>` or innerHTML, even through URL.createObjectURL: draw such previews on a canvas instead. A new validation rule must not refuse the fixtures other e2e specs use (the 1x1 PNG in img1-photos/img1f): run the whole e2e list in your head for every shared helper/sample you restrict.
- (8 Dec 2026, KDS1bb) xUnit tests on the in-memory database do NOT check [MaxLength]: an AuditLog Action longer than 20 characters ('Kitchen screen paired') passed every xUnit test and gave a 500 on PostgreSQL (e2e: 'value too long'). Count the characters of every Action/short code you write against its [MaxLength] (AuditLog.Action 20, EntityType 50, EntityId 50), and when e2e shows a bare 500 ProblemDetails, check column lengths first.

- CL12 (8 Dec): an @@replace old text ends at the end of its last line (the newline is part of it). Never cut a line in the middle: copy whole lines.

- SQ1 (8 Dec): in GitHub workflow YAML a plain value must not contain ': ' (e.g. run: echo "a: b"). Use run: | on its own line, or quote the whole value. An invalid workflow never starts, so no check shows; the Actions page says 'Invalid workflow file'.

- SQ1b (9 Dec): the "# " title line becomes the PR title passed to gh by Windows PowerShell 5.1; double quotes in it break the call (PR: create failed). Never put double quotes or backticks in the title line.

- FIX15 (10 Dec): a layout fix must be tested with a realistic amount of data (IMG1f e2e had 2 dishes and passed while a 24-dish menu was still broken). For scrolling grids, test with more items than fit on the screen.

## Bundling (10 Dec 2026)
- One task file = one branch = one PR. Put 2-3 small tasks in one file (each with its own === X-tests/code/docs === steps, title "# A + B + C") to save CI time and PRs.
- Bundle only tasks in the same area that don't depend on an unmerged task. Keep alone: releases/changelogs, Android/APK, e2e-heavy work, and Sonar workflow changes.
- If a bundled task fails, runner2 drops only that task and still opens the PR with the rest (summary line "PARTIAL"). The fix gets a new letter (e.g. KDSR3b). Task step names must start with the task id (e.g. KDSR2-tests) so grouping works.
- Never re-queue a PARTIAL bundle file from queue/failed (its kept tasks are already merged). Put the fix for the dropped task as the FIRST task of the next bundle file (name starts with "0" so it runs before roadmap work), plus 1-2 small roadmap tasks of the same area. If the next work must stay alone (release, Android, e2e-heavy, Sonar workflow), the fix goes in its own file. A task that depends on the fix goes in the same bundle after it.
- E2E spec names (CI2b): every task's Playwright file is e2e/tests/<task id in lower case>-<words>.spec.ts (e.g. kdsr3-call-again.spec.ts for KDSR3). If GitHub e2e fails on a bundle, runner2 reverts only the tasks whose spec files failed, pushes, and merges the rest (summary "PARTIAL: e2e failed in X"). If an older spec fails, it cannot tell which task broke it: the whole PR stays NOT merged.
- Test-before-code order (10 Dec, PRN5ad): every step with check: frontend/backend runs ALL tests. A test file for code that comes in a LATER step must be written in that later step (same step as its code), never in an earlier tests step, or the earlier step fails.
- Sonar fix for an OPEN PR (10 Dec, PRN5af): write a small file on the SAME branch with one new step name (e.g. PRN5af-code); done steps of that branch are skipped, the new commit updates the existing PR. Never re-queue the old file for it. Sonar issue details are not reachable from Claude's shell: ask Mahesh for a screenshot of the PR's Sonar issues page.

- Sonar details for a PR are public, no login (11 Dec 2026): quality gate https://sonarcloud.io/api/qualitygates/project_status?projectKey=srkneo_RestaurantPOS&pullRequest=<N> and issues https://sonarcloud.io/api/issues/search?componentKeys=srkneo_RestaurantPOS&pullRequest=<N>&resolved=false&ps=50 (open them in a browser or web fetch; the device shell has no internet). Ask Mahesh for a screenshot only if both fail. Common new-code bugs: javascript:S9383 (call a promise from a key/click handler -> prefix with void), javascript:S6848 (no onKeyDown/onClick on a div -> window keydown listener in a useEffect, like ItemOptionsDialog).
- PUSH FAILED with every step OK (network/DNS blip): the edits sit on the local branch only. Re-queue the same file with the next letter AND a new branch name (the old local branch already has the edits, so its @@replace lines would no longer match); move the old file to tasks/hold.

- BILL1b2 (12 Dec): PR: create failed with every step OK and the branch pushed: the "# " title line was 283 characters and GitHub refuses PR titles over 256. Keep the title line under 200 characters. Fix: a small file on the SAME branch with a new step name and a short title (done steps are skipped, the runner pushes and opens the PR); Claude cannot open PRs itself (403).
- BILL1b2a (12 Dec): PUSH FAILED (blip) on a branch that is ALREADY on GitHub: re-queue on the SAME branch with the next letter and a new step (a new branch would drop the already pushed steps); the runner then pushes the earlier local commit too and opens the PR.
- BUGFIX5b (13 Dec): `.receipt-row > :last-child` with `white-space: nowrap` overflowed 58 mm paper (`scrollWidth - clientWidth = 5`, `outsideRight = 1`) when a unique E2E customer name (`Bf5 Ravi <uid>`) exceeded remaining flex width; wrap `.receipt-row` (`flex-wrap: wrap`, `min-width: 0`, `max-width: 100%; overflow-wrap: anywhere` instead of `white-space: nowrap`).
- SQ3d (13 Dec): `SQ3d-fixes` (`check: backend`) tested `docs/sonar-false-positives.md` and `docs/quality.md` that were only added in the later `SQ3d-docs` section (`1298 passed, 1 failed`). Any file asserted by a section's tests must be created in that same section or an earlier section.
