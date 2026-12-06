# Historical version image identity

Status: in_progress. Parent: [MCP historical content](../../tickets/WB-MCP-VERSION-CONTENT/DETAIL_DESIGN.md). [Backlog](../../BACKLOG.md) · [validation](../../VALIDATION_MATRIX.md) · [architecture](../../../architecture/ARCHITECTURE.md).

## Reproduction and root cause

`VersionService.Get` reads immutable checkpoint `content.files`, then asks `PresignScopedView` for each **file ID**. That viewer resolves the current active `scene_assets` row. The schema only makes `(workspace_id,scene_id,file_id)` unique among active rows; an old pinned row can be soft-deleted and a new row can reuse its file ID. The returned URL may therefore identify a different asset from the checkpoint's `assetId`. The current unit test even supplies unrelated random IDs without checking them. The history route must never claim that the new image belongs to the old checkpoint.

## Immediate correction

Validate every returned asset ID and MIME against the checkpoint's `files[fileId]` metadata before responding. If any differ, fail the whole version read closed with `ErrInaccessible`; do not send any of the minted URLs. This is a bounded correction to existing behavior, with no migration or public response shape change. A failing unit test should prove mismatch rejection and a matching fixture should prove unchanged valid reads. Keep agent `GetRaw` free of signed URLs.

## Full historical image delivery design

The agent-facing `get_scene_version_asset` needs an exact file ID → checkpoint asset ID → `version_assets` pin lookup under current `version:read` authority. The server-owned storage key must be selected from that pinned row, not the current active file-ID lookup. Copy immutable bytes into version-owned storage, or prove an object version/hash frozen at checkpoint creation, before promising historical-image availability: `version_assets` currently pins only a metadata row, while signed PUT refresh can overwrite its storage key. A byte reader must bound size, validate MIME and SHA-256, recheck current authority and pinned identity after I/O, and issue a short-lived same-key artifact without signed storage URLs. Asset capture, retention cleanup and restore need their own failure/compensation test before exposing this tool. Do not ship a file-ID-only or mutable-object shortcut.

## Verification and reconciliation

Run a red/green service test for mismatched and matching asset IDs and MIME, then the Go service package and full Go suite on disposable PostgreSQL. Update user/version, agent, operations and AI-readable docs to say historical images can fail closed when their original asset is unavailable. Record the result in the validation matrix, backlog, context and changelog. No schema/ADR change for the immediate guard; immutable historical object ownership requires a later data/retention ADR. Production and owner-agent acceptance remain separate.

## Evidence

The focused `rtk proxy go test ./internal/usecase -run 'TestVersionGet(MintsFreshImageURLs|RejectsCurrentAssetForHistoricalFileID)$' -count=1` was red before the correction (`reused file ID must fail closed, got <nil>`), then green after comparing checkpoint `assetId`/MIME with the viewer result. Full `rtk proxy env ACCESS_TEST_DATABASE_URL=<disposable PostgreSQL URL> go test ./...` also passed; the PostgreSQL fixture had `pg_trgm` and `pgcrypto` preinstalled in `public` to avoid schema-local extension races. No storage or database rows were changed by this guard. A valid current asset still receives a fresh URL; a reused file ID or changed MIME returns no version payload. Browser unavailable-image handling, immutable historical object bytes and production acceptance remain unverified.
