#!/usr/bin/env bash
# no-skipped-tests.sh <base commit>: fails when a new line turns off a test, a type check, or a lint rule without "reason: ..." on that line.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
off='(test|it|describe)\.(skip|only|fixme)\(|@ts-(ignore|nocheck|expect-error)|eslint-disable|t\.Skip(Now|f)?\(|//[[:space:]]*nolint'
found=$(git diff -U0 "$1" HEAD -- . ':!*.md' ':!deploy/no-skipped-tests.sh' | grep -E '^\+[^+]' | grep -E "$off" | grep -vi 'reason:' || true)
[ -z "$found" ] || { echo "$found"; echo 'Turned off without "reason: ...".'; exit 1; }
