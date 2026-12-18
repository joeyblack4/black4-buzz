#!/usr/bin/env bash
set -euo pipefail

channel=${1:-}
target=${2:-}
reviewer=${3:-}
case "$channel" in
  machine-staging|machine-stable) ;;
  *) echo "Choose machine-staging or machine-stable." >&2; exit 1 ;;
esac
if [[ ! "$target" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Use the full 40-character commit SHA." >&2
  exit 1
fi

git fetch --prune origin '+refs/heads/*:refs/remotes/origin/*'
if ! git cat-file -e "$target^{commit}" 2>/dev/null; then
  echo "Commit $target is not present locally." >&2
  exit 1
fi

previous=$(git rev-parse --verify "refs/remotes/origin/$channel" 2>/dev/null || true)
on_main=false
if git rev-list --first-parent refs/remotes/origin/main | grep -Fx "$target" >/dev/null; then
  on_main=true
fi

if [[ "$channel" == machine-staging && "$on_main" != true ]]; then
  echo "The machine-staging candidate must be on origin/main." >&2
  exit 1
fi

if [[ -n "$previous" ]]; then
  if ! git merge-base --is-ancestor "$previous" "$target"; then
    echo "The candidate must fast-forward $channel." >&2
    exit 1
  fi
else
  # First bootstrap before origin/machine-stable or origin/machine-staging exists.
  stable=$(git rev-parse --verify refs/remotes/origin/stable 2>/dev/null || true)
  if [[ "$on_main" != true ]] && { [[ -z "$stable" ]] || ! git merge-base --is-ancestor "$stable" "$target"; }; then
    echo "The initial $channel commit must be on origin/main or fast-forward origin/stable." >&2
    exit 1
  fi
fi

if [[ "$channel" == machine-stable ]]; then
  if [[ "$on_main" != true ]]; then
    bash "$(dirname "$0")/check-hotfix-source.sh" "${previous:-$stable}" "$target" main machine-staging
  elif [[ ! "$reviewer" =~ [^[:space:]] ]]; then
    echo "An agent review is required for machine-stable promotion from main." >&2
    exit 1
  fi
fi

echo "$previous"
