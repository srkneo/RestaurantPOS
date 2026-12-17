#!/usr/bin/env bash
# CI4 (Mahesh, 17 Dec 2026): runs the server tests in 8 rounds by the first letter of the test class,
# the same rounds as the runner on Mahesh's PC: A B / C / D to I / J to N / O P / Q R / S / everything else.
# Each round is its own "dotnet test --no-build" run, so the test servers of one round are freed before the
# next. Build RestaurantPOS.Tests first. Extra arguments go to every round (sonar.yml passes the coverage
# collector, so each round writes its own coverage.opencover.xml).
# Fails when a round fails or when the rounds together do not run exactly the tests that --list-tests lists.
set -uo pipefail
cd "$(dirname "$0")/.."

P=RestaurantPOS.Tests
NS=RestaurantPOS.Tests.
ROUNDS=("A B" "C" "D E F G H I" "J K L M N" "O P" "Q R" "S" "")
ALL="A B C D E F G H I J K L M N O P Q R S"
OUT=TestResults/rounds
mkdir -p "$OUT"

if ! dotnet test "$P" --no-build --list-tests > "$OUT/test-list.txt" 2>&1; then
  cat "$OUT/test-list.txt"
  echo "::error::Could not list the server tests"
  exit 1
fi
awk '/The following Tests are available/ { f = 1; next } f && /^    / { sub(/^ +/, ""); print }' "$OUT/test-list.txt" > "$OUT/names.txt"
listed=$(grep -c . "$OUT/names.txt")

# Number of listed tests in a round; $1 is its letters without spaces, empty for everything else.
count() {
  awk -v L="$1" -v ns="$NS" -v all="${ALL// /}" '
    NF {
      c = (substr($0, 1, length(ns)) == ns) ? toupper(substr($0, length(ns) + 1, 1)) : ""
      inall = (c != "" && index(all, c) > 0)
      if (L == "") { if (!inall) n++ }
      else if (c != "" && index(L, c) > 0) n++
    }
    END { print n + 0 }' "$OUT/names.txt"
}

# The dotnet test filter of a round; $1 is its letters with spaces, empty for everything else.
filter() {
  local f="" l
  if [ -n "$1" ]; then
    for l in $1; do f="$f|FullyQualifiedName~$NS$l"; done
    echo "${f#|}"
  else
    for l in $ALL; do f="$f&FullyQualifiedName!~$NS$l"; done
    echo "${f#&}"
  fi
}

fail=0
total=0
i=0
for r in "${ROUNDS[@]}"; do
  i=$((i + 1))
  want=$(count "${r// /}")
  if [ "$want" -eq 0 ]; then
    echo "Round $i (${r:-everything else}): no tests"
    continue
  fi
  echo "::group::Server tests, round $i (${r:-everything else}): $want tests"
  dotnet test "$P" --no-build --filter "$(filter "$r")" --results-directory "$OUT/round-$i" "$@" 2>&1 | tee "$OUT/round-$i.txt"
  code=${PIPESTATUS[0]}
  echo "::endgroup::"
  [ "$code" -ne 0 ] && fail=1
  got=$(grep -oE 'Total( tests)?: *[0-9]+' "$OUT/round-$i.txt" | tail -1 | grep -oE '[0-9]+$')
  got=${got:-0}
  total=$((total + got))
  if [ "$got" -ne "$want" ]; then
    echo "::error::Round $i (${r:-everything else}) ran $got tests, expected $want"
    fail=1
  fi
  echo "Round $i (${r:-everything else}): exit $code, $got tests"
done

if [ "$total" -ne "$listed" ]; then
  echo "::error::The rounds ran $total tests, but the test list has $listed"
  fail=1
fi
echo "Server tests: $total of $listed run in ${#ROUNDS[@]} rounds"
exit $fail
