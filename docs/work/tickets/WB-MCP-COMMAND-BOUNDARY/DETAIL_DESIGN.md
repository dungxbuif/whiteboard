---
artifact_type: detail_design
id: WB-MCP-COMMAND-BOUNDARY
status: blocked
owner: shared
updated: 2026-12-05
approval: pending
---

# Agent command limits and audit provenance

## Trace and decision needed

The [focused source review](../../verification/2026-12-05-mcp-command-boundary-review.md) found that the MCP 100-element limit is not enforced by the public Go command route, and that the route accepts a client-supplied `tool` label for `op:add`. The [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), [MCP architecture](../../../architecture/API.md), and [native element design](../WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md) describe the intended agent path. No product code has been changed for this item.

The owner must decide two contract questions before implementation: (1) Is 100 elements per `add_elements` command a global authoritatively enforced limit, including direct agent REST calls? (2) Must Go's `tool` audit column prove the actual MCP tool executed, or may it record the authenticated caller's claimed label while `action` and principal remain authoritative? The current wording suggests the stricter interpretation for both.

## Recommended boundary and alternatives

Recommended direction if both answers are strict: validate the decoded native `op:add` count at Go and again at Node for every agent command. Move tool-specific audit attribution to a trusted server-owned decision. Keep direct bearer access to the generic command route only if its audit label is explicitly `scene_command` or another neutral value; a distinct trusted MCP adapter ingress can record `generate_diagram` or `add_elements` after its own schema/compiler validation. The trusted ingress must authenticate the adapter independently of the user's agent key and still preserve the principal, scope, scene, hash and durable receipt. Define rollout/compatibility before changing any existing audit constraint or API response.

Alternative: declare the 100 cap MCP-only and the Go `tool` column caller-claimed, then update public API, human and agent-readable docs, audit UI/runbooks and production acceptance criteria so no one treats it as authoritative MCP provenance. This avoids a new adapter trust mechanism but weakens tool-level audit claims. Reject simply trusting a client-provided `tool` string as server provenance; `generate_diagram` and `add_elements` share `op:add` and the Go route cannot infer which compiler, if any, produced the elements.

## Impact and proof plan

Potentially touched: `src/backend/internal/delivery/http/handler/agent_handler.go`, `src/backend/internal/usecase/agent_bridge.go`, `src/collab/src/commands.ts`, audit schema/constraints if the stored label changes, MCP adapter ingress, and tests. Public agent REST contract, security boundary, audit semantics and deployment configuration could change; this is **not** a small-task exemption. Do not implement without a separately approved concrete choice and migration/rollback plan.

After approval, use dummy keys and scenes in an OS-isolated loopback fixture to test 100 versus 101 elements, both add-tool labels, scope/scene denial, exact replay, Go audit attribution and Node receipt. Then run MCP/collab/Go suites, two-agent browser convergence, Linux images and production canary after a reviewed rollout. Reconcile [API](../../../architecture/API.md), [architecture](../../../architecture/ARCHITECTURE.md), [MCP operations](../../../operations/mcp.md), [human agent guide](../../../user/agents.md), its public Markdown/`llms.txt` copies, backlog, validation, context, and changelog. An ADR is required if the authoritative audit trust boundary changes.

## Approval state

Pending an owner decision on both questions and repository `AGENTS.md` Rule 6 review. The earlier approval of `add_elements` did not specify how a direct public REST caller's `tool` label becomes authoritative.

The [five-cycle direct-route attempt](../../verification/2026-12-05-mcp-command-boundary-review.md#direct-route-attempt-and-stop-condition) did not complete the proposed proof: the write returned 503 for 101 elements and 400 for one element, while the isolated Node command accepted one. The private failure is not exposed by the public Go handler, and no durable mutation was recorded. This ticket is blocked at the repository debugging stop condition pending a reviewed diagnostic fixture and the owner contract decision; the broader Whiteboard goal and other independent work remain active.
