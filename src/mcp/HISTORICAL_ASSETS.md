# Historical raster artifact adapter

Status: MCP adapter implemented and locally verified, 2026-12-06. Authorized MCP-only slice of the [approved design](../../docs/work/tickets/WB-MCP-VERSION-ASSETS/DETAIL_DESIGN.md). Backend, shared validation, backlog and public docs remain controller-owned.

## Intended behavior and verification plan

Add `get_scene_version_asset({sceneRef,versionId,fileId})` under independent `version:read`. HTTP and stdio return a five-minute principal-bound artifact URL, never bytes in a tool response or a storage URL. A separate in-memory cache admits one upstream materialization at a time, at most 16 grants, 10 MiB per image and 64 MiB aggregate. Expired grants release cache accounting. Restart invalidates grants.

The confirmed Go contract is `GET /api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}/assets/{fileId}` with raw `image/png`, `image/jpeg`, `image/gif` or `image/webp`; required `Content-Length`, `X-Asset-SHA256` and `X-Version-Hash` lowercase hex, and `Cache-Control: no-store`. Go checks exact ready pin, verified bytes and current version authority, and records the authoritative operation audit. No additional asset-ID header or authority endpoint is required. Each MCP download reissues this exact GET using the requesting credential and a correlated call ID; it compares version hash, digest, length and MIME against the retained artifact before releasing the original bytes. This relies on Go's exact-pin guarantee; equal hashes alone cannot detect a repin to an equivalent object, so Go must reject an invalid pin itself.

MCP independently bounds streaming reads, checks required headers, digest and raster signature, and rejects redirects. Every create/download records adapter start/completion via the existing persistent audit boundary; Go receives the same `X-Agent-Call-ID`. Audit includes IDs and outcomes only. Expired/other-principal grants fail locally without contacting Go; revoked credentials and changed policy fail on fresh authentication or the repeated Go GET. Adapter audit failure must prevent byte delivery.

Verification: service tests for same-key, other-key, revocation, expiration including expiration during recheck, changed digest/version/MIME, malformed bytes, per-image/aggregate/count limits and concurrent admission; transport tests for exact Go path, headers, bounded streaming, correlation and HTTP/stdio dispatch; existing MCP regression suite and build. Live Go integration is controller-owned until the route is available. No deployment/commit in this slice.

## Reconciliation and handoff

Internal MCP documentation is maintained here before and after implementation. Human public pages, AI public surfaces, shared validation and release records must be updated by the controller together with the Go route; this adapter alone is not proof of end-to-end readiness.

## Implemented interface

Tool input is strict: `sceneRef` contains workspace/scene UUIDs, `versionId` is a UUID, and `fileId` is a nonempty string of at most 128 characters with no controls or dot path segments. File IDs are encoded as one path component. There are now 72 discovered tools.

The response contains `id`, absolute `url`, `mimeType`, `byteLength`, `expiresAt`, `versionId`, `fileId`, `hash` (checkpoint version hash) and `artifactSha256` (raster digest). Download with the same key's `Authorization: Bearer ...` header. The tool response contains neither raster bytes nor storage information. Download responses carry the verified raster MIME/length, digest/version headers, attachment disposition, `no-store`, `nosniff` and a restrictive sandbox CSP.

HTTP MCP calls create grants directly in the shared process-local service. Stdio calls use authenticated `POST /mcp/version-asset-exports` to create the grant in the remote HTTP service. Downloads use `GET /mcp/version-asset-artifacts/{id}`. Proxy these paths to the MCP service. Multiple MCP replicas need routing to the granting process; an unknown grant or process restart safely returns 404. Expiration is checked before and after the upstream read, and cache accounting is swept on access. One upstream raster read is admitted across grant creation and download rechecks. Stream buffering uses one allocation bounded by the declared length; overlong/truncated bodies, invalid headers/signatures and digest mismatch fail closed. Full raster decode and immutable pin enforcement belong to Go.

Adapter errors are `INVALID_VERSION_ASSET` (502), `VERSION_ASSET_TOO_LARGE` (413), `VERSION_ASSET_CAPACITY` (429) and `VERSION_ASSET_ARTIFACT_NOT_FOUND` (404). Current authentication/authorization failures retain HTTP status and safe error classes. Other keys cannot obtain the cached reference or cause the raster recheck. Adapter audit records version/file IDs as well as scene/workspace IDs; no raw upstream error body, raster, credential or artifact URL is recorded. Failure to persist either audit boundary prevents byte delivery. Go must independently persist its authoritative operation audit using `X-Agent-Call-ID`; contract fixtures prove correlation propagation, not Go audit persistence for the new route.

## Verification evidence

- `rtk npm test --workspace @whiteboard/mcp`, cwd `src/`, with both `ACCESS_TEST_DATABASE_URL` and `COLLAB_TEST_DATABASE_URL` pointing at disposable loopback PostgreSQL: **17 files, 150 tests passed**, 35.27 s. Build passed as part of this command. Log: `/tmp/wb-mcp-historical-assets-suite-configured.log`.
- Focused adapter/service/client/server/audit run: **5 files, 59 tests passed**. The three new historical asset files contribute **25 tests**, including a real stdio subprocess connected through the remote HTTP cache.
- Negative proof covers another key, revoked key, removed version authority, expired grant including expiry during recheck, changed version hash/digest/MIME, bad/missing headers, signature/digest mismatch, oversized claimed/streamed bytes, per-image/aggregate/count limits, concurrent admission and failed audit completion. Same-key successful downloads return a defensive copy of the original cached bytes.
- Initial full-suite runs exposed missing fixture environment, schema-local extension visibility (`gin_trgm_ops`) and old 71-tool discovery expectations. MCP discovery expectations were updated; test setup now sets both database variables and installs `pgcrypto`/`pg_trgm` in disposable PostgreSQL's `public` schema before parallel fixtures. No backend or shared validation code was changed for this setup. The configured full run has no failures.

The backend route contract required **no adjustment**. Controller handoff: run live new-route MCP → Go → immutable object-store acceptance (including Go audit persistence and invalid/legacy pins), reconcile public human/AI docs and shared records, and apply the existing protected release gates. The new HTTP/stdio contract tests use a real HTTP Go-contract fixture, not the live historical-image Go route. Browser restoration and production parity are not established by this slice. No commit or deployment was made.
