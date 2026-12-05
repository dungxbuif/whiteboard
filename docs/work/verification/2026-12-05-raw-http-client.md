# Raw Streamable HTTP interoperability check — 2026-12-05

Goal: verify that a client using ordinary JSON-RPC HTTP requests, without the project's MCP SDK client, can initialize the packaged MCP adapter with two independent dummy keys, discover the `add_elements` release-candidate catalog and native frame resource, and cannot reuse one principal's session under another key. This extends the [two-stdio-agent proof](2026-12-05-two-stdio-agents.md) and [MCP release-candidate evidence](2026-12-05-mcp-add-elements.md). It does not replace the owner's independent external agent or production-origin [canary](2026-12-05-add-elements-external-agent-canary.md).

Small task exemption: yes. Reason: a local test fixture and verification note for the already approved MCP contract; no product implementation, schema, security policy, runtime configuration or public API changes. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

## Intended check

The [raw client fixture](2026-12-05-raw-http-client.mjs) runs inside the MCP Linux/amd64 runtime image. It starts one dummy Go-auth endpoint on loopback, then the actual packaged MCP HTTP server. Each key sends JSON-RPC `initialize`, `notifications/initialized`, `tools/list` and `resources/list`. Require two distinct session IDs, 14 tools including `add_elements`, the native frame schema resource, and HTTP 403 when the second key presents the first key's session. The fixture logs counts only and stops both local servers. It does not call scene mutations or a real Go authority.

Run with network disabled, read-only image and fixture, writable scratch tmpfs, an empty environment containing only safe paths, and CPU/memory/process/file/duration limits. No production URL or credential is used. The exact image command:

```sh
rtk proxy docker run --rm --platform linux/amd64 --network none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --cpus=1 --memory=512m --pids-limit=64 --ulimit fsize=1048576:1048576 --mount type=bind,src=/Users/dungxbuif/workspace/projects/devtool-wb-mcp-add-elements/docs/work/verification/2026-12-05-raw-http-client.mjs,dst=/app/raw-smoke.mjs,readonly --entrypoint /usr/bin/env whiteboard-mcp-wb-mcp-rc:3038f69 -i HOME=/tmp TMPDIR=/tmp PATH=/usr/local/bin:/usr/bin:/bin /usr/bin/timeout 15s /usr/bin/node /app/raw-smoke.mjs
```

The current image tag is a local baseline, not a released digest. Rebuild and rerun after any approved dependency change. Update only internal verification and validation matrix for this test-only addition; human/public MCP guides already describe the 14-tool release candidate and require no behavior change.

## Result

The command above exited 0 and printed `raw sessions=2 tools=14 frame-schema=present cross-key-session=403`. It used two distinct JSON-RPC session IDs and no SDK client transport. The test proves packaged HTTP discovery and principal-bound session denial with a dummy authentication server; it does **not** prove production proxy behavior, Go authorization, any scene write, or interoperability with the owner's future agent.
