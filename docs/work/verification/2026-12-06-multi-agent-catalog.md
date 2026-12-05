# Three-agent catalog collection verification — 2026-12-06

Status: in_review. Scope: new `src/mcp/tests/multi-agent-catalog*.test.ts`
files and this note only; no product, fixture, shared documentation, commit or push.

Small task exemption: yes
Reason: regression tests for existing collection and live credential contracts.
Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no

## Context and coverage gap

Read [context](../../CONTEXT.md), [backlog](../BACKLOG.md), the standards
README/quality/validation/testing rules, the enterprise phase, and
[app-wide MCP design](../tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md).
Reuse the existing Go `TestAgentLiveFixture` and its private `access_*` schema.
`app-wide-multiagent.integration.test.ts` has four keys but only two collection
writers, sequential stale revision checks and no revoked successful-receipt
replay. The browser `multi-agent.spec.ts` has a three-key canvas patch race;
it does not cover collection membership races or collection receipt replay
after revocation. `TestAgentCollectionManagementReceiptsAndPrivacy` checks
two writers and revoked fresh creation, not this combined transport boundary.

## Intended proof and technical decision (before test code)

Use three distinct stored key IDs/credentials and three actual MCP HTTP clients.
Client A creates a shared collection; all clients read revision 1 and race to
add distinct scenes at that revision. Exactly one succeeds and two return
`REVISION_CONFLICT`. Losers refresh and retry, preserving all three scenes at
revision 4. Check SQL membership, receipts and exact attributed collection
events, rather than relying solely on response bodies.

Replay the winner's successful add while authorized to demonstrate a real
cached receipt and no second mutation. Revoke that key in the disposable
fixture schema, then replay the same successful request and attempt a fresh
removal through the already connected client: both must be unauthenticated.
Neither may alter membership, collection revision, mutation receipts or
collection events. The other clients must still read/reorder the full scene
set, advancing once to revision 5.

Regressions caught: removing revision enforcement permits multiple winners;
losing updates drops a scene; returning cached receipts before live credential
checks leaks success after revocation; globally invalidating clients prevents
survivors from continuing; duplicate events/receipts violate idempotency.
No collaboration writer is needed for metadata-only collection operations.

## Verification plan

Initialize a temporary PostgreSQL cluster bound only to `127.0.0.1` on an unused
port, with a dedicated database ending `_test`. Run the new test, repeat the
race, and run the MCP workspace's full `npm test` command. Record exact commands,
results and cleanup below. Do not connect to any existing database. If product
behavior fails, preserve the failing test and report it without editing product.

## Documentation reconciliation

This note is the internal verification artifact. Shared context/backlog/matrix,
architecture, ADRs and release notes remain outside this agent's authorized
ownership. No public human or AI-readable documentation changes are needed:
there is no new behavior, tool, configuration or schema contract. Browser/UAT
is not required for this test-only transport/persistence regression; existing
browser coverage remains separate. Production and external-agent acceptance
are not claimed.

## Commands and outcomes

Added [collection regression](../../../src/mcp/tests/multi-agent-catalog-collections.test.ts)
(repository path: `src/mcp/tests/multi-agent-catalog-collections.test.ts`).

All test commands below ran in `src/mcp`, prefixed with `rtk proxy`.
Database value:

```sh
ACCESS_TEST_DATABASE_URL='postgres://catalog_test@127.0.0.1:56487/multi_agent_catalog_test?sslmode=disable'
COLLAB_TEST_DATABASE_URL="$ACCESS_TEST_DATABASE_URL"
```

Disposable cluster setup (no existing cluster was started/stopped or modified):

```sh
task_pg_dir=$(mktemp -d /tmp/wb-catalog-pg.XXXXXX)
/opt/homebrew/opt/postgresql@15/bin/initdb -D "$task_pg_dir/data" -U catalog_test --auth=trust
/opt/homebrew/opt/postgresql@15/bin/pg_ctl -D "$task_pg_dir/data" -l "$task_pg_dir/server.log" \
  -o "-h 127.0.0.1 -p 56487 -k $task_pg_dir" -w start
/opt/homebrew/opt/postgresql@15/bin/createdb -h 127.0.0.1 -p 56487 -U catalog_test multi_agent_catalog_test
```

