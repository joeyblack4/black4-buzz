#!/usr/bin/env bash
set -euo pipefail

channel=${1:-}
target=${2:-}
case "$channel" in
  staging|stable|hotfix-preview|hotfix-stable) ;;
  *) echo "Choose staging, stable, hotfix-preview, or hotfix-stable." >&2; exit 1 ;;
esac
if [[ ! "$target" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Use the full 40-character commit SHA." >&2
  exit 1
fi

git fetch --prune origin '+refs/heads/*:refs/remotes/origin/*'
stable=$(git rev-parse refs/remotes/origin/stable)
staging=$(git rev-parse --verify refs/remotes/origin/staging 2>/dev/null || true)

if [[ "$channel" == hotfix-preview || "$channel" == hotfix-stable ]]; then
  if ! git cat-file -e "$target^{commit}" 2>/dev/null; then
    echo "Commit $target is not present locally." >&2
    exit 1
  fi
  if ! git merge-base --is-ancestor "$stable" "$target"; then
    echo "Hotfix candidate must fast-forward stable." >&2
    exit 1
  fi
  if [[ -n "$staging" && "$staging" != "$stable" ]] &&
     git merge-base --is-ancestor "$staging" "$target"; then
    echo "Hotfix candidate includes unpromoted staging changes; use normal staging -> production promotion instead." >&2
    exit 1
  fi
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
