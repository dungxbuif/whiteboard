---
artifact_type: detail_design
id: WB-MCP-CANVAS-SETTINGS
status: in_review
owner: ai
updated: 2026-12-06
approval: owner_autonomous_design_2026-12-05
---

# Agent control of durable canvas settings

## Intent and boundary

The owner wants MCP to control the whole Whiteboard app. The [app-wide audit](../../verification/2026-12-06-app-wide-mcp-gap-audit.md#G03--P1-durable-canvas-settings-and-element-stacking-order) finds that agents cannot change the five durable canvas settings already saved by human edits. This slice adds `set_canvas_settings` to the existing scene writer. It does not change browser-local camera, selection, or the still-open element stacking-order gap. The owner already requested autonomous design and implementation in [app-wide design](../WB-MCP-APP-WIDE/DETAIL_DESIGN.md); no additional approval is needed for this slice.

## Contract

`set_canvas_settings({sceneRef,requestId,expectedSequence,settings})` requires `scene:write` on the exact scene. `settings` is a nonempty object with only `viewBackgroundColor`, `gridSize`, `gridStep`, `gridModeEnabled`, or `theme`. Values use the existing `sceneAppStateSchema`; `gridSize:null` retains the current schema's clearing behavior. Omitted keys are left unchanged. Theme remains a shared durable value because the current human editor writes it into the same canonical app state. The response is the normal durable receipt and scene URL. Exact retry returns the original receipt; stale sequence, changed-payload request reuse, missing/revoked/foreign-scene authority and invalid settings fail before a write. Go and MCP adapter audits record the tool and `scene:write` scope without logging settings.

The typed command is `{op:'canvas-settings',settings}` and is the only command in its mutation. Go maps only this tool to that operation. Node writer applies the validated patch to the Yjs `appState` map, then the existing candidate validation, sequence fence and durable receipt apply. This uses no new data table, scope or client-side write path. Migration `000060` extends the audit tool check with a guarded down migration.

## Approach and tradeoffs

Chosen: the existing MCP → Go bridge → signed collab command path, matching `reorder_presentation`. It provides one writer, identity, audit and retry contract. A direct Go scene JSON update would race the Yjs document; browser automation would change only one session and bypass durable authority. A generic app-state patch would admit unreviewed keys, so the input remains explicitly typed. Large-scene `get_scene` can fail above its projection limit, but a caller can obtain the sequence from a recent receipt or scene metadata; this slice does not widen read authority.

## Touched surfaces and verification

- Contracts/writer: `src/packages/collab-contracts/src/index.ts`, `src/collab/src/commands.ts` and `src/collab/src/commands.test.ts`.
- Authority/audit: `src/backend/internal/usecase/agent_bridge.go`, `agent_audit.go`, migration `000060`, Go authority tests.
- MCP: `src/mcp/src/scene-tools.ts`, `audit.ts`, discovery and real two-key integration tests.
- Human and agent docs: `docs/user/agents.md`, `src/frontend/public/docs/mcp.md`, `src/frontend/public/llms.txt`; internal architecture, operations, changelog, backlog, validation matrix and context are reconciled after code.

Proof requires writer RED/GREEN for patch/preservation/unknown key; Go missing-scope and tool-op binding; real MCP two-key exact retry, stale conflict, audit and reload; then affected full suites and build. A browser reload should show the chosen background/grid/theme in a fresh editor. Production image and owner-supplied external agent are separate gates. No schema change to scene content, ADR, or requirements text is expected because the five keys and shared app-state ownership already exist.

Local result: writer 2/2, focused Go authority and rollback guard, real two-key MCP path 1/1, live owner/editor browser 1/1 with rendered canvas color/grid sampling and reload, full Go, MCP 151/151 and collab 266/266 pass after isolating the disposable recovery database and adjusting one preexisting large-search test's outer setup timeout. Frontend production build is recorded in [proof](../../verification/2026-12-06-agent-canvas-settings.md). The audit-name regression discovered during broad verification was corrected before final runs. External owner agent, Linux image and protected production acceptance remain open.

## Trace

[Backlog](../../BACKLOG.md) · [validation matrix](../../VALIDATION_MATRIX.md) · [architecture](../../../architecture/ARCHITECTURE.md) · [MCP operations](../../../operations/mcp.md) · [public MCP guide](../../../../src/frontend/public/docs/mcp.md) · [app-wide gap](../../verification/2026-12-06-app-wide-mcp-gap-audit.md)
