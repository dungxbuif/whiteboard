# Official catalog backend — Task 2

Design: [WB-EXCALIDRAW-CATALOG](../../../docs/work/tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md).
Plan: [Task 2](../../../docs/superpowers/plans/2026-12-06-official-library-catalog.md).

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

Focused `TestCatalog` PostgreSQL integration passed after correcting the revision-content assertion to use the public service. Full `go test ./... -count=1` against disposable loopback PostgreSQL passed for all packages, and `go vet ./...` passed. HTTP browser acceptance and agent-specific routes remain Tasks 3–5. No production migration or deploy ran.

This backend note is the human and machine-readable API/operations reference for
this isolated task. Global context/backlog/public UI guides belong to the controller
and Tasks 3–5; they are intentionally not edited by this backend worker.
