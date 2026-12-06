---
artifact_type: detail_design
id: WB-MCP-ELEMENT-ORDER
status: in_review
owner: ai
updated: 2026-12-06
approval: owner_autonomous_design_2026-12-05
---

# Agent control of element draw order

## Decision and behavior

The app-wide [G03 gap](../../verification/2026-12-06-app-wide-mcp-gap-audit.md#G03--P1-durable-canvas-settings-and-element-stacking-order) remains after durable canvas settings. Add `reorder_elements({sceneRef,requestId,expectedSequence,elementIds})` under the existing `scene:write` authority. The list must contain every canonical element ID exactly once, including deleted tombstones; its sequence is the new back-to-front native draw order. The current `get_scene` projection exposes this order. Agents may derive front/back/forward/backward moves by rearranging the list. The command changes only the Yjs `order` array, leaving element fields, frame references, presentation order, files and app state intact.

The signed Go bridge binds the MCP tool name to one `element-order` command and the exact scene. The Node writer rejects empty/duplicate/unknown/missing IDs and bound text placed before or separated from its container by an unrelated element. The pinned Excalidraw renderer treats container and bound text as one draw block, so a separated text ID would misrepresent visual order. Existing candidate validation checks references, document limits and durable sequence. Exact request replay returns the original receipt; a new request with a stale sequence conflicts. The tool follows the same audit and migration pattern as `set_canvas_settings`. Do not truncate or silently normalize a proposed order.

This explicit order contract avoids ambiguous selection/group semantics and allows the agent to implement the four native stacking actions from the current scene. It does not claim to expose selection or viewport state. A large scene beyond `get_scene` projection or the 1 MiB mutation limit will need paged order read or a relative move tool; that remains part of the app-wide backlog and is not silently declared complete by this slice.

## Verification

Test-first: writer accepts an exact reorder while preserving element and frame data, rejects missing/duplicate/foreign IDs and invalid bound text; Go denies tool/op mismatch, read-only key and wrong scene; real two-key MCP test proves exact replay, stale conflict, scope denial, audit and a second agent edit; owner/editor browsers see overlap order before/after reload. Run affected full Go, collab and MCP suites and frontend build. Update human MCP guide, public Markdown and `llms.txt`, architecture, operations, changelog, context, backlog and validation matrix. No non-agent HTTP API, scene schema or deployment change is intended. Production still requires the protected tag/ops pipeline.

Local result: the writer's seven focused cases, nine focused PostgreSQL authority cases, real two-key MCP and live owner/editor visual overlap test pass. Full Go, MCP 151/151, collab 273/273, runtime/MCP/frontend builds pass. A review regression proved the initial writer could separate bound text from its container; the current check keeps the pair contiguous with constant work per text. The first browser attempt used a stale collab `dist` artifact; rebuilding the runtime made the same real-stack case pass. [Verification](../../verification/2026-12-06-agent-element-order.md) records scope and limits. No owner-agent or protected production acceptance is claimed.
