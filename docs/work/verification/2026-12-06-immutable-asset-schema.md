# Immutable scene asset schema proof

Status: local schema foundation verified; upload protocol and historical bytes remain open. Links: [design](../tickets/WB-MCP-VERSION-ASSETS/DETAIL_DESIGN.md), [ADR 0015](../../decisions/0015-immutable-scene-asset-ownership.md), [validation matrix](../VALIDATION_MATRIX.md), [backlog](../BACKLOG.md).

Migration `000056` adds `legacy/staging/ready/repair` object state, verified SHA-256/time, and scoped upload-attempt receipts with unique staging keys. Existing asset rows default to `legacy`. A database trigger prevents mutation of final object identity after `ready`; another prevents mutation of a ready upload receipt. The down migration works before use and refuses once a nonlegacy row or attempt exists.

Test environment: disposable `postgres:16` container `wb-asset-migration-pg` on loopback `127.0.0.1:55449`, database `whiteboard_test`. The test helper builds all migrations through `000056` into a unique schema and drops that schema afterward. No production data was used.

Command: `ACCESS_TEST_DATABASE_URL='postgres://postgres:<throwaway>@127.0.0.1:55449/whiteboard_test?sslmode=disable' go test ./internal/repository/postgres -run '^TestImmutableSceneAssetsMigration' -count=1` from `src/backend`. Result: pass (two tests; 0.94 s package). It checked legacy default, rejection of ready without hash, staging-key uniqueness, rejection of ready object/receipt mutation, allowed signed-view cache refresh, guarded down with data, and successful down before use. `git diff --check` passes.

This proves schema constraints only. No production migration, staging PUT/finalize route, verified object copy, writer ready check, backfill or MCP image artifact has shipped. The migration is in an isolated feature branch; before release it needs full upload, guest, offline, Node writer, two-agent/two-browser and production store gates in the design.
