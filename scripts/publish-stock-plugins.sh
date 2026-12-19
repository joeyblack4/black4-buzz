#!/usr/bin/env bash
# Run from a full checkout under the shared plugin-release concurrency group.
set -euo pipefail
channel=${1:-}
target=${2:-}
directory=${3:?Supply a temporary download directory}
[[ "$target" =~ ^[a-f0-9]{40}$ ]] || exit 1
case "$channel" in
  staging) branch=staging; stage="staging-$target" ;;
  production) branch=stable; stage="staging-$target" ;;
  feature-preview) branch=feature-preview; stage="feature-$target" ;;
  feature-production) branch=feature-stable; stage="feature-$target" ;;
  hotfix-preview) branch=hotfix-preview; stage="hotfix-$target" ;;
  hotfix-production) branch=hotfix-stable; stage="hotfix-$target" ;;
  *) exit 1 ;;
esac
bash scripts/check-plugin-promotion.sh "$branch" "$target" >/dev/null

core=black4-core.json
subscriptions=black4-local-subscriptions.json
mkdir -p "$directory"
checksums() {
  (cd "$1" && sha256sum "$core" "$subscriptions")
}

# Keep the two digests in Git, independent of mutable GitHub release assets.
if { [ "$channel" = staging ] || [ "$channel" = feature-preview ] || [ "$channel" = hotfix-preview ] || [ "$channel" = hotfix-production ]; } &&
   ! git show-ref --quiet --verify "refs/tags/$stage"; then
  [ -f "$directory/$core" ] || { echo "Missing packed $core for $channel." >&2; exit 1; }
  pins=$(checksums "$directory")
  git -c user.name=github-actions -c 'user.email=github-actions[bot]@users.noreply.github.com' \
    tag -a "$stage" "$target" -m "$pins"
  git push origin "refs/tags/$stage"
fi
test "$(git rev-parse "refs/tags/$stage^{commit}")" = "$target"
pins=$(git for-each-ref --format='%(contents)' "refs/tags/$stage")
hash=${pins%% *}
[[ "$hash" =~ ^[0-9a-f]{64}$ ]] || { echo "Missing staging checksums." >&2; exit 1; }

if [ "$channel" = feature-production ]; then
  [[ "${TESTED_CORE:-}" = "$hash" ]] || { echo "Supply the tested Core SHA-256 from this preview." >&2; exit 1; }
  [[ "${REVIEWER:-}" =~ [^[:space:]] ]] || { echo "An independent agent review is required." >&2; exit 1; }
fi

notes() {
  local url="https%3A//github.com/$GITHUB_REPOSITORY/releases/download/$1/$core"
  printf 'Black 4 Core %s · %s\n\n' "$channel" "$target"
  printf 'Copy this link into Buzz to review the pinned download.\n\n'
  printf '    buzz://plugin-install?id=ai.black4&url=%s&sha256=%s\n\n' "${url//\//%2F}" "$hash"
  printf '    %s\n' "$pins" | sed '2s/^/    /'
}

download() {
  local tag=$1 prerelease=$2 dest=$3
  test "$(gh release view "$tag" --json isDraft,isPrerelease --jq '[.isDraft,.isPrerelease] | join(" ")')" = "false $prerelease"
  gh release download "$tag" --dir "$dest" --pattern "$core" --pattern "$subscriptions"
  local actual
  actual=$(checksums "$dest")
  [ "$actual" = "$pins" ] || { echo "Downloads differ from the staging checksums." >&2; exit 1; }
}

if { [ "$channel" = staging ] || [ "$channel" = feature-preview ] || [ "$channel" = hotfix-preview ]; } && [ -f "$directory/$core" ]; then
  test "$(checksums "$directory")" = "$pins"
  notes "$stage" > "$directory/notes.md"
  title="Core staging ${target:0:7}"
  if [ "$channel" = feature-preview ]; then
    title="Core feature preview ${target:0:7}"
  elif [ "$channel" = hotfix-preview ]; then
    title="Core hotfix preview ${target:0:7}"
  fi
  gh release create "$stage" --verify-tag --prerelease --latest=false --title "$title" \
    --notes-file "$directory/notes.md" "$directory/$core" "$directory/$subscriptions"
fi

if [ "$channel" = hotfix-production ] && ! gh release view "$stage" >/dev/null 2>&1; then
  # Direct hotfix without a prior preview prerelease: verify packed files against the recorded tag digests.
  [ -f "$directory/$core" ] && [ -f "$directory/$subscriptions" ] || { echo "Missing packed hotfix files." >&2; exit 1; }
  actual=$(checksums "$directory")
  [ "$actual" = "$pins" ] || { echo "Packed hotfix files differ from the recorded checksums." >&2; exit 1; }
  mkdir -p "$directory/verified"
  cp "$directory/$core" "$directory/$subscriptions" "$directory/verified/"
else
  download "$stage" true "$directory/verified"
fi

tag=$stage
if [ "$channel" = production ] || [ "$channel" = feature-production ] || [ "$channel" = hotfix-production ]; then
  # A retry after a successful upload can finish moving the production ref.
  tag=$(git tag --points-at "$target" --list "stable-????-??-??-${target:0:7}" --sort=-refname | sed -n '1p')
  if [ -z "$tag" ]; then
    tag="stable-$(date -u +%Y-%m-%d)-${target:0:7}"
    title="Core production ${target:0:7}"
    if [ "$channel" = hotfix-production ]; then
      title="Core production hotfix ${target:0:7}"
    fi
    gh release create "$tag" --target "$target" --latest --title "$title" --generate-notes \
      "$directory/verified/$core" "$directory/verified/$subscriptions"
  fi
  download "$tag" false "$directory/production"
fi
notes "$tag" >> "$GITHUB_STEP_SUMMARY"
