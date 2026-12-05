---
artifact_type: detail_design
id: WB-MCP-FRAME-TRANSFORM
status: ready
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Atomic frame translation through Whiteboard MCP

## Trace and intent

Owner goal: agents should control the same Whiteboard as people, including presentation frames. [Backlog](../../BACKLOG.md), [native frame and MCP proof](../../verification/2026-12-05-frame-move-clipping.md), [validation matrix](../../VALIDATION_MATRIX.md), [MCP ADR](../../../decisions/0011-native-mcp.md), and [agent guide](../../../user/agents.md) show that `patch_elements` can move a simple nested frame when the agent supplies every element's new coordinates in one batch. It does not discover descendants. `get_scene` projects at most 500 elements, and `patch_elements` accepts at most 500 patches, so a larger group cannot be safely translated by that workflow. A frame-only patch leaves children behind.

Add one server-computed translation tool for a live native frame and its live transitive descendants. Preserve the single durable writer, exact revision fencing, per-key audit and browser convergence. This is an additive MCP/command contract and audit schema change, so repository Rule 6 requires specific design approval before implementation.

## Public MCP contract

`move_frame({sceneRef:{workspaceId,sceneId},requestId,expectedSequence,frameId,dx,dy})` requires `scene:write`; a write-only key may use a frame ID and revision supplied by the owner. `frameId` uses the existing native element ID grammar. `dx` and `dy` are finite scene-coordinate numbers; at least one must be nonzero. The move is relative to the durable current coordinates at the fenced revision. The response is the existing mutation receipt and scene URL, with no element list, count, names or projection. `scene:read` remains independent.

An exact same-byte retry with the same request ID returns the existing receipt; changed arguments with that ID return `REQUEST_ID_REUSED`. A stale `expectedSequence` returns `CONFLICT` before changing any element. Invalid/deleted/non-frame targets, nonfinite or overflowing results and unsupported cross-boundary arrow bindings fail without a receipt or partial update. The public guide will include frame IDs/revisions, nested-frame semantics, retry flow and the existing manual-patch alternative.

## Durable algorithm and authority

1. MCP validates the strict envelope and sends one signed command with `op: "translate_frame"`, `frameId`, `dx`, `dy` through the existing `submitMutation` path. No scene content is fetched or interpreted by the MCP adapter.
2. Go adds `move_frame` to the current agent tool allowlist, `scene:write` scope and exact tool/op pairing; its capability signs the original command bytes. The Go audit records key ID, target, tool, correlation and outcome. No direct Go scene write or Portainer/SSH path is introduced.
3. Inside the existing transaction and sequence fence, Node resolves the live `frame` or `magicframe` and recursively discovers all live descendants by `frameId` from the durable document. It translates `x/y` of each element once, including nested frames and their children. Local `points`, frame membership, ordering, files and presentation order remain unchanged. Locked descendants move with their containing frame. The native editor browser test verified that behavior for one locked child, with a second browser and reload; nested locked frames remain an acceptance case.
4. Before producing an update, inspect arrow bindings at the closure boundary. If an arrow inside the moved closure binds an endpoint to an element outside it, or an outside arrow binds to a moved element, reject with `FRAME_BOUNDARY_BINDING_UNSUPPORTED`. This prevents a geometry change that would leave a connected arrow visually wrong. Internal bindings whose endpoints all move together retain their relative geometry. A separate parity slice must implement cross-boundary arrow reflow, including elbow arrows, before claiming unrestricted frame movement.
5. The existing candidate validator checks the resulting native schema, finite coordinates, 25 MiB materialized scene and 1 MiB update cap. One receipt, update row and collab audit row commit with the translated update; browser peers receive that exact update. If the affected group exceeds the update cap, return a bounded explicit failure with no partial write. Do not split one frame move into multiple revisions.

The durable writer, not an agent-supplied list, owns descendant closure. This avoids stale projections, omissions and a write-only key learning scene structure through the result. The operation is idempotent only through its existing request ID receipt; relative deltas must never be applied twice under the same request ID.

## Schema, rollout and rollback

Add `translate_frame` to the shared command union and Node parser. Add `move_frame` to MCP discovery, Go bridge tool/op validation and agent audit scope/list. After the pending `add_elements` migration `000030`, migration `000031` adds `move_frame` to the `agent_operation_audit.tool` check constraint without deleting existing rows. If `000030` changes before release, reserve the next free migration number at implementation. The prior application binary can run against the additive constraint. A down migration must refuse to remove the value while audit rows use it. No scene schema, asset, key format or deployment topology change is proposed.

## Rejected alternatives

- Client-side descendant discovery alone: the current 500-element projection and 500-patch cap make it incomplete for large scenes; it is retained as a documented small-group workaround.
- Implicitly change the existing `patch_elements` behavior when a frame's `x/y` is patched: would silently alter the field-patch contract and break callers that deliberately move only a frame boundary.
- Add a second Excalidraw/community MCP writer: would bypass Whiteboard's Go authority, exact sequence fence and durable collab audit.
- Silently retain cross-boundary arrow bindings without geometry work: would produce a schema-valid but visually inconsistent scene. This design fails closed until the separate binding slice is implemented.

## Verification and docs

- Shared-contract unit tests: strict input, nested-frame closure, deleted descendants, duplicate/cyclic references, locked children, zero/nonfinite deltas, coordinate overflow, internal and cross-boundary arrow bindings, and update-size failure.
- Go bridge and migration tests: current scope/target/revocation, exact tool/op pairing, audit persistence failure, migration up/down with preserved audit rows.
- Disposable real-stack acceptance: two independently keyed agents and two signed-in browsers; one move commits, stale competing move conflicts with no partial write, same-byte retry reuses receipt, refresh/retry converges, user then edits a moved child and the agent sees that edit. Include a group larger than 500 elements to prove server-side discovery without scene projection.
- Visual acceptance: native editor drag and `move_frame` produce equivalent coordinates for nested/locked children and internal arrows; cross-boundary arrow case is rejected without changing the canvas. Production-origin and owner-supplied-agent canaries remain release gates.
- Reconcile [human and agent-readable guide](../../../user/agents.md), MCP tool catalog/schema resource, [validation matrix](../../VALIDATION_MATRIX.md), [backlog](../../BACKLOG.md), [context](../../../CONTEXT.md), [changelog](../../../releases/CHANGELOG.md) and the MCP ADR after implementation. No public docs are changed to claim the tool exists before rollout.

## Decision requested

Approve this additive `move_frame` tool, server-side descendant translation, explicit cross-boundary binding denial and audit migration before implementation under repository `AGENTS.md` Rule 6. The owner has already authorized the overall agent-control goal; this review is for the precise public API and persistence contract.
