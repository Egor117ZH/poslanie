#!/usr/bin/env bash
set -Eeuo pipefail
repo=/var/lib/poslanie-deploy/repo
target=/var/www/poslanie
export GIT_TERMINAL_PROMPT=0
git -C "$repo" fetch --no-tags origin preview
sha=$(git -C "$repo" rev-parse --verify FETCH_HEAD)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
release="$target/releases/$sha"
if [[ ! -d "$release" ]]; then
 stage=$(mktemp -d "$target/releases/.staging.XXXXXX")
 trap 'rm -rf -- "$stage"' EXIT
 git -C "$repo" archive "$sha:site" | tar -xf - -C "$stage"
 test -f "$stage/index.html" && test -f "$stage/styles.css" && test -f "$stage/app.mjs"
 chmod -R a+rX "$stage"
 mv -- "$stage" "$release"
 trap - EXIT
fi
ln -sfn "releases/$sha" "$target/.next"
mv -Tf "$target/.next" "$target/current"
printf 'POSLANIE preview: %s\n' "$sha"
