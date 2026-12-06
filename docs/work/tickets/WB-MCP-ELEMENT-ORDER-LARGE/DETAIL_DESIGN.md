---
artifact_type: detail_design
id: WB-MCP-ELEMENT-ORDER-LARGE
status: in_review
owner: ai
updated: 2026-12-06
approval: owner_autonomous_design_2026-12-05
---

# Relative draw-order movement for large scenes

## Problem and decision

The complete-list `reorder_elements` tool requires every canonical ID and hits the `get_scene` 500-element/256 KiB projection or 1 MiB command limit. The owner requires MCP control of the whole app, including large scenes. Add `move_element({sceneRef,requestId,expectedSequence,elementId,position,anchorId?})` under the same `scene:write` authority. `position` is `front`, `back`, `before` or `after`; `anchorId` is required only for `before`/`after`. Agent-provided IDs may come from `search_scene_content`, an earlier receipt or a prior scene read. The server performs the move on authoritative Yjs order, so the caller never supplies the entire ID list.

One call moves one live element as a draw block. If it is a container, attached bound text travels with it; a bound text ID itself is rejected as a primary target (use its container). If it is a `frame` or `magicframe`, all descendants travel with it recursively, including tombstones and their bound labels. An anchor that names bound text resolves to its container; a frame anchor spans its descendants. Target and anchor must be distinct live sibling roots with the same immediate `frameId`; `front`/`back` operate among siblings within that same parent frame. Frame membership and all element fields remain unchanged. The moved block preserves its existing internal order, and all other IDs retain their relative order. If legacy frame children are interleaved, moving the frame gathers its descendants into one block; before/after refer to the anchor block's first/last position. No-op moves return the ordinary receipt but do not invent a new semantic order.

The writer must keep bound text immediately after its container, with no unrelated element between, matching the pinned Excalidraw renderer. Reject an invalid candidate atomically. Replace only the necessary Yjs `order` range/items so the command and update stay bounded even for a large scene. The existing signed Go bridge binds `move_element` to one `element-move` operation, checks exact scene and `scene:write`, and audits it. Exact request retry returns the original receipt; stale sequence and changed-payload request reuse fail. Migration `000062` adds the audit tool with a data-preserving down guard. The feature does not change selection, viewport, slide order, schema or non-agent HTTP API.

The first 30,000-element database test found that the existing candidate-validation worker exhausted its 256 MiB old-generation heap while materializing the full scene. A bounded 512 MiB/6 s worker finished validation, but the 5 s mutation decision expired during the remaining file-reference and durable-write work. Extend the signed decision lifetime consistently in Go and Node, retaining exact scene, action, payload hash, ACL version and post-validation freshness checks. Measure total 30,000-element latency and keep finite worker count, heap, queue and deadline. If the bounded worker still cannot finish, keep the capacity requirement open and document the limit rather than claiming large-scene support.

Independent review found that the Go bridge's eight-second HTTP timeout and the MCP adapter's ten-second timeout can interrupt a valid large-scene mutation. Give the command path a finite 20-second transport budget, longer than the signed decision lifetime, so a slow operation fails by authority expiry before the client abandons it. Retain shorter read timeouts. Memoize each resolved sibling root while processing a frame-heavy scene so event-loop work stays linear. Reject a deleted bound-text anchor before resolving its live container. Update architecture authority/resource docs with the measured new limits.

## Proof and documentation

Writer tests first: target/anchor unknown/deleted/cross-frame denial; front/back/before/after; bound text and nested frame atomic blocks; unchanged unrelated order; invalid existing/candidate bound relation. Real MCP two-key test: exact replay, stale conflict, scope/target/revocation and dual audit. Capacity case: at least 30,000 elements, `get_scene` rejected, locate target with bounded search, move via ID and verify order with a cursor/targeted read while another agent edits. Owner/editor browsers verify visual overlap after live move and reload. Measure command bytes, Yjs update bytes, runtime and lock wait; do not claim a large-scene solution solely from a small scene test. Run affected full Go, collab and MCP suites and frontend build.

Before code, this design records the intended API, authority and validation. After code, reconcile the human agent guide, public MCP Markdown/`llms.txt`, architecture, ops, changelog, backlog, context and validation matrix. [Complete-list tool](../WB-MCP-ELEMENT-ORDER/DETAIL_DESIGN.md) remains valid for precise small-scene permutations. Production still requires the protected source tag and `homelab-ops` deploy path.
