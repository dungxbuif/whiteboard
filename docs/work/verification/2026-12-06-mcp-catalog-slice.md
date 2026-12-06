# MCP catalog adapter slice

Status: verified (MCP adapter slice only). Owner instruction authorizes this bounded slice of the
[approved catalog design](../tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md)
and [plan task 3](../../superpowers/plans/2026-12-06-official-library-catalog.md).
Base: `d3ab42e`; isolated branch `codex/wb-mcp-catalog-slice`.

## Intended behavior and implementation plan

1. Add discovery and exact HTTP request tests before implementation.
2. Add `library-tools.ts`, register three tools in `server.ts`, and classify
   adapter audit scope as `library:read` for lists and `library:manage` for install.
3. Forward only to the agent workspace routes: GET `library-catalog` with
   offset/limit, POST `library-catalog/install` with catalogId/nativeItemId/requestId,
   and GET `libraries` with optional q and limit. Workspace/request IDs are UUIDs;
   offset is an integer 0–10000, limit 1–50 (default 50), search at most 100
   characters, catalog/native item IDs at most 128 characters and no controls.
   Catalog offset defaults to 0. Inputs are strict; no URL/content/asset input.
4. Run the complete MCP test command (including build), review the diff, then
   commit only this slice without push.

Go remains authority for key scope, current owner, workspace-wide targets,
policy, metadata-only list output, supported manifest IDs and receipt replay.
The existing GoClient bounds JSON responses to 256 KiB. This adapter does not
fetch source bytes, implement agent routes, insert into scenes or change UI.
No new ADR, persistence, auth model, dependency or runtime configuration.

## Documentation and verification

Update human/agent-readable `docs/user/agents.md` and MCP operations docs.
Record slice proof here; link it from context, backlog, validation and changelog.
Served copies under frontend are left to the integration owner because this
slice explicitly excludes frontend files. Full Go/two-key real-stack and browser
acceptance remain integration work and are not claimed by loopback adapter tests.

## Evidence

- RED: `cd src/mcp && rtk proxy npx vitest run src/library-tools.test.ts src/server.test.ts -t 'library|catalog'`
  failed on absent catalog discovery and missing adapter module before implementation.
- Focused: `cd src/mcp && rtk proxy npx vitest run src/library-tools.test.ts src/server.test.ts src/audit.test.ts`
  passed 56/56, including authenticated HTTP and subprocess stdio discovery.
- Build: `cd src && rtk npm run build --workspace @collab/runtime` passed;
  prepares the existing validation worker used by integration tests.
- Final complete command from `src` (passed, 19 files / 174 tests):

  ```sh
  rtk proxy env \
    'ACCESS_TEST_DATABASE_URL=postgres://dungxbuif@127.0.0.1:5432/wb_mcp_catalog_slice_test?sslmode=disable' \
    'COLLAB_TEST_DATABASE_URL=postgres://dungxbuif@127.0.0.1:5432/wb_mcp_catalog_slice_test?sslmode=disable' \
    npm test --workspace @whiteboard/mcp
  ```

  This command builds contracts, diagram-kit, MCP TypeScript and the renderer
  before running the entire MCP suite. Build passed with existing renderer
  directive/chunk-size warnings. Final local log: `/tmp/wb-mcp-catalog-slice-tests-final.log`.
- Earlier full attempts exposed setup failures: missing database environment/default
  test role; extension installation into racing fixture schemas (`gin_trgm_ops`);
  and missing `collab/dist/validation-worker.js` causing `INVALID_UPDATE` in the
  live scene test and worker error in activity pagination. A dedicated disposable
  database, extensions `pg_trgm`/`pgcrypto` in public, and the collab build resolved
  these without source edits. All formerly failing tests pass in the final run.
- `rtk git diff --check`: passed. Diff review confirms only MCP code/tests and docs;
  no Go, frontend, package/lockfile, dependency, schema or runtime-config changes.

## Reconciliation and handoff

Human and AI-readable agent Markdown, operations, design/plan checkpoint, context,
backlog, validation matrix and unreleased changelog reconciled. No architecture,
ERD or ADR update is needed: this is forwarding through the approved MCP/Go
boundary with no persistence/auth model change. Browser UAT is not applicable to
this adapter-only slice; full catalog workflow acceptance remains with integration.
Served frontend Markdown/llms copies deliberately remain untouched per scope.

Owner reports matching Go agent routes are now implemented and tested separately,
and UI commit `1a03b4d` is available. They are not included in this `d3ab42e`-based
checkpoint. Cherry-pick this slice into that combined candidate and run actual
catalog two-key authority/install/replay tests there; loopback request tests here
prove adapter shape, not new Go route behavior. No push or release was performed.

