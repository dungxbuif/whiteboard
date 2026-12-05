# App-wide MCP control: capability gap

Status: in_progress (folder discovery and scene move implemented on this branch; remaining app-wide groups open). Owner requirement (2026-12-05): “MCP là control toàn app”. Related: [embedded agent](../WB-EMBEDDED-AGENT/DETAIL_DESIGN.md), [native MCP](../../../decisions/0011-native-mcp.md), [official Plus catalog comparison](../../verification/2026-12-05-excalidraw-plus-mcp-catalog.md), [backlog](../../BACKLOG.md).

The preceding MCP baseline has 14 tools centered on workspace/scene listing, scene creation, native drawing, activity and export. The browser app also manages workspace membership, folders, scene moves/trash, collections, sharing, comments, versions, presentation and settings. These actions do not all have agent MCP tools today. Do not describe the current catalog as full-app control.

## Current code boundary

The preceding `src/mcp/src/server.ts` baseline exposes 14 tools; its four top-level routes list workspaces/scenes, get a scene, and create a scene. `scene-tools.ts`, `diagram-tools.ts`, and `export-api.ts` supply the rest. `domain/agent.go` has seven scopes: `workspace:read`, `scene:read`, `scene:create`, `scene:write`, `scene:move`, `scene:trash`, `scene:export`. `agent_audit.go` maps tool names to those scopes. `AgentService.key` revalidates the stored key on every operation, and `AgentHandler.Routes` uses bearer authentication. The human router already has additional workspace, folder, scene, sharing, collection and enterprise routes, but those routes depend on signed-in user context and cannot simply be proxied with an agent bearer.

## App capability matrix and execution order

| Group | Human app surface observed in router/Plus audit | Agent MCP today | Next API/tool boundary |
| --- | --- | --- | --- |
| Workspace discovery | list, rename, policy, member roster | list only | Read workspace detail/policy under `workspace:read`; mutations need a distinct owner-only admin scope. |
| Folders and navigation | list/create/rename/move/restore/star/trash | list | Add explicit folder management scope and audited idempotent mutations. Scene-targeted keys must not infer folder-wide access. |
| Scene lifecycle | list/create/open/rename/move/duplicate/star/trash/restore | list/create/get/move | Use existing `scene:move` and `scene:trash` only where authorized by `AgentService`; add explicit metadata operations and receipts. |
| Scene content | native editor, typed diagrams, images, undo | get, generate, add/patch/delete, export | Fix bound-text order first; add binding-aware transform and authorized image upload; keep exact sequence fencing. |
| Presentation | frames, order, live host/guest controls, slide links | frame elements only | Separate saved slide composition from ephemeral host control; do not grant live host powers to a scene-write key. |
| Collections/libraries | workspace/private collections and libraries | none | Preserve private versus workspace authority; create separate collection/library scopes and revisioned mutations. |
| Sharing/invitations/members | scene links, guest policy, invites, roles | none | Distinct admin/share scopes, revocation, negative role tests, no self-escalation. |
| Comments/activity/versions | threads, notifications, activity, checkpoints | scene activity metadata only | Read/write scopes per domain; history restore must use current revision and authority. |
| Workspace settings | domains, SSO, SCIM, retention, feature policy | none | Last wave with owner-only admin actions and independent canary; never expose provider secrets in tool results. |
| Search and previews | workspace search, scene content, screenshots, in-chat cards | bounded get_scene, export, local check_layout candidate | Bounded searchable projection and frame screenshot with current export authority; finish image/nested-frame layout support and production acceptance. |

The linked [Plus catalog audit](../../verification/2026-12-05-excalidraw-plus-mcp-catalog.md) is a reference for capability coverage, not a contract to copy its proprietary server or use the same tool names. The separate [ecosystem inventory](../../verification/2026-12-04-excalidraw-integration-inventory.md) records open-source candidates and compatibility probes. Its findings are now merged into this implementation line so the backlog has one reviewable source of truth.

## Implementation contract

Extend the Go agent service, repository and handler first, then expose typed MCP tools. Use existing domain services where authority permits; create agent-specific methods when a user-context handler cannot safely represent an agent. Every write needs a single authoritative operation, stable request ID or other documented idempotency rule, current scope and target checks, Go audit plus MCP adapter observation, and a denied/revoked-key test. Read responses must be bounded and omit sensitive fields. Tool discovery and human/agent Markdown must describe effective scope and mutation behavior. Do not add a generic HTTP proxy, raw SQL tool, browser-control shortcut or service-wide token.

