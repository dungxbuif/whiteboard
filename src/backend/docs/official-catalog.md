# Official catalog backend

Design: [WB-EXCALIDRAW-CATALOG](../../../docs/work/tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md).
Plan: [Official library catalog](../../../docs/superpowers/plans/2026-12-06-official-library-catalog.md).

## Intended contract (before implementation)

Authenticated `GET /api/v1/workspaces/{id}/library-catalog?offset=0&limit=50`
returns bounded metadata, attribution and unsupported reasons, without native content.
Owner-only `POST /api/v1/workspaces/{id}/library-catalog/install` accepts only
`catalogId`, `nativeItemId`, `requestId`. Current membership/owner and enabled
library policy are checked again under the existing workspace transaction lock,
before any receipt lookup. Exact retries return the original result; a changed
selection or hash with the same request ID conflicts. Same-name conflicts never
publish over an existing item.

Embed byte-for-byte copies of e56f536 generated artifacts with their MIT notice.
Validate pinned revision/source hash, output SHA-256, selected native identity,
native schema and absence of image/file content before writing. No runtime fetch.
Migration 000065 adds revision provenance, principal-bound receipts and an install
audit in one transaction. Down refuses any retained provenance/receipt/audit.
The repository core retains the supplied real principal separately from the
legacy library owner user ID; agent authority/routes/scopes remain Task 3.

Verification plan: failing then passing Go tests for pinned artifact parity,
bounded metadata, owner install/replay, changed request, name conflict,
concurrency, audit rollback, missing/foreign/demoted authority, disabled policy,
unsupported items and guarded down migration, followed by full Go suite and vet
against a disposable loopback PostgreSQL. No push, deploy or release tags.

## Scope and reconciliation

### Agent catalog routes (feature branch)

The authenticated agent router exposes `GET /api/v1/agent/workspaces/{workspaceId}/library-catalog?offset=0&limit=50`, `GET /api/v1/agent/workspaces/{workspaceId}/libraries?q=&limit=50`, and `POST /api/v1/agent/workspaces/{workspaceId}/library-catalog/install`. The POST body is exactly `{catalogId,nativeItemId,requestId}`. Both reads require independent workspace-wide `library:read`; install requires workspace-wide `library:manage`. Scene-targeted keys are rejected when created and again at use, and neither scope implies scene write or asset bytes. Current key, owner membership and enabled-library policy are checked inside the workspace transaction before receipt lookup. The install stores the actual `agent:<key-id>` principal, while the legacy library owner field retains the key creator user ID. Go operation audit runs in the same transaction as successful installation; failed operations get a separate bounded failure audit. Migration 66 extends the allowed audit tool names, and its down migration refuses rows written by these tools.

`list_catalog_library_items`, `install_catalog_library_item` and `list_workspace_libraries` are the corresponding MCP tool names. The Go routes and scope checks passed disposable PostgreSQL tests including read/write separation, targeted-key denial, exact retry, changed request, revocation, disabled policy, no element-byte disclosure and guarded down. MCP adapter and external agent acceptance are tracked separately.

### Agent insertion (feature branch)

`POST /api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/library-insertions`
accepts only the existing `LibraryInsertInput` fields: `libraryItemId`,
`nativeItemId`, `revision`, `expectedSequence`, and `requestId`. It requires
independent `library:insert`, an active scene-targeted or workspace-wide key,
current owner creator, enabled libraries and current scene edit access. The
adapter cannot submit native bytes or a placement override. Go issues a
short-lived signed `library:insert` decision after rechecking scope. The
existing staging path and Node writer persist the agent principal and durable
receipt; exact replay returns it and a stale sequence conflicts. Migration 67
adds this tool to operation-audit values and its down refuses retained audit
rows. A real-stack MCP→Go→Node→PostgreSQL case passed. Production rollout and
image-backed insertion acceptance remain separate.

Focused `TestCatalog` PostgreSQL integration passed after correcting the revision-content assertion to use the public service. Full `go test ./... -count=1` against disposable loopback PostgreSQL passed for all packages, and `go vet ./...` passed. HTTP browser acceptance and agent-specific routes remain Tasks 3–5. No production migration or deploy ran.

This backend note is the human and machine-readable API/operations reference for
this isolated task. Global context/backlog/public UI guides belong to the controller
and Tasks 3–5; they are intentionally not edited by this backend worker.
