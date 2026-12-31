#!/usr/bin/env bash
# merge-docs.sh [--check] <PR number>: the only way to merge without Martin's word (docs/10-development.md, "Docs-only PRs").
# Merges only when all of this holds: the PR is from this account and this repo and goes to the main branch; every file (also the old name
# of a moved file) is a document in docs/ and not a rule for agents; and all checks are green. Uncertain = refused. --check: no merge.
set -euo pipefail
# For this project:
REQUIRED='["changes","game"]' # statuses or jobs that must exist and be green
RULES='^docs/10-development\.md$' # working rules kept in docs/, which still wait for his word

refuse() { echo "REFUSED: $1. This PR waits for Martin's word." >&2; exit 1; }
check=""; if [ "${1:-}" = --check ]; then check=1; shift; fi
n="${1:-}"; { [ $# -eq 1 ] && [[ $n =~ ^[0-9]+$ ]]; } || { echo "usage: merge-docs.sh [--check] <PR number>" >&2; exit 2; }
api() { gh api "$@" || refuse "GitHub could not be read"; }

unset GH_REPO # gh and git must look at the same repo
rc=0; [[ x =~ $RULES ]] || rc=$?; [ "$rc" -le 1 ] || refuse "the pattern RULES in this script is not valid"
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

# Looks at the real result of the merge into the latest main branch, not at GitHub's list of files: a moved file shows with both names,
# and so does a file that the main branch has moved out of docs/ in the meantime.
git fetch -q origin "refs/pull/$n/head" || refuse "the commit of the PR could not be fetched"
git cat-file -e "$sha^{commit}" 2>/dev/null || refuse "the commit of the PR could not be fetched"
git fetch -q origin "refs/heads/$main" || refuse "the main branch could not be fetched"
base="$(git rev-parse FETCH_HEAD)"
result="$(git merge-tree --write-tree "$base" "$sha" 2>/dev/null)" || refuse "it conflicts with the main branch (or git is older than 2.38)"
changes="$(mktemp)"; trap 'rm -f "$changes"' EXIT
git diff --raw -z --no-renames --ignore-submodules=none --no-relative "$base" "$result" > "$changes" || refuse "the changes could not be read"
count=0 list="" other=""
while IFS= read -r -d '' info && IFS= read -r -d '' f; do
  count=$((count + 1)); list="$list  $f"$'\n'
  # Ordinary files only: no links (120000), submodules, or executable scripts (100755).
  if ! [[ $info =~ ^:(000000|100644)\ (000000|100644)\  ]] || ! [[ $f =~ ^docs/.+\.(md|png|jpg|pdf)$ ]] || [[ $f == *$'\n'* ]] || [[ $f =~ $RULES ]] \
    || grep -qiE '(^|/)((AGENTS|CLAUDE|GEMINI)(\.[^/]*)?|SKILL\.md)$|(^|/)\.' <<<"$f"; then other="$other $f"; fi
done < "$changes"
[ "$count" -gt 0 ] || refuse "there are no changes"
[ -z "$other" ] || refuse "not an ordinary document in docs/:$other"

# Statuses and jobs together. A single one that is red, cancelled, or unfinished stops the merge, also when the tests passed on the laptop.
# The required ones must be green; other jobs may be skipped.
status="$(api --paginate "repos/{owner}/{repo}/commits/$sha/status?per_page=100" | jq -s '[.[].statuses[] | {name: .context, ok: (.state == "success"), green: (.state == "success")}]')"
jobs="$(api --paginate "repos/{owner}/{repo}/commits/$sha/check-runs?per_page=100" | jq -s '[.[].check_runs[] | {name: .name, ok: (.status == "completed" and (.conclusion | IN("success", "skipped", "neutral"))), green: (.conclusion == "success")}]')"
missing="$(jq -rn --argjson s "$status" --argjson j "$jobs" --argjson required "$REQUIRED" \
  '($s + $j) as $all | [($all[] | select(.ok | not) | .name), ($required - [$all[] | select(.green) | .name])[]] | unique | join(", ")')"
[ -z "$missing" ] || refuse "not green or missing: $missing"

printf 'PR #%s has documents only and all checks are green on %s:\n%s' "$n" "${sha:0:7}" "$list"
[ -z "$check" ] || exit 0
[ "$(api "repos/{owner}/{repo}/pulls/$n" --jq .base.ref)" = "$main" ] || refuse "the target of the PR was just changed"
gh pr merge "$n" --merge --match-head-commit "$sha"
[ "$(api "repos/{owner}/{repo}/pulls/$n" --jq .merged)" = true ] || { echo "NOT merged; look at PR #$n on GitHub." >&2; exit 1; }
echo "Merged. Report it to Martin."
