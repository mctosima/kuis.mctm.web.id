#!/usr/bin/env bash
# merge-docs.sh [--check] <PR number>: the only way to merge without Martin's word (docs/10-development.md, "Notes-only PRs").
# Merges only when all of this holds: the PR is from this account and this repo and goes to the main branch; every file
# is one of the notes named in ALLOWED; and all checks are green. Uncertain = refused. --check: no merge.
set -euo pipefail
# For this project:
REQUIRED='["changes","game"]' # statuses or jobs that must exist and be green
ALLOWED='^docs/(BACKLOG|CHANGELOG)\.md$' # notes only; never add documents with steps or rules

refuse() { echo "REFUSED: $1. This PR waits for Martin's word." >&2; exit 1; }
check=""; if [ "${1:-}" = --check ]; then check=1; shift; fi
n="${1:-}"; { [ $# -eq 1 ] && [[ $n =~ ^[0-9]+$ ]]; } || { echo "usage: merge-docs.sh [--check] <PR number>" >&2; exit 2; }
api() { gh api "$@" || refuse "GitHub could not be read"; }

unset GH_REPO # gh and git must look at the same repo
me="$(api user --jq .login)"
# The merge uses the sha read here, so GitHub refuses it when a commit arrives later.
pr="$(api "repos/{owner}/{repo}/pulls/$n")"
wrong="$(jq -r --arg me "$me" '
  if .state != "open" then "the PR is not open"
  elif .draft then "the PR is a draft"
  elif .user.login != $me then "the PR is from another account"
  elif .head.repo.full_name != .base.repo.full_name then "the PR is from a fork"
  elif .base.ref != .base.repo.default_branch then "it does not go to the main branch"
  else "" end' <<<"$pr")"
[ -z "$wrong" ] || refuse "$wrong"
sha="$(jq -r .head.sha <<<"$pr")"
main="$(jq -r .base.ref <<<"$pr")"

# Looks at what the PR changed since it branched off and at the real result of the merge into the latest main branch. A moved file shows
# with both names, also when the main branch moved it.
git fetch -q origin "refs/pull/$n/head" || refuse "the commit of the PR could not be fetched"
git cat-file -e "$sha^{commit}" 2>/dev/null || refuse "the commit of the PR could not be fetched"
git fetch -q origin "refs/heads/$main" || refuse "the main branch could not be fetched"
base="$(git rev-parse FETCH_HEAD)"
# A copy in an old worktree, or one being edited, may allow more than the approved one.
git show "$base:deploy/merge-docs.sh" 2>/dev/null | cmp -s - "$0" || refuse "this script differs from the one on the main branch; update it first"
result="$(git merge-tree --write-tree "$base" "$sha" 2>/dev/null)" || refuse "it conflicts with the main branch (or git is older than 2.38)"
changes="$(mktemp)"; trap 'rm -f "$changes"' EXIT
fork="$(git merge-base "$base" "$sha")" || refuse "the point where the PR branched off was not found"
! git diff --quiet --ignore-submodules=none "$base" "$result" || refuse "there are no changes"
for ends in "$fork $sha" "$base $result"; do
  git diff --raw -z --no-renames --ignore-submodules=none --no-relative "${ends% *}" "${ends#* }" >> "$changes" || refuse "the changes could not be read"
done
# A commit that was undone later still enters the history, so every commit is checked too. A merge commit
# can hold changes that do not show here, so a PR with one is refused.
[ -z "$(git rev-list --merges "$base..$sha")" ] || refuse "the PR has a merge commit"
for c in $(git rev-list "$base..$sha"); do
  git diff-tree -r --root --no-commit-id --raw -z --no-renames --ignore-submodules=none "$c" >> "$changes" || refuse "the changes could not be read"
done
other=""
while IFS= read -r -d '' info && IFS= read -r -d '' f; do
  # Only ordinary files that are added or changed: nothing removed, no links, submodules, or executable scripts.
  if ! [[ $info =~ ^:(000000|100644)\ 100644\  && $f =~ $ALLOWED ]]; then other="$other $f"; fi
done < "$changes"
[ -z "$other" ] || refuse "not a note that may be merged without his word:$other"

# Statuses and jobs together. A single one that is red, cancelled, or unfinished stops the merge, also when the tests passed on the laptop.
# The required ones must be green; other jobs may be skipped. An older cancelled result also stops the merge.
status="$(api --paginate "repos/{owner}/{repo}/commits/$sha/status?per_page=100" | jq -s '[.[].statuses[] | {name: .context, ok: (.state == "success"), green: (.state == "success")}]')"
jobs="$(api --paginate "repos/{owner}/{repo}/commits/$sha/check-runs?filter=all&per_page=100" | jq -s '[.[].check_runs[] | {name: .name, ok: (.status == "completed" and (.conclusion | IN("success", "skipped", "neutral"))), green: (.conclusion == "success")}]')"
missing="$(jq -rn --argjson s "$status" --argjson j "$jobs" --argjson required "$REQUIRED" \
  '($s + $j) as $all | [($all[] | select(.ok | not) | .name), ($required[] | . as $w | select([$all[] | select(.name == $w) | .green] | (length > 0 and all) | not))] | unique | join(", ")')"
[ -z "$missing" ] || refuse "not green or missing: $missing"

echo "PR #$n has notes only and all checks are green on ${sha:0:7}."
[ -z "$check" ] || exit 0
[ "$(api "repos/{owner}/{repo}/pulls/$n" --jq .base.ref)" = "$main" ] || refuse "the target of the PR was just changed"
gh pr merge "$n" --merge --match-head-commit "$sha"
[ "$(api "repos/{owner}/{repo}/pulls/$n" --jq .merged)" = true ] || { echo "NOT merged; look at PR #$n on GitHub." >&2; exit 1; }
echo "Merged. Report it to Martin."
