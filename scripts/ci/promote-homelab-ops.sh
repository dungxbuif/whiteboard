#!/bin/sh
set -eu

: "${HOMELAB_OPS_PUSH_USER:?promotion username required}"
: "${HOMELAB_OPS_PUSH_TOKEN:?promotion token required}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2
export GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0=
export GIT_CONFIG_KEY_1=credential.helper
export GIT_CONFIG_VALUE_1='!f() { if [ "$1" = get ]; then printf "username=%s\npassword=%s\n" "$HOMELAB_OPS_PUSH_USER" "$HOMELAB_OPS_PUSH_TOKEN"; fi; }; f'

manifest=environments/prod/devtool.json
receipt="devtool-$CI_COMMIT_TAG"
ref="refs/tags/$receipt"
for attempt in 1 2 3; do
  git clone --depth 1 --branch main --no-tags \
    https://gitlab.dungxbuif.com/homelab/homelab-ops.git "$work/$attempt"
  cd "$work/$attempt"
  python3 - "$manifest" "$receipt" <<'PY'
import json
import os
import re
import sys
from pathlib import Path

path = Path(sys.argv[1])
manifest = json.loads(path.read_text())
assert manifest["app"] == "devtool"
for role in ("backend", "collab", "mcp", "frontend"):
    image = os.environ[f"DEVTOOL_{role.upper()}_IMAGE"]
    pattern = f"registry-gitlab\\.dungxbuif\\.com/homelab/devtool/{role}@sha256:[0-9a-f]{{64}}"
    if not re.fullmatch(pattern, image):
        raise SystemExit(f"Invalid immutable {role} image")
    manifest["images"][role] = image
source_commit = os.environ["CI_COMMIT_SHA"]
if not re.fullmatch(r"[0-9a-f]{40}", source_commit):
    raise SystemExit("Invalid source commit")
manifest.update(source_commit=source_commit, source_tag=os.environ["CI_COMMIT_TAG"], promotion_tag=sys.argv[2])
path.write_text(json.dumps(manifest, indent=2) + "\n")
PY
  if [ -n "$(git ls-remote --refs origin "$ref")" ]; then
    git fetch --depth 1 --no-tags origin "$ref:$ref"
    git diff --quiet "$ref" -- "$manifest" || { printf 'Conflicting receipt %s\n' "$receipt" >&2; exit 1; }
    printf 'Receipt %s already exists for this release\n' "$receipt"
    exit 0
  fi
  git add -- "$manifest"
  git -c user.name='Devtool release bot' -c user.email=release-bot@dungxbuif.com \
    commit -m "release(devtool): promote $CI_COMMIT_TAG @ $CI_COMMIT_SHA"
  git tag "$receipt"
  if git push --atomic origin HEAD:refs/heads/main "$ref:$ref"; then exit 0; fi
  sleep "$attempt"
done
exit 1