Setup correction: unqualified `initdb` resolved to Homebrew libpq 18.1, which
lacked `postgres`; it could not create/start the cluster. Explicit PostgreSQL 15
binaries succeeded. An initial unquoted URL was rejected by zsh glob expansion
before Vitest started; subsequent commands quote environment assignments.

- `env 'ACCESS_TEST_DATABASE_URL=postgres://catalog_test@127.0.0.1:56487/multi_agent_catalog_test?sslmode=disable' ../node_modules/.bin/vitest run tests/multi-agent-catalog-collections.test.ts`: first run
  failed in fixture seeding (`scenes_workspace_folder_title_active_key`) because
  the new test reused a scene title. Changed only the new test's seed titles
  to include distinct scene UUIDs. Rerun passed 1/1 in 1.53 seconds.
- `export ACCESS_TEST_DATABASE_URL='postgres://catalog_test@127.0.0.1:56487/multi_agent_catalog_test?sslmode=disable'; for attempt in 1 2 3; do ../node_modules/.bin/vitest run tests/multi-agent-catalog-collections.test.ts; done`:
  three consecutive passes (1/1 each, 1.52–1.56 seconds). Actual collection
  responses, SQL membership, four then five mutation receipts/events, three
  distinct event principals and both revoked HTTP requests were asserted.
- `env 'ACCESS_TEST_DATABASE_URL=postgres://catalog_test@127.0.0.1:56487/multi_agent_catalog_test?sslmode=disable' npm test -- --no-file-parallelism`:
  **initially failed before tests**, `src/render-child.ts(20,131): TS2589: Type instantiation
  is excessively deep and possibly infinite`. Contracts and diagram-kit builds
  completed; MCP TypeScript build failed. The new test is outside the product
  tsconfig include. The main implementation later confirmed Playwright's typed
  browser-argument overload recursively expanded the newly optional scene JSON
  source type. The render child now passes its already validated IPC payload as
  `unknown` at that serialization boundary; runtime data is unchanged.
- Direct `vitest run --no-file-parallelism` with only `ACCESS_TEST_DATABASE_URL`
  set: **87 passed / 1 failed**, 11 files, 59.71 seconds. Existing test
  `scene-tools.integration.test.ts > paginates durable activity numerically
  across 9 and 99 without omissions` uses the separate collaboration fixture
  variable and fell back to port 5432; connection failed with `role "test" does
  not exist`, before schema creation. This was a harness configuration error,
  not evidence of a product pagination defect. The corrected run sets both
  variables to the temporary cluster above.

Corrected full-suite command:

```sh
rtk proxy env \
  'ACCESS_TEST_DATABASE_URL=postgres://catalog_test@127.0.0.1:56487/multi_agent_catalog_test?sslmode=disable' \
  'COLLAB_TEST_DATABASE_URL=postgres://catalog_test@127.0.0.1:56487/multi_agent_catalog_test?sslmode=disable' \
  ../node_modules/.bin/vitest run --no-file-parallelism
```

**PASS: 11 files, 88 tests, 58.28 seconds**, including the new three-agent case.
The main implementation reran `npm test -- --maxWorkers=1` with both disposable
loopback database URLs after the type-boundary fix and chart/table schema
groundwork: **11 files, 88 tests passed**, including TypeScript and renderer
build. The initial failed gate above is preserved as root-cause evidence.

Cleanup: queried `information_schema.schemata` for `access_%` and `b2_%` and
found no leftover fixture schemas. Ran PostgreSQL 15
`pg_ctl -D "$task_pg_dir/data" -m fast -w stop`, removed the temporary cluster
directory and path marker, and verified the directory no longer existed.
Server shutdown completed successfully. `git diff --check` and whitespace
checks of both new untracked files emitted no diagnostics. Concurrent edits
by other agents were observed and left alone. No commit or push was performed.

Review status: regression proof and broader build gate verified locally.
Shared documentation reconciliation is intentionally delegated to the owning
agent under the user's explicit file ownership restriction.
