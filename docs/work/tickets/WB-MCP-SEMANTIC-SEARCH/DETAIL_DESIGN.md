---
artifact_type: detail_design
id: WB-MCP-SEMANTIC-SEARCH
status: ready
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Bounded scene search for Whiteboard agents

## Problem and source context

The owner wants agents to find and edit content on a shared Whiteboard, including scenes larger than the current `get_scene` limit of 500 elements or 256 KiB. The [backlog](../../BACKLOG.md), [validation row](../../VALIDATION_MATRIX.md), [Plus MCP comparison](../../verification/2026-12-05-excalidraw-plus-mcp-catalog.md), [MCP ADR](../../../decisions/0011-native-mcp.md), and existing agent guide establish the intent. Official Plus documents `search_scene_content`; this design provides a native, scoped equivalent, not an Excalidraw+ proxy. "Semantic" here means element text/type/frame matching; no embeddings, generative inference, or fuzzy ranking.

## Proposed public contract

Add `search_scene_content({workspaceId,sceneId,query?,types?,frameId?,cursor?,limit?})` to the native MCP. Require at least one of nonblank `query`, nonempty `types`, or `frameId`; `query` is 1–200 Unicode characters after trim. `types` contains 1–10 distinct supported native element types; `frameId` is a native element ID. `limit` defaults to 25 and is 1–50. `cursor` is an opaque token issued by the previous page; all filters and limit remain identical across pages. Result: `{workspaceId,sceneId,sequence,items:[{element}],nextCursor?}`. `items` contain complete supported native elements, including text and bindings, but never embedded image asset bytes or unrelated `appState`/`files`. A matched element's file reference can be resolved only through existing authorized asset/export surfaces.

Text matching is case-insensitive Unicode normalization with common separator folding (space, hyphen, underscore). Search only searchable element text (`text`, `label` where present); no private metadata, `customData`, file payload, or deleted elements. `types` and `frameId` are conjunctions with text; `frameId` means direct membership through `frameId`, not recursive descendants. Results follow durable element array order. An unfiltered large-scene read is a separate future contract: this tool intentionally requires a locator and does not bypass `scene:export` for bulk extraction. The human guide and machine-readable MCP descriptions must state those semantics and show a frame/text query followed by revision-fenced patch.

Each response, including MCP framing, stays below the existing 256 KiB cap. The collab service fills the page until the next element would exceed a conservative serialized budget; it then returns a cursor to that element. A single matching element that cannot fit returns `PROJECTION_TOO_LARGE`, with guidance to use authorized export. The cursor binds workspace, scene, sequence, filter hash, limit, and next element offset; it is HMAC protected with a domain-separated key derived from the already configured collab service secret and expires after five minutes. Secret rotation invalidates outstanding cursors. It is never accepted as authorization. If the scene sequence changed, return `CONFLICT` and require a fresh search, so agents cannot mix pages from different revisions. A malformed/expired/mismatched cursor returns `INVALID_INPUT` without revealing scene existence. Bound the scan to the existing 64 MiB snapshot limit and a measured CPU/time budget; record latency and tune the threshold using an isolated large-scene benchmark before shipping. Do not silently return incomplete search results.

## Authority and implementation seams

MCP validates the strict request and forwards only bounded filters/cursor through Go. Go adds an audited `search_scene_content` operation with `scene:read` and its own strict query validation. `AgentBridge` mints the existing signed room decision, then calls a new allowlisted `search-content` collab operation with a 256 KiB response cap. Collab verifies the signed `scene:read` decision, enters the existing workspace/scene transaction and fresh ACL check, loads the Yjs document, materializes/searches locally, and returns only the page. It must not call `readProjection` because that method rejects large scenes before filtering. Preserve tenant/scene scoping at every layer and never treat cursor contents as a principal or grant.

Likely touched files: MCP server/schema/docs; Go `agent_handler.go`, `agent_bridge.go`, `agent_audit.go`, scope map and collab client allowlist; collab `server.ts`, `persistence.ts`, focused matcher/cursor helper; next additive backend migration for `agent_operation_audit.tool` check constraint. Coordinate migration numbering with the pending `WB-MCP-ADD-ELEMENTS` design; never edit historical `000013`. Current persistence transaction holds workspace and document locks during materialization, so benchmark lock duration and memory before finalizing scan budget. Use the existing fresh ACL and decision expiry checks after the read, plus audit of success, denial and invalid input. No new scope or key type is proposed.

## Alternatives and risk

Repeated `get_scene` calls cannot pass the 500-element cap. Returning the full export under `scene:read` would weaken the existing export boundary and overrun MCP framing. A new external search index would add synchronization and authorization drift. On-demand filtering is simpler and uses the durable source of truth, but large scenes may hold locks too long; the benchmark and an explicit overload error gate shipment. Search may expose text from any element the key can read in its authorized scene, which is the current `scene:read` model; no cross-scene search.

## Verification and reconciliation

1. Unit tests: normalization, separators, Unicode, type/frame conjunctions, order, empty-query rejection, oversized element and page byte accounting, cursor tampering/expiry/filter mismatch/sequence change.
2. Integration tests on disposable PostgreSQL: >500-element scene searchable without a full projection; two pages have no duplicates; concurrent edit yields `CONFLICT`; revoked key, wrong workspace, inactive scene, cross-scene cursor and scope-only key are denied. Check Go and MCP audit attribution and response caps. Test migration up/down with existing audit rows preserved.
3. Measure a near-limit snapshot for search latency, memory and lock wait while another writer operates. Set a documented budget from the measurement; fail with a distinct bounded error instead of partial results.
4. Real-stack two-key/two-browser test: agent A locates frame/text, agent B writes between pages, A refreshes on conflict and both browsers converge. Verify public human agent guide and machine-readable tool schema/examples.
5. Run affected Go/MCP/collab tests and real-stack spec; update requirements/API reference as needed, architecture flow, MCP ADR if the boundary changes, agent guide, changelog, backlog, validation matrix and context. No DB entity or public UI change beyond the audit enum migration; ERD update only if that surface documents the enum.

## Decision requested

Approve the exact additive read-only MCP search contract, audited Go/collab route and additive audit constraint migration under repository `AGENTS.md` Rule 6 before implementation. The owner's broad agent-control request establishes the goal; Rule 6 still requires review for this new public contract and database migration.
