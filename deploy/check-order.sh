#!/usr/bin/env bash
# check-order.sh <approved commit> <this commit> <rollback: true|false>: fails when this commit is older than the one
# approved last, unless that is on purpose. Without this, approving a forgotten run would undo a newer release.
set -euo pipefail
[ -n "$1" ] || exit 0
order=$(gh api "repos/${GITHUB_REPOSITORY:?}/compare/$1...$2" --jq .status)
case $order in
  ahead | identical) ;;
  *)
    [ "$3" != true ] || { echo "Going back from $1 to $2."; exit 0; }
    echo "$2 is older than $1, which was approved last. To go back on purpose, re-run a release that was green."
    exit 1
    ;;
esac
