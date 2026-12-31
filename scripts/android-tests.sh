#!/usr/bin/env bash
# ANDRETRY1 (owner, 31 Dec 2026): the unit tests of the Android apps. Robolectric downloads its Android parts during the tests; when that server is
# busy, every test that needs them fails and the release comes without the apps (3.2.6). Only then: wait and try again. A test that is really red
# fails at once. Use: bash scripts/android-tests.sh <gradle tasks>, from the root of the repository.
set -uo pipefail
cd "$(dirname "$0")/../mobile/android"
log="$(mktemp)"
for wait in 60 120 240 0; do
  if gradle --no-daemon "$@" 2>&1 | tee "$log"; then exit 0; fi
  if ! grep -qE 'MavenArtifactFetcher|status code (429|5[0-9][0-9])|Too Many Requests|Could not (GET|HEAD)' "$log" || [ "$wait" = 0 ]; then exit 1; fi
  echo "::notice::The download server is busy. Next try in $wait seconds."
  sleep "$wait"
done
exit 1
@@replace: .github/workflows/android.yml
        timeout-minutes: 15
        run: gradle --no-daemon testOnlineDebugUnitTest testOfflineDebugUnitTest
@@with
        timeout-minutes: 25
        working-directory: .
        run: bash scripts/android-tests.sh testOnlineDebugUnitTest testOfflineDebugUnitTest
