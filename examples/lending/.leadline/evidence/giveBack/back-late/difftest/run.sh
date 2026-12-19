#!/usr/bin/env bash
# Native-run check for giveBack: the encoding (Run.lean) against the TypeScript function (driver.ts,
# run by Node) on cases.txt. Exit 0: every input agreed; 1: some disagreed, or the spec's post failed
# on an input within pre; 2: Node or Lean is missing, or some input failed to run (see
# bin/difftest-compare). Needs BREEZE, the Breeze folder of a code-proof checkout, and lending's
# folder in LEADLINE_REPO, built, so that .pickle/build/app/src/logic/give-back.ts exists.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
breeze=${BREEZE:?set BREEZE to the breeze folder of a code-proof checkout}
root=${LEADLINE_REPO:?set LEADLINE_REPO to the lending folder, built}
command -v node >/dev/null || { echo "difftest giveBack: NOT RUN (no node)"; exit 2; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
LEADLINE_REPO=$root node "$here/driver.ts" "$here/cases.txt" > "$tmp/native" 2>"$tmp/err" \
  || { cat "$tmp/err"; exit 2; }
(cd "$breeze/lean" && DIFFTEST_CASES="$here/cases.txt" lake env lean "$here/Run.lean") > "$tmp/lean" || exit 2
if grep -q 'post FAILS' "$tmp/lean"; then
  echo "difftest giveBack: spec post fails on some case"; grep 'post FAILS' "$tmp/lean"; exit 1
fi
sed 's/ | spec:.*//' "$tmp/lean" > "$tmp/lean.cmp"
total=$(grep -vc '^#' "$here/cases.txt")
"$breeze/bin/difftest-compare" giveBack "$tmp/native" "$tmp/lean.cmp" "$total" \
  "native faults observable: thrown exceptions, other refusals, and results whose status is not a tag or whose fee is not a safe integer"
