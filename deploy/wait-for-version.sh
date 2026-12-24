#!/usr/bin/env bash
# wait-for-version.sh <url> <commit> <seconds>: succeeds when the address still answers with this commit
# 20 seconds after it first did, so a server that is taken back does not count.
set -euo pipefail
want="{\"commit\":\"$2\"}" end=$((SECONDS + $3)) pause=${PAUSE:-20}
answer() { curl -fsS --max-time 10 -H 'Cache-Control: no-cache' "$1" 2>&1 | head -c 200 || true; }
while [ "$SECONDS" -lt "$end" ]; do
  if [ "$(answer "$1")" = "$want" ]; then
    sleep "$pause"
    [ "$(answer "$1")" != "$want" ] || { echo "$1 runs $2."; exit 0; }
  fi
  sleep 5
done
echo "$1 does not run $2. Its last answer: $(answer "$1")"
exit 1
