---
artifact_type: detail_design
id: WB-MCP-ADD-ELEMENTS
status: in_review
owner: shared
updated: 2026-12-04
approval: approved_2026-12-05_in_chat
---

# Native element creation through Whiteboard MCP

Owner approved this specific design in chat on 2026-12-05 after receiving links to this design and the pinned Excalidraw SDK design. Approval includes the additive `add_elements` tool, audit migration `000030` and atomic saved slide-order append described below.

Implementation and local verification are recorded in [the release-candidate evidence](../../verification/2026-12-05-mcp-add-elements.md). The tool, resource schemas, writer order, Go audit migration and tests are implemented locally. Production and owner-supplied external-agent acceptance remain open.

## Trace and intent

Owner request: an agent must be able to control the shared Whiteboard, including frames used as slides, while multiple agents and people edit together. The [backlog](../../BACKLOG.md) and [ADR 0011](../../../decisions/0011-native-mcp.md) record the existing 13-tool baseline: agents could generate typed diagrams or patch/delete existing elements, but could not add arbitrary supported Excalidraw elements. This blocked an external agent from drawing a frame, text or basic shape outside the preset diagram compiler.

The proposed result is one new `add_elements` MCP tool that writes validated native elements into the same durable scene and audit path as human edits. No separate canvas service or Excalidraw+ account is required.

## Contract

`add_elements({sceneRef:{workspaceId,sceneId},requestId,expectedSequence,elements:[...]})` requires `scene:write`. `elements` is 1–100 complete native elements, each accepted by the existing `nativeElementSchema`; total encoded command size remains under the current 1 MiB writer limit. IDs must be unique in the batch and absent from the durable scene. Frame children can reference a new frame in the same atomic batch. The result has the current mutation receipt, scene URL and `createdIds`; it contains no scene projection. The tool uses exact sequence fencing and the existing idempotent request ID semantics. A stale revision returns `CONFLICT`; exact retry bytes reuse the durable receipt, while a changed body with the same ID is rejected.

Agent guidance must include a stable, fetchable JSON schema resource for each supported element type plus a small frame-with-child example. The resource must be accessible with the same authenticated MCP connection and contain no scene data. Human docs show the get-scene → add-elements → conflict-refresh flow and distinguish `scene:write` from `scene:read`.

## Authority and data flow

1. MCP validates the envelope and native element list with the shared contract, then sends one `add` command via `submitMutation`; it never writes directly to PostgreSQL or Yjs.
2. Go records `add_elements` with `scene:write` in the authoritative agent audit, verifies current key/owner/target, checks one `add` command, signs a capability and releases its DB transaction before Node ingress.
3. Node's existing `commandUpdate` applies one atomic batch; the durable document validator checks references, schema and size. Browser replicas receive the same committed update. No new scene schema or binary assets are introduced.
4. Migration `000030` adds `add_elements` to the `agent_operation_audit.tool` check constraint without deleting old audit rows. Application rollback uses the prior binary with the additive DB constraint; a schema down migration must refuse to drop the value while rows containing it remain, preserving audit history.

**Slide-order correction found during design review (2026-12-05):** the existing `add` command writes `elements` and `order` but does **not** write `presentationOrder`. The frontend derives missing frame IDs for its navigator, so an agent-created frame can appear in a browser while the durable projection still has no saved slide order. The proposed `add_elements` implementation must append each newly created frame ID to the durable `presentationOrder` array in the same accepted mutation, preserving existing frame order and batch order. This is a deliberate shared-writer behavior change for native frames, including frames created by other `add` callers, and needs Rule 6 approval. It must not append non-frame shapes or create duplicate slide IDs on exact retries. The asynchronous slide exporter must still filter deleted frames when reading saved order. If owner review rejects automatic ordering, a separate atomic agent slide-order operation is required before claiming agent-created slides are fully supported.

**Release-candidate review correction:** a pre-existing scene may have no saved order or only a partial saved order. The browser displays the saved frame IDs first, then missing `frame` IDs in element order. Before appending the first newly added `frame`, the writer must persist those previously implicit frame IDs in the same order; otherwise the new frame jumps ahead of old slides. This preserves the approved append behavior and remains one atomic mutation. `magicframe` is a supported native element but is not a slide in the current browser navigator, so it must not enter `presentationOrder`. The MCP adapter audit allowlist must name `add_elements` with `scene:write`, including validation failures that never reach Go. Add red/green tests for absent and partial saved order, magicframe exclusion and adapter success/invalid audit rows. No new API, migration or permission is proposed beyond the approved design.

