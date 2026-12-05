# Focused source review: agent command boundary — 2026-12-05

Scope: the `add_elements` release candidate at `be136f6`, the public agent command route, Go grant/audit and Node durable writer. This is a **static, focused review**, not a full Whiteboard security audit or a production penetration test. No target code or live endpoint was executed for this review; the security-audit workflow's isolated execution controls were not established. Earlier local tests and image smoke are separate evidence.

## Trace

1. `src/mcp/src/scene-tools.ts`: the MCP `add_elements` schema accepts 1–100 complete native elements and submits one `op:add` command. `src/mcp/src/mutation-client.ts` caps the encoded command at 1 MiB.
2. `src/backend/internal/delivery/http/handler/agent_handler.go`: authenticated agent `POST /api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/commands` accepts a public JSON body containing `tool` and `mutationBase64`, up to 1.5 MiB HTTP body.
3. `src/backend/internal/usecase/agent_bridge.go`: Go accepts either `generate_diagram` or `add_elements` for `op:add`, verifies the path scene matches the encoded scene, caps decoded bytes at 1 MiB, and passes the caller-supplied tool name to `RunAuditedRemoteOperation`. It does not count nested `elements` or establish that a `generate_diagram` claim came from the typed compiler.
4. `src/backend/internal/usecase/capability_ucase.go` and `src/backend/internal/repository/postgres/agent_repo.go`: grant issuance still requires a live, scene-targeted `scene:write` key and current edit permission. `src/collab/src/persistence.ts` binds the signed grant to scene, action, request ID, payload hash and expected sequence; the writer rechecks authority and validates the resulting native scene. `src/collab/src/commands.ts` limits command count, not add-element count. The final scene is limited to 25 MiB by `src/packages/collab-contracts/src/index.ts`.

## Source-grounded gap and limits

The public Go route can accept an otherwise valid `op:add` with 101 native elements under the 1 MiB command cap, even though the MCP `add_elements` tool advertises a 100-element maximum. The same public caller can choose `tool=generate_diagram` for an arbitrary native add or `tool=add_elements` for typed output, so the Go audit tool label is **client-asserted at this route**. Identity, scope, target and durable action remain enforced; the review does not show cross-scene access, unauthenticated writes or a way to erase the audit event. The consequences depend on whether operations rely on the Go `tool` column as proof of which MCP tool ran. The current architecture calls Go operation audit authoritative, so this distinction should be settled before production `add_elements` acceptance.

No runtime reproduction or severity is assigned. The source is sufficient to identify the missing Go element-count check and caller-controlled label, but the actual audit policy and operational impact need an owner decision. Do not use production agent keys or a live service to probe this. A bounded, dummy-key, isolated-loopback test can establish the behavior after the [design decision](../tickets/WB-MCP-COMMAND-BOUNDARY/DETAIL_DESIGN.md).

## Disposition

Track under [WB-MCP-COMMAND-BOUNDARY](../tickets/WB-MCP-COMMAND-BOUNDARY/DETAIL_DESIGN.md). Preserve the current 1 MiB, scope, hash, sequence and final-scene checks. Decide whether the 100-element cap is a tool-only ergonomic limit or an authoritative command limit, and whether Go tool labels must be server-attested or explicitly documented as caller-claimed. Any change to the public route, audit meaning or security boundary needs repository `AGENTS.md` Rule 6 review. The existing owner-origin [canary plan](2026-12-05-add-elements-external-agent-canary.md) does not substitute for this decision.
