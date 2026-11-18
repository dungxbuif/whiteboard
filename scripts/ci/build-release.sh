#!/bin/sh
set -eu

mode=${1:-local}
case "$mode" in
  local) prefix=devtool-preflight ;;
  push)
    : "${CI_COMMIT_SHA:?source commit required}"
    : "${CI_COMMIT_TAG:?source tag required}"
    test "${LAB_REGISTRY_HOST:?registry host required}" = registry-gitlab.dungxbuif.com
    test "$CI_PROJECT_PATH" = homelab/devtool
    : "${LAB_REGISTRY_PUSH_USER:?registry username required}"
    : "${LAB_REGISTRY_PUSH_PASSWORD:?registry password required}"
    prefix="$LAB_REGISTRY_HOST/$CI_PROJECT_PATH"
    DOCKER_CONFIG=$(mktemp -d)
    export DOCKER_CONFIG
    trap 'rm -rf "$DOCKER_CONFIG"' EXIT
    printf '%s' "$LAB_REGISTRY_PUSH_PASSWORD" |
      docker login "$LAB_REGISTRY_HOST" --username "$LAB_REGISTRY_PUSH_USER" --password-stdin
    : > release.env
    ;;
  *) exit 2 ;;
esac

for role in backend collab mcp frontend; do
  context=.
  if [ "$role" = backend ]; then context=src/backend; fi
  if [ "$mode" = push ]; then
    repository="$prefix/$role"
    image="$repository:$CI_COMMIT_SHA"
    set -- --label "org.opencontainers.image.source=$CI_PROJECT_URL" \
      --label "org.opencontainers.image.revision=$CI_COMMIT_SHA" \
      --label "org.opencontainers.image.version=$CI_COMMIT_TAG"
  else
    image="$prefix-$role"
    set --
  fi
  docker build --pull --platform linux/amd64 --file "src/$role/Dockerfile" --tag "$image" "$@" "$context"
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/amd64
  sh scripts/ci/smoke-image.sh "$role" "$image"
  if [ "$mode" = push ]; then
    docker push "$image"
    ref=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image" |
      awk -v repo="$repository" 'index($0, repo "@sha256:") == 1 { print; exit }')
    printf '%s\n' "${ref##*@}" | grep -Eq '^sha256:[0-9a-f]{64}$'
    key=$(printf '%s' "$role" | tr '[:lower:]' '[:upper:]')
    printf 'DEVTOOL_%s_IMAGE=%s\n' "$key" "$ref" >> release.env
  fi
done