## Alternatives considered

- Attach a community Excalidraw MCP server to the scene: rejected because it would create a second writer without Whiteboard's scope, revision fencing, Yjs convergence or Go audit.
- Reuse `generate_diagram` for raw element insertion: rejected because audit scope and tool names would misrepresent user intent and the schema would no longer describe a diagram preset.
- Add simplified skeleton inputs now: deferred. A converter would need shape-specific defaults, text metrics and stable ID handling; the complete native contract is already validated and avoids a second interpretation layer. A later helper may build skeletons and then call `add_elements`.
- Implicitly move child elements when an agent patches only frame `x/y`: deferred to a separate reviewed group-transform tool. The current patch contract changes only named fields, so agents can already send frame and descendant coordinate patches together in one atomic mutation. The [multi-agent browser test](../../../../src/frontend/e2e/real-stack/multi-agent.spec.ts) verifies this existing path for a nested frame group; bound-arrow geometry across frame boundaries remains outside this ticket.

## Impact and failure modes

Touched modules: `src/mcp/src/scene-tools.ts`, MCP resources/tool list/audit tests, Go agent bridge/audit allowlists, migration `000030`, real-stack agent/browser tests, `docs/user/agents.md`, API/validation matrix, release note and this design. API/tool contract and DB constraint change; authentication model, key format, scene schema, asset pipeline, renderer and deployment topology do not. Invalid elements, executable embeds, dangling frame/image references, duplicate IDs, oversize batches, wrong target keys, missing scope, stale sequence and audit persistence failure must all fail without a partial scene mutation. Image elements without uploaded asset references are out of scope for the first slice.

## Verification and reconciliation

- Small task exemption: yes. Reason: a focused test of the existing durable `add` command's native frame/child atomicity and duplicate-ID rejection, with no tool or runtime behavior change. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. This exemption applies only to the verification test, not to the proposed `add_elements` implementation or migration.
- Existing primitive proof on 2026-12-05: `rtk proxy npx vitest run src/commands.test.ts` from `src/collab` passed **2/2**. The test places a child *before* its new native frame in the same `add` batch, validates the candidate, confirms the source scene stays empty until applying the update, then confirms both native IDs persist. A duplicate ID throws before any source change. The accepted projection has **no** `presentationOrder`, exposing the slide-order gap above. `rtk proxy npm run build` from `src/collab` passed. This tests the local command/document boundary, not Go/MCP routing or cross-browser acceptance.
- Red-to-green MCP contract test for discovery, schema resource, valid add, invalid/oversize add, exact retry and stale conflict.
- Go bridge tests for tool/op pairing and current `scene:write` scope; migration up/down checks with disposable PostgreSQL and audit row preservation.
- Real-stack Playwright: two separately keyed agents add a frame and child shapes while two browser principals are open; both see the durable result, refresh/retry a conflict, and remain isolated after one key is revoked.
- In that real-stack test, compare the fresh durable projection's `presentationOrder` with both browser navigators, including a no-browser-open add, reload, a second frame, and exact request-ID replay. The sequence advances once per new accepted batch and does not advance on replay; order remains stable. Check the existing `generate_diagram` path still produces no slide IDs when it adds only non-frame shapes.
- `go test ./... -count=1`, MCP workspace tests, collab tests where affected, frontend build and focused real-stack spec. Reconcile [validation matrix](../../VALIDATION_MATRIX.md), [agent guide](../../../user/agents.md), [MCP ADR](../../../decisions/0011-native-mcp.md), [changelog](../../../releases/CHANGELOG.md), backlog and context. Public human and agent-readable surfaces remain Markdown plus JSON schema resource.

## Decision requested

Approve this exact additive tool, audit migration and atomic saved slide-order append for newly added native frames before implementation under repository `AGENTS.md` Rule 6. Owner's broad instruction already authorizes agent control as a product goal; this design review checks the new public MCP contract, durable audit schema and shared writer behavior specifically.
