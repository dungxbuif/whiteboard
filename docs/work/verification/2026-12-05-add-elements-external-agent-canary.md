# Owner-supplied agent and production `add_elements` canary

This is the acceptance procedure for the approved [native element ticket](../tickets/WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md) and [draft review PR](https://github.com/dungxbuif/whiteboard/pull/1). It is not evidence of a production deployment or of the owner's independent agent connecting. The existing baseline production MCP canary covers the older 13-tool release; this procedure covers the **14-tool release candidate**.

Small task exemption: yes. Reason: documentation-only acceptance checklist for an already approved contract. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

## Preconditions

1. Fix and regression-test the [bound-text reload defect](../tickets/WB-MCP-BOUND-ELEMENT-ORDER/DETAIL_DESIGN.md), then resolve or explicitly disposition the separate [dependency release gate](../tickets/WB-MCP-DEPENDENCIES/DETAIL_DESIGN.md) and [direct-command boundary](../tickets/WB-MCP-COMMAND-BOUNDARY/DETAIL_DESIGN.md) under their review rules before promotion. Build and pin Linux/amd64 images. The `homelab-ops` pipeline applies declared migration `000030` before deploying the Go API and MCP adapter; record image digests and migration version. Follow [MCP operations](../../operations/mcp.md) for rollback: do not down-migrate after `add_elements` audit rows exist.
2. From the owner's agent, record client name/version, platform, MCP transport, and whether its secret store can attach `Authorization: Bearer` to Streamable HTTP. The production endpoint is `https://whiteboard.dungxbuif.com/mcp`. If the client supports only stdio, use the documented remote adapter and a client-local journal; server-side Go/collab audit remains authoritative.
3. In an owner-controlled test workspace, create a disposable scene and two independent, short-lived scene-targeted keys with `scene:read` and `scene:write`. Add `scene:export` only for export checks. Keep one key in the owner-supplied agent's protected configuration and one in the second agent's protected configuration. Use two signed-in browser principals. Never copy keys into chat, repository files, screenshots, shell history, or evidence. Record only key IDs or redacted suffixes.
4. Capture a pre-test snapshot of the scene, saved `presentationOrder`, current sequence, Go audit count, and production service health. If the scene is not disposable or the release is not healthy, stop before mutation.

## Acceptance sequence

| Step | Action | Required evidence |
| --- | --- | --- |
| Discovery | Both agents initialize independently and call `listTools`, `listResources`, and one `whiteboard://elements/` schema resource. | Each sees **14 tools**, including `add_elements`; schema is JSON and accepts the documented frame/child example. Wrong key and non-target scene calls are denied. |
| Native create | Owner-supplied agent reads the scene sequence, then calls `add_elements` with one `frame` and a child `rectangle`/`text` in one batch, using a unique request ID. | Exactly one durable receipt, created IDs, frame-child relationship and Go plus adapter `add_elements`/`scene:write` audit attribution. |
| Two-agent conflict | After the first create, both agents read the latest sequence. Arrange two writes from that same sequence; the loser reads the new sequence and submits a new request ID. | One accepted mutation at the original sequence, one `CONFLICT` without a new receipt, successful refreshed retry, and no duplicate element IDs. A renderer `RENDER_BUSY` is pre-admission and must not be counted as a writer conflict. |
| Replay | Repeat one accepted call with byte-identical arguments and request ID, then reuse that ID with changed arguments. | Exact replay returns the original receipt and does not increment sequence; changed-body reuse is rejected. |
| Browser convergence | With both browsers open, compare native IDs, types, coordinates, frame references and slide navigator order to the latest durable projection. Close both browsers, let an agent add a second frame, then open two fresh sessions. | Both fresh browsers show all frames in saved `presentationOrder`, including older implicit frame IDs before new frames; `magicframe` is not a slide. Editing and reload retain native elements. |
| Revocation and reconnect | Disconnect/reconnect agent B. Revoke agent A's key, then try read, new write and exact old-receipt replay with A. | B reconnects and writes; A is denied for all three calls, while B and both browsers remain usable. Server audit records denials without leaking arguments or credentials. |
| Export if scoped | Agent B exports JSON/SVG/PNG and downloads using its key. Revoke or let the artifact expire, then retry download. | Export revision matches the captured scene; unauthenticated, expired and revoked downloads fail. This does not establish PDF/PPTX or frame-only screenshot support. |

## Evidence to retain and cleanup

Record endpoint and origin, production image digests, migration version, agent name/version/transport, sanitized request IDs, durable sequences/receipts, key-attributed Go/collab audit IDs, adapter observations, browser screenshots of both slide navigators, exact pass/fail per step, and service health before/after. Keep secrets, raw scene contents and unredacted bearer headers out of evidence. Remove the disposable scene and revoke both test keys after proof, retaining audit metadata under normal policy. Update the [validation matrix](../VALIDATION_MATRIX.md), [release checklist](../../operations/RELEASE_CHECKLIST.md), [backlog](../BACKLOG.md), [context](../../CONTEXT.md) and release note only with observed outcomes.

The local [two-stdio-agent proof](2026-12-05-two-stdio-agents.md) and [seven-case browser plus image proof](2026-12-05-mcp-main-integration.md) are prerequisites, not substitutes for this owner-origin production acceptance.

## Anonymous public-origin preflight — 2026-12-05

Read-only checks without an agent key: `curl -fsS --max-time 12 https://whiteboard.dungxbuif.com/healthz` returned `ok`; unauthenticated `GET /mcp` returned HTTP **401**; `GET /docs/mcp.md` returned HTTP **200** and the older 2026-11-18 Markdown body still says native production write/export remains a future canary. That body conflicts with the recorded 2026-10-19 baseline release checklist and is corrected in this release candidate, but has not reached the public origin. The Markdown response used `Content-Type: application/octet-stream`; `/llms.txt` returned HTTP **200** with `text/plain`. Confirm the published Markdown content and an agent-friendly MIME type or a tested client fallback after release.

These anonymous checks establish reachability, denial and a documentation mismatch only. They do not identify the running image digest, prove 14-tool discovery, exercise scoped keys, validate the bound-text fix or satisfy the owner-agent canary.
