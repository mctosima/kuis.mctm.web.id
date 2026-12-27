#!/usr/bin/env bash
# Refuses Bash commands that go around the workflow (docs/10-development.md). Exit 2 = refused, and the agent reads the message.
# This is a reminder for agents on the Mac. The real lock is the ruleset of main on GitHub.
input="$(cat)"
command -v jq >/dev/null 2>&1 || { echo "The guard needs jq (brew install jq)." >&2; exit 2; }
cmd="$(jq -r '.tool_input.command // empty' <<<"$input")"
cwd="$(jq -r '.cwd // empty' <<<"$input")"
[ -n "$cmd" ] || exit 0
cmd="$(tr -d "\"'" <<<"$cmd")" # "main" and main are the same

refuse() { echo "Refused by the guard: $1 (docs/10-development.md)." >&2; exit 2; }
# Only at the start of a command, so a PR text or commit message that names it is not refused.
START='(^|[;&|(])[[:space:]]*'
START="${START}(env[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*"
GIT="${START}git([[:space:]]+-[Cc][[:space:]]+[^[:space:]]+)*[[:space:]]+"
has() { grep -qE -- "$1" <<<"$cmd"; }

if has "${GIT}push"; then
  has "${GIT}push[^;&|]*([[:space:]:]|refs/heads/)(main|master)([[:space:]]|\$)" && refuse "do not push to main; open a PR"
  has "${GIT}push[^;&|]*[[:space:]](--force[^[:space:]]*|-f|\+[^[:space:]]+)([[:space:]]|\$)" && refuse "no force push"
  if has "${GIT}push([[:space:]]+(-u|--set-upstream))?([[:space:]]+origin)?([[:space:]]+HEAD)?[[:space:]]*(\$|[;&|])"; then
    # The target folder: git -C <folder>, or the last cd <folder>, or the folder of the session.
    to="$(sed -nE 's/.*git[[:space:]]+-C[[:space:]]+([^[:space:]]+)[[:space:]]+push.*/\1/p' <<<"$cmd" | tail -1)"
    [ -n "$to" ] || to="$(grep -oE "${START}cd[[:space:]]+[^[:space:];&|]+" <<<"$cmd" | tail -1 | sed -E 's/.*cd[[:space:]]+//')"
    case "$to" in /*) ;; "~"*) to="$HOME${to#\~}" ;; *) to="${cwd:-.}/$to" ;; esac
    case "$(git -C "$to" branch --show-current 2>/dev/null)" in main|master) refuse "this folder is on main; make a branch first" ;; esac
  fi
fi
has "${GIT}(push|commit|merge)[^;&|]*[[:space:]]--no-verify" && refuse "do not skip git hooks"
has "${GIT}commit[^;&|]*[[:space:]]-(n|an|nm|anm)([[:space:]]|\$)" && refuse "do not skip git hooks"
if has "${GIT}worktree[[:space:]]+add"; then
  set -f
  # The first argument that is not an option is the folder.
  while IFS= read -r arg; do
    skip="" folder=""
    for k in $arg; do
      [ -z "$skip" ] || { skip=""; continue; }
      case "$k" in -b|-B|--reason) skip=1 ;; -*) ;; *) folder="$k"; break ;; esac
    done
    case "$folder" in *..*/.claude/worktrees/*|.claude/worktrees/?*|./.claude/worktrees/?*|/*/.claude/worktrees/?*) ;; *) refuse "worktrees only in .claude/worktrees/<name>" ;; esac
  done < <(grep -oE "${GIT}worktree[[:space:]]+add[^;&|]*" <<<"$cmd" | sed -E 's/.*worktree[[:space:]]+add//')
  set +f
fi
has "${START}gh[[:space:]]+pr[[:space:]]+merge[^;&|]*[[:space:]]--admin" && refuse "merge --admin goes around the protection of main"
has "${START}gh[[:space:]]+pr[[:space:]]+merge[^;&|]*[[:space:]]--auto" && refuse "no automatic merge; wait for Martin"
has "${START}gh[[:space:]]+api[^;&|]*/statuses" && refuse "only CI reports results"
if has "${START}gh[[:space:]]+pr[[:space:]]+create"; then
  n="$(cd "${cwd:-.}" && gh pr list --state open --json author --jq '[.[]|select(.author.is_bot|not)]|length' 2>/dev/null)"
  [ "${n:-0}" -ge 3 ] && refuse "$n PRs are open and the limit is 3; finish one first"
fi
exit 0
