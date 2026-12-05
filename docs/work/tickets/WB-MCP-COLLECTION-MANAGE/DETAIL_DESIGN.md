# Agent management of shared collections

Status: local verification passed; production and owner-agent acceptance pending, 2026-12-06. Parent: [app-wide MCP control](../WB-MCP-APP-WIDE/DETAIL_DESIGN.md). Depends on [collection reads](../WB-MCP-COLLECTION-READ/DETAIL_DESIGN.md).

## Intent and scope

An owner-authorized agent should organize shared workspace collections end to end: create, rename, delete, add/remove a scene, and reorder scenes. This includes two agents editing the same collection safely. The existing signed-in human workflow and private collections retain their present behavior. Agent management never reads, converts, edits or deletes a private collection, even when its key creator owns that private collection. No generic human-route proxy or impersonated user principal is exposed to MCP.

## Authority and identity

Introduce independent `collection:manage`, valid only for workspace-wide agent keys. Every call rechecks the live key, its scope, key creator's current workspace owner role and `collections_enabled` under the workspace lock. Scene membership mutations additionally require `scene:read` for each referenced scene plus current scene access, and reject deleted, hidden, foreign and scene-targeted inputs. This prevents a broad collection key from discovering scene content by guessing IDs. Creation sets the schema-required `creator_id` to the key creator's user ID so the collection has a human owner in the UI, but the mutation receipt, Go operation audit, adapter journal and workspace event record the **agent** principal and key ID. That creator column is ownership metadata, not the actor identity.

Existing `CollectionRepository.WithMutation` already stores a workspace/request-scoped receipt with principal kind/ID and payload hash. Reuse it inside the audited transaction. A UUID request ID is mandatory for all six tools; `expectedRevision` (positive decimal string) is mandatory except create. Changed payload, operation or key under one workspace/request ID returns `REQUEST_ID_REUSED`. Validate current key/owner/policy before receipt lookup, and verify the target remains a shared collection before replaying a non-delete receipt. An exact delete replay may return its prior deletion status after authority recheck. One operation, receipt, agent event and Go audit commit atomically. Two agents racing the same expected revision yield one success and one `REVISION_CONFLICT`; a retry after a network failure uses the same request ID and payload.

## Data and API

Add agent-only Go routes and typed MCP tools: `create_collection`, `update_collection` (shared name only; visibility cannot change), `delete_collection`, `add_scene_to_collection`, `remove_scene_from_collection`, `reorder_collection_scenes`. Inputs include workspace ID, collection ID as needed, request ID, expected revision as needed, and bounded names/scene IDs. `reorder` accepts exactly the current active scene set, at most 500 IDs. The response is bounded shared metadata (or `{deleted:true}`), never private flags, secret links, full scene content or a complete unbounded collection. Keep existing human collection routes and table schema. Extend the Go audit tool check in migration `000044`; its down migration refuses to drop live audit values. Public `/docs/mcp.md`, human agent guide, API reference, `llms.txt`, operations and backlog must change with the code.

## Implementation and verification

Add agent-specific service methods that call the existing collection repository only after a shared-visibility guard inside the same workspace transaction. The guard must also run on exact replay; do not rely on owner ID as a visibility check. Use `collection:manage` for collection authority and `scene:read` for scene references. Reuse repository revision checks and receipt serialization, but return a safe metadata projection. Emit `EventActorAgent` using a source key derived from key/request ID. Tests: all six operations through two real MCP clients and Go/PostgreSQL; exact replay, changed payload, competing revisions, private/foreign/revoked/role-loss/policy/target denial; 500-ID and response limits; saved browser reload; audit and event attribution; migration up/down guard; full Go/MCP suites. Production acceptance and the owner-supplied external agent remain separate gates under the protected source-tag/`homelab-ops` release contract.

## Approaches considered

Calling the human service with `UserPrincipal(ownerID)` would make private collections reachable and misattribute writes. A generic collection admin token would bypass the scoped agent key. The chosen route keeps the agent principal, uses dedicated scope checks and shared-only guards, and reuses the transactionally durable human receipt/revision implementation.

## Local result — 2026-12-06

The implementation adds six typed MCP tools and agent-only Go routes, scope `collection:manage`, migration `000044`, receipt/revision checks, shared-only guards, scene authority checks, agent events and Go/adapter audit. Exact create/delete retries return the stored result; a changed payload or a different key using the same request ID fails. The response contains bounded collection metadata without scene content. The existing human routes and collection tables did not change. No production migration or release tag was created.

Verification: focused Go/PostgreSQL test including all six operations, private/hidden/foreign/target/revoke/role/policy denial, cross-key receipt rejection and down-migration guard; Go repository/usecase/handler/server packages; focused race test; full MCP suite 86/86 with one worker; real two-agent MCP→Go→PostgreSQL integration; fresh two-browser reload after two MCP agents create/add/rename the collection; MCP TypeScript compile and `git diff --check`. An initial parallel full MCP run had one render-lifecycle PID startup failure under load; its isolated six tests and the serial full suite passed. Remaining acceptance: owner-supplied external agent, broader app-wide tools and protected production release.
