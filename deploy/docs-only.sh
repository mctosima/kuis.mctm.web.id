#!/usr/bin/env bash
# docs-only.sh < <changed files>: prints true when all of them are documents that no test reads, and otherwise false.
# Anything unknown, also an empty list, is false, so the tests run.
set -euo pipefail
files=$(cat)
if [ -z "$files" ] || grep -qvE '^(docs/.+|[^/]+\.md|\.claude/(skills|agents)/.+\.md)$' <<< "$files"; then
  echo false
else
  echo true
fi
