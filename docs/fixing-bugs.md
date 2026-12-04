# Fixing a bug from a Telegram alert (fix-bug.bat)

When no cloud AI is free, the PC can fix a bug by itself with the local model (Aider + Ollama `qwen2.5-coder:14b`).
The script finds the place, proves the bug with a test, and gives the model only a few files. Spec: `tasks/specs/BUGFIX1-local-llm-bug-fixer.md` (BUGFIX1c).

## Mahesh's three steps

1. Telegram shows an error alert (or you see a bug on a screen).
2. Double-click `E:\Projects\fix-bug.bat`, paste the alert (or type one sentence such as "Z report shows the wrong total"), then press Enter on an empty line.
3. Wait for the Telegram message. Nothing else to do.

## What the Telegram messages mean

| Message | Meaning | What to do |
| --- | --- | --- |
| Bug fix PR #n opened: ... (test + fix, all tests passed) | A new test shows the bug, the fix makes it pass, all tests pass. The PR merges by itself when the GitHub checks pass. | Nothing. Release as usual. |
| Could not fix automatically at `<step>`: ... See `...\HANDOFF.md` | The script stopped. A copy of HANDOFF.md is in `E:\Projects\tasks\bugs\<id>.md`. | Give that file to Gemini or Claude in one paste. |
| Bug fix drill passed: test + fix ready on local branch ... | Only in a fire drill (`-DrillPatch` or `-NoPr`): nothing was pushed. | Nothing. |

Steps where it can stop: `wait` (queue busy for 2 hours), `locate` (no module matched), `worktree`, `reproduce` (no failing test after 3 tries), `fix` (test still fails after 3 tries), `check` (other tests fail after the fix), `ship` (push or PR failed).

## How it works (one line per step, also in `C:\Users\yadav\aider-logs\fix-bug.log`)

1. **input**: the paste is saved in `%TEMP%\pos-bug-<yyyyMMdd-HHmm>\input.txt`.
2. **wait**: while `tasks\queue` has task files or runner2 runs, it waits (check every 2 minutes, up to 2 hours). Then it writes `tasks\queue\bugfix.lock` (its process id); queue-watch.ps1 skips its run while that process is alive. The lock is removed at the end, also on failure.
3. **parse**: exception type, message, logger category, the `where:` (or `Failed in:` / `Called by:`) frames, request method + path, version. Today's alert format (no frames) works too, and so does a pasted .NET stack trace or a plain sentence.
4. **locate**: with `docs/module-map.json` when it exists (BUGFIX1b), otherwise from the folders: frame files first, then the class named by the logger category, then its namespace, then the API path, then keywords. At most 4 files go to the model; `context.md` holds the paste, the module NOTES.md, CONVENTIONS.md and the code around the failing line.
5. **worktree**: a separate copy `%TEMP%\pos-bug-<id>\repo` on branch `fix/bug-<id>` from `origin/master`. `E:\Projects\RestaurantPOS` itself is never touched.
6. **reproduce**: Aider writes one test (`RestaurantPOS.Tests/Bugs/Bug<id>Tests.cs`, or `src/bugs/Bug<id>.test.jsx` for a screen bug). It must fail, and for an alert with the same exception type. Up to 3 tries.
7. **fix**: Aider may edit only the chosen files (one more from the module on request). Any change to a test file is put back and the try does not count as a fix. Up to 3 tries.
8. **check**: the module's tests, all backend tests, and `npm test` + `npm run build` when the screen code changed. If something fails, one more fix round.
9. **ship**: commit, push, PR with auto-merge, Telegram.

## Running it by hand

- With a sentence: `E:\Projects\fix-bug.bat -Text "Stock page shows the wrong unit"`
- From the clipboard: `E:\Projects\fix-bug.bat -FromClipboard`
- Only find the module and write context.md: `-DryRun`
- Every step without Aider (checks the plumbing, ends at "reproduce"): `-NoAider`
- Keep the result on the local branch, no PR: `-NoPr`
- Fire drill with a planted bug: `-DrillPatch E:\Projects\tasks\drills\<name>.patch` (implies `-NoPr`)
- Tests of the script itself: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\fix-bug\fix-bug.tests.ps1`

## Files

- `scripts/fix-bug.ps1`: the script (Aider settings copied from `E:\Projects\runner2.ps1`; keep them in step).
- `scripts/fix-bug/prompts/`: reproduce.txt, fix.txt, retry.txt (short and strict).
- `scripts/fix-bug/fix-bug.tests.ps1`: plain PowerShell tests (parsing, locating, the test-file guard, the queue wait).
- `E:\Projects\fix-bug.bat`: the double-click starter (outside the repo).
