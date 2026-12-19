#!/usr/bin/env bash
set -euo pipefail

channel=${1:-}
target=${2:-}
case "$channel" in
  staging|stable|hotfix-preview|hotfix-stable|feature-preview|feature-stable) ;;
  *) echo "Choose staging, stable, hotfix-preview, hotfix-stable, feature-preview, or feature-stable." >&2; exit 1 ;;
esac
if [[ ! "$target" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Use the full 40-character commit SHA." >&2
  exit 1
fi

git fetch --prune origin '+refs/heads/*:refs/remotes/origin/*'
stable=$(git rev-parse refs/remotes/origin/stable)
staging=$(git rev-parse --verify refs/remotes/origin/staging 2>/dev/null || true)

if [[ "$channel" == feature-preview || "$channel" == feature-stable ]]; then
  # A feature is a single reviewed change built on current production. A
  # moving staging head never invalidates it, but a new production base does.
  if [[ "$(git show -s --format=%P "$target")" != "$stable" ]]; then
    echo "Use one commit directly on current stable. Rebuild and preview after production advances." >&2
    exit 1
  fi
  if [[ -z "$(git for-each-ref --points-at="$target" --format='%(refname)' refs/remotes/origin/core-release/)" ]]; then
    echo "Use the tip of a published core-release/* branch." >&2
    exit 1
  fi
  for ref in refs/remotes/origin/main refs/remotes/origin/staging; do
    if git merge-base --is-ancestor "$target" "$ref"; then
      echo "Use the normal promotion path for main or staging commits." >&2
      exit 1
    fi
  done
  # No changes to the release machinery, permissions, other plugins or hosts.
  if git diff --quiet "$stable" "$target" -- plugins/black4/plugin.js ||
     ! git diff --quiet "$stable" "$target" -- . ':!src/workspace/' ':!src/build.mjs' ':!plugins/black4/plugin.js' ':!tests/'; then
    echo "Include only Core workspace source, build list, plugin.js and tests." >&2
    exit 1
  fi
  echo "$stable"
  exit 0
fi

if [[ "$channel" == hotfix-preview || "$channel" == hotfix-stable ]]; then
  if ! git cat-file -e "$target^{commit}" 2>/dev/null; then
    echo "Commit $target is not present locally." >&2
    exit 1
  fi
  if ! git merge-base --is-ancestor "$stable" "$target"; then
    echo "Hotfix candidate must fast-forward stable." >&2
    exit 1
  fi
  bash "$(dirname "$0")/check-hotfix-source.sh" "$stable" "$target" main staging
  echo "$stable"
  exit 0
fi

if ! git rev-list --first-parent refs/remotes/origin/main | grep -Fx "$target" >/dev/null; then
  echo "The candidate must be on origin/main." >&2
  exit 1
fi

previous=$staging
if [[ "$channel" == stable ]]; then
  previous=$stable
  if [[ "$target" != "$staging" ]]; then
    echo "Promote and verify this exact commit on staging first." >&2
    exit 1
  fi
fi
if ! git merge-base --is-ancestor "$stable" "$target" ||
   ! git merge-base --is-ancestor "${previous:-$stable}" "$target"; then
  echo "The candidate must fast-forward $channel and contain the current stable commit." >&2
  exit 1
fi
echo "$previous"
