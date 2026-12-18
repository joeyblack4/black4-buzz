#!/usr/bin/env bash
# Called after the release check refreshes origin's branches and verifies fast-forward ancestry.
set -euo pipefail
base=${1:?production base required}
target=${2:?candidate required}
shift 2

# A retry of an already published revision needs no surviving topic branch.
[[ "$target" != "$base" ]] || exit 0

for channel in "$@"; do
  ref="refs/remotes/origin/$channel"
  if git show-ref --verify --quiet "$ref"; then
    # Every common ancestor must already have shipped. Checking just the staging
    # tip misses an older, still-unreleased change after staging advances.
    ancestors=$(git merge-base --all "$target" "$ref") || {
      echo "Cannot establish the release history of $channel." >&2
      exit 1
    }
    for ancestor in $ancestors; do
      if ! git merge-base --is-ancestor "$ancestor" "$base"; then
        echo "Hotfix candidate includes unpromoted staging or main history ($channel)." >&2
        exit 1
      fi
    done
  fi
done

branches=$(git for-each-ref --contains="$target" --format='%(refname)' refs/remotes/origin/hotfix/)
if [[ -z "$branches" ]]; then
  echo "Use a commit on a published hotfix/* branch based on production." >&2
  exit 1
fi
