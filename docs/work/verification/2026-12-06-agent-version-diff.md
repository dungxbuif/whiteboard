# Agent checkpoint diff — local verification

## Contract

`diff_scene_version` compares an immutable checkpoint with the current durable scene at `againstSequence`. It needs both `version:read` and `scene:read`; neither scope implies the other. Four sorted categories are paged in this order: added IDs, removed IDs, changed IDs, changed app-state field names. Each page has category totals and at most 100 IDs/32 KiB. The next page repeats the same version and current sequence. A changed sequence conflicts. Migration `000059` adds the Go audit name and a data-preserving rollback guard. No scene writer mutation or human version route changed.

Independent review found that the ordinary projection fails before pagination on scenes above 500 elements. The dedicated internal `version-diff-projection` verifies the same `scene:read` grant, permits a current scene up to 25 MiB and leaves the ordinary projection limit unchanged. The real-stack case now adds 500 native elements after the checkpoint, confirms ordinary `get_scene` rejects the large scene, and confirms two agent keys can page its diff one ID at a time. The exact 25 MiB rejection boundary has not been exercised in a live stack.

## Evidence

- `ACCESS_TEST_DATABASE_URL='postgres://postgres:diffpass@127.0.0.1:59371/whiteboard_test?sslmode=disable' go test ./... -count=1` — **pass** across all backend packages. The disposable PostgreSQL 16 container had `pgcrypto` and `pg_trgm` installed in `public` so parallel fixtures used stable operators.
- `ACCESS_TEST_DATABASE_URL='postgres://postgres:diffpass@127.0.0.1:59371/whiteboard_test?sslmode=disable' COLLAB_TEST_DATABASE_URL='postgres://postgres:diffpass@127.0.0.1:59371/whiteboard_test?sslmode=disable' npm test --workspace @whiteboard/mcp` — **pass**, 17 files and 151 tests, including build and packaged stdio discovery of 73 tools.
- `ACCESS_TEST_DATABASE_URL='postgres://postgres:diffpass@127.0.0.1:59371/whiteboard_test?sslmode=disable' COLLAB_TEST_DATABASE_URL='postgres://postgres:diffpass@127.0.0.1:59371/whiteboard_test?sslmode=disable' npx vitest run tests/scene-tools.integration.test.ts -t 'applies real MCP'` — **pass**. Two independent agent keys page the same checkpoint diff through MCP → Go → Node collab; a browser-protocol socket sees the generated scene and a human edit. A scene-read-only key is denied; a durable edit makes the old sequence conflict.
- `ACCESS_TEST_DATABASE_URL='postgres://postgres:diffpass@127.0.0.1:59371/whiteboard_test?sslmode=disable' go test ./internal/repository/postgres -run '^TestAgentVersionDiffPagedDualAuthority$' -count=1` — **pass**. Checks two keyed pages, dual-scope and scene/workspace target denial, disabled history, revoked key, revocation during projection, stale sequence, malformed/duplicate query, Go audit and migration-down guard.
- `go test ./internal/usecase -run 'TestPageSceneDiff' -count=1` — **pass**. The two tests check category continuity, canonical/out-of-range cursor, byte budget and rejection of an oversized ID.
- `git diff --check` — **pass** after documentation and code reconciliation.

The first full MCP run lacked its two test DSNs; a second run exposed a disposable database setup race where `pg_trgm` was created in one test schema. Supplying both loopback DSNs and preinstalling the extensions in `public` resolved the fixture setup; the final full run passed. This was test-environment setup, not product behavior.

## Limits and docs review

Two real agent credentials and a collaboration socket are covered; two visual browsers and the owner's external agent are not yet accepted. The production image, protected source tag, ops deployment and origin canary were not run. Checkpoint create, label/pin and restore remain separate work. Human agent/version guides, public MCP/version Markdown, `llms.txt`, architecture, operations, backlog, validation matrix and changelog were updated. The human checkpoint API and schema docs need no change because their contracts did not change.