The first implemented slice is `list_folders` discovery/listing with `workspace:read` and an unrestricted workspace target. This requires a paginated repository projection, agent service method, Go route, MCP tool/schema, read-only audit mapping, Go denial/pagination test and MCP two-key test. After that, lifecycle mutations can be addressed in groups. The key model, audit schema and role semantics must be reviewed for each new scope before implementation; no existing seven-scope key silently acquires new powers. The owner authorized autonomous implementation, so design review need not block independent execution, but completed code still needs the tests and release gates.

## Verification and docs

For each group, compare the tool list with actual Go routes and frontend actions, test with owner/editor/viewer and at least two independent agent keys, then reload the browser for durable scene mutations. Record unsupported functions honestly. The overall goal remains open until every app capability has an intentional agent path or an owner-accepted exception, plugin/tool candidates are integrated and proven, and multi-agent collaboration passes against the resulting catalog. Production uses only the protected source tag and `homelab-ops` deployment contract. Update `docs/user/agents.md`, public `/docs/mcp.md`, `llms.txt` or equivalent machine-readable catalog, architecture, requirements, backlog, validation matrix and operations on each released slice. No DB/schema change is made by this design document.

## Implemented first slice

`list_folders` pages folder ID, workspace ID, parent ID and name with a UUID cursor and 50-row maximum. Go agent bearer authority requires `workspace:read` on a workspace-wide key and denies scene-targeted keys. Migration `000031` extends the operation-audit tool constraint; no application data table or key scope changes. MCP exposes the same bounded read tool, with Go and adapter audit. Remaining groups above are open.

The follow-up real-stack regression exercises four independent MCP clients against folder pagination, repeated scene moves, restricted-key denials, a foreign folder and audit attribution. `check_layout` now supplies read-only local CLI diagnostics via `scene:export`, with explicit asset/nested-frame limits; see [integration evidence](../../verification/2026-12-05-layout-check-integration.md). These candidates do not complete the app-wide control matrix.

## Scene title search slice decision (2026-12-05)

Add `search_scenes({workspaceId,query,cursor?,limit?})` under existing `scene:read`. Search is case-insensitive literal substring over scene titles; `%`, `_` and backslash are input characters, not caller-controlled SQL wildcards. Query must be 1–100 trimmed Unicode characters and output must be metadata only (`id`, `workspaceId`, `title`, `contentVersion`), at most 50 rows per page with UUID cursor order. A scene-targeted key sees only its allowed scene IDs; a key from another workspace, a revoked key and a key without `scene:read` receive no result. Search must exclude trashed and pending-duplicate scenes through the existing scene repository model. The Go operation audit and MCP adapter journal record success/denial; no new key scope is introduced. Migration extends only the audit tool-name constraint. Test exact pagination, literal wildcard handling, scene-targeted filtering, revocation and two independent MCP clients. Update human and agent-readable MCP catalogs. No public non-agent REST endpoint or scene data schema changes.

Implementation: `AgentRepository.SearchScenes` selects only metadata and filters workspace, allowed scene IDs, non-deleted and non-pending scenes before paginating by UUID. The service validates query and page bounds, checks current key authority and audits the operation. The agent-only Go route and typed MCP tool use that service; migration `000034` extends the audit constraint. Local verification: focused Go search test passed (pagination, case folding, literal `%`, target/foreign/revoked denial), 14 MCP HTTP/stdio tests passed, the four-key real MCP→Go→PostgreSQL integration passed with two-client search, scoped result, denied scope, Go audit and adapter journal, and the full MCP suite passed 10 files/83 tests serially. No production promotion or external-agent canary has run.

## Scene move slice decision (2026-12-05)

Add `move_scene` with `{workspaceId,sceneId,folderId}`. `folderId` is a UUID or explicit `null` for the workspace root. The operation requires the existing `scene:move` scope, target membership, and current edit authority on the scene; a scene-targeted key may move only its allowed scene. Run under the existing audited workspace transaction and call `SceneUsecase.Update` with content and title absent, so its folder ownership check remains authoritative. Return only the updated scene/folder IDs, never the document. The operation sets an absolute destination: repeating the same call converges to the same folder, though audit and `updatedAt` can advance. No new key scope is introduced. Migration `000032` adds the Go audit tool value. Test null/root, valid folder, foreign folder denial, scene-targeted denial and two-key MCP calls.
