# MCP Task 4 library insertion adapter

Base: `7984e3b` on `feature/wb-app-wide-mcp`. Owner explicitly assigned this
isolated MCP-only slice; [catalog design](../tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md)
defines the independent `library:insert` scope and existing writer boundary.

## Intended behavior and verification plan

Expose `insert_workspace_library_item` with strict UUID workspace/scene/item/request
IDs, a bounded native item ID, positive safe-integer revision and canonical int64
decimal expected sequence. Forward only the insertion fields to agent scene
`POST /api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/library-insertions`.
Preserve request ID and sequence exactly across retries; never fetch/rebase the
sequence, allocate a new request ID or accept caller content/URLs.

At this base the human `LibraryInsertInput`, frontend insert client and Node
`LibraryInsertion` expose **no placement field**. Preserve their source-coordinate
behavior and reject placement rather than invent an unsupported wire field.
The owner confirmed omission of placement and scene-targetable `library:insert`
during implementation. Optional placement can be added when the shared human
contract defines it.

Test first: loopback HTTP exact-body/retry/large-sequence tests, bounded-input
rejection before network, MCP discovery and independent audit scope using two
sessions. Then build and run the full MCP suite against disposable PostgreSQL.
Go authority, scene-target access, durable receipt semantics and actual scene
mutation belong to the other Task 4 implementation slice.

## Documentation boundary

Only MCP source/tests and this isolated verification note are owned here.
Shared human/agent docs, lifecycle records and public tool count reconciliation
are assigned to the integrating agent; no frontend, Go, plan or shared doc edits.
No push or deployment is authorized for this slice.

## Results

- RED: `npx vitest run src/library-tools.test.ts src/server.test.ts -t 'insertion|inserts by reference|preserves boundary sequence'`
  failed 30 tests as expected: insertion was undiscovered, made no HTTP call and
  did not reject malformed input.
- GREEN: the identical focused command passed 30/30.
- `npm run build --workspace @collab/runtime` passed, preparing the existing
  candidate worker required by the full MCP integration harness.
- Full MCP `npm test` passed **204/204 across 19 files**, including subprocess
  stdio discovery (82 tools), two MCP sessions with distinct verified principals,
  independent `library:insert` audit scope, existing real Go/Node/PostgreSQL
  suites, exact insertion body/retry and int64 sequence boundary tests.
  The full command ran in `src/mcp` with both `ACCESS_TEST_DATABASE_URL` and
  `COLLAB_TEST_DATABASE_URL` pointed to disposable loopback PostgreSQL on port
  `55470`, database `wb_mcp_insert_20261206_test`. Extensions `pgcrypto` and
  `pg_trgm` were prepared in public before parallel fixtures.
- Initial full run failed on the old exact discovery list (fixed), concurrent
  fixture extension creation, missing collab database env and absent compiled
  candidate worker. The corrected setup above passed all cases. No Go or collab
  source was changed to work around these setup failures.
- Build emits existing Radix `use client` and bundle size warnings.
- `git diff --check` passed.

Adapter contract proof uses a loopback HTTP receiver. This slice does not claim
the new Go insertion route, durable replay or live scene insertion was exercised;
the controller must integrate the matching Go/Node slice and run that acceptance.
Only this isolated note reconciles docs here, following the explicit ownership
boundary. Public/shared documentation remains the controller's integration work.
