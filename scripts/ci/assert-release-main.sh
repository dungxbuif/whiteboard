#!/bin/sh
set -eu

test "$CI_DEFAULT_BRANCH" = main
git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
test "$(git rev-parse refs/remotes/origin/main)" = "$CI_COMMIT_SHA"
test "$(git rev-parse HEAD)" = "$CI_COMMIT_SHA"
