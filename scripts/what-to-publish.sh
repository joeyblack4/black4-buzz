#!/usr/bin/env bash
# What a commit needs published, compared with the production release that Buzz
# and the browser use now. The branches alone can't say: they also move for a
# commit that published nothing.
#   pack   a plugin changed: new downloads
#   reuse  only the browser's files changed: a release with the same two
#          downloads, so nobody in Buzz is offered an update without a change
#   (nothing) neither changed
set -euo pipefail
target=${1:?Supply a commit}
tag=$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)
published=$(git rev-parse --verify "refs/tags/$tag^{commit}")
git cat-file -e "$target^{commit}"
if ! git diff --quiet "$published" "$target" -- plugins/black4 plugins/subscriptions; then
  echo pack
elif ! git diff --quiet "$published" "$target" -- browser/site; then
  echo reuse
fi
