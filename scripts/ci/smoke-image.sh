#!/bin/sh
set -eu

role=$1
image=$2
case "$role" in
  backend)
    docker run --rm --platform linux/amd64 --entrypoint sh "$image" -ec '
      test -x /app/server && test -x /app/feature-worker &&
      test -s /app/migrations/000029_pending_scene_duplicate.up.sql &&
      migrate -version && psql --version && pg_dump --version'
    ;;
  collab)
    docker run --rm --platform linux/amd64 --entrypoint node "$image" --input-type=module -e '
      const { configuration, startServer } = await import("./collab/dist/server.js");
      if (typeof configuration !== "function" || typeof startServer !== "function") process.exit(1);'
    ;;
  mcp|frontend)
    id=
    trap '[ -z "$id" ] || docker rm -fv "$id" >/dev/null' EXIT
    if [ "$role" = mcp ]; then
      id=$(docker run -d --platform linux/amd64 \
        -e WHITEBOARD_API_URL=http://127.0.0.1:8080 \
        -e WHITEBOARD_PUBLIC_URL=http://127.0.0.1:8080 \
        -e MCP_AUDIT_PATH=/var/lib/whiteboard-mcp/audit.jsonl "$image")
      set -- node -e 'fetch("http://127.0.0.1:3002/mcp").then(r => process.exit(r.status === 401 ? 0 : 1)).catch(() => process.exit(1))'
    else
      id=$(docker run -d --platform linux/amd64 "$image")
      set -- sh -ec 'wget -qO- http://127.0.0.1/healthz | grep -Fx ok && wget -qO- http://127.0.0.1/ | grep -qi "<!doctype html>"'
    fi
    for attempt in $(seq 1 30); do
      if docker exec "$id" "$@" >/dev/null 2>&1; then exit 0; fi
      sleep 1
    done
    printf 'Runtime smoke failed for %s\n' "$role" >&2
    exit 1
    ;;
  *) exit 2 ;;
esac
