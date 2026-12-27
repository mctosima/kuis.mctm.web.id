#!/usr/bin/env bash
# clean-worktrees.sh [--delete] [worktree folder]: removes worktrees whose work is finished, from any session.
# Without --delete it only lists them. With a folder, only that one. Run it from the main folder of the repo.
# It removes one only when its PR was merged at the same commit and the folder is clean, not locked, not in use, and holds no local
# files such as .env. Otherwise it is kept, with the reason. A waiting Claude session cannot be seen as a process, so a worktree
# with a commit in the last 60 minutes is kept too, unless its folder is named.
set -euo pipefail
delete=""; if [ "${1:-}" = --delete ]; then delete=1; shift; fi
only=""; if [ -n "${1:-}" ]; then only="$(cd "$1" && pwd -P)"; fi
command -v lsof >/dev/null || { echo "STOPPED: without lsof this cannot see whether a worktree is in use."; exit 1; }
status() { git -C "$1" -c status.showUntrackedFiles=all status --porcelain --untracked-files=all "${@:2}"; }
main_dir="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
cd "$main_dir"
in_use="$(lsof -a -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' || true)"
git worktree list --porcelain | sed -n 's/^worktree //p' | tail -n +2 | while IFS= read -r w; do
  keep() { echo "keep     $w: $1"; }
  [ -d "$w" ] || { keep "the folder is gone (git worktree prune)"; continue; }
  if [ -n "$only" ] && [ "$(cd "$w" && pwd -P)" != "$only" ]; then continue; fi
  b="$(git -C "$w" branch --show-current)"; sha="$(git -C "$w" rev-parse HEAD)"
  [ -n "$b" ] || { keep "not on a branch"; continue; }
  [ -z "$(status "$w")" ] || { keep "uncommitted changes"; continue; }
  g="$(git -C "$w" rev-parse --absolute-git-dir)"
  [ ! -f "$g/locked" ] || { keep "locked"; continue; }
  if [ -z "$only" ] && [ -n "$(find "$g/logs/HEAD" -mmin -60 2>/dev/null)" ]; then keep "worked on just now (name the folder when it is finished)"; continue; fi
  if awk -v w="$w" '$0==w || index($0, w "/")==1 {f=1} END {exit !f}' <<<"$in_use"; then keep "in use"; continue; fi
  local_files="$(git -C "$w" -c status.showUntrackedFiles=normal status --porcelain --untracked-files=normal --ignored=traditional | sed -n 's/^!! //p' | grep -vE '(^|/)(node_modules|dist|build|\.next|\.venv|__pycache__|\.pytest_cache|\.ruff_cache|coverage|test-results|playwright-report|bin)/$|(^|/)\.DS_Store$' || true)"
  [ -z "$local_files" ] || { keep "local files: $(tr '\n' ' ' <<<"$local_files")"; continue; }
  pr="$(gh pr list --state merged --head "$b" --json number,headRefOid --jq ".[]|select(.headRefOid==\"$sha\")|.number" </dev/null | head -1)"
  [ -n "$pr" ] || { keep "its PR is not merged at this commit"; continue; }
  if [ -n "$delete" ]; then
    git worktree remove "$w" && git branch -q -D "$b" && echo "removed  $w (PR #$pr)"
  else
    echo "finished $w (PR #$pr)"
  fi
done
