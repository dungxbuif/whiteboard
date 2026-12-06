# Embedded figures and multi-agent independent recheck

Date: 2026-12-06. Task A, bounded verification only. Reference branch
`feature/wb-app-wide-mcp`, frozen revision
`ddaab44f0b6155da73e684f7eef2dc1b7e5e00e5`.
Isolated linked checkout: `/tmp/wb-task-a-recheck`, branch
`codex/wb-task-a-recheck`. No product code, shared worktree, credentials or
production services were changed. Only this report is committed.

Trace: [backlog](../BACKLOG.md), [embedded design](../tickets/WB-EMBEDDED-AGENT/DETAIL_DESIGN.md),
[native figure design](../tickets/WB-NATIVE-FIGURES/DETAIL_DESIGN.md),
[previous embedded evidence](2026-12-05-embedded-figure-agent.md),
[validation matrix](../VALIDATION_MATRIX.md).
Read AGENTS.md, `/Users/dungxbuif/.codex/RTK.md`, context, backlog, standards
README/quality/validation/debugging and collaboration phase. This read-only
check changes no behavior or contract. Central docs and public/AI docs are
unchanged because the owner restricted writes to this report; the controller
must reconcile the evidence and remaining acceptance gates.

## Fixture and commands

Commands below use the isolated checkout as repository root unless specified.
All tests were executed fresh; previous reports were not counted as passes.

```sh
rtk npm ci --ignore-scripts # cwd src
rtk npm run build --workspace @collab/contracts # cwd src
rtk npm run build --workspace @collab/diagram-kit # cwd src
rtk npm run build --workspace @collab/runtime # cwd src
rtk npm run build --workspace @whiteboard/mcp # cwd src
rtk proxy docker run --detach --name wb-task-a-postgres --publish 127.0.0.1:56531:5432 --env POSTGRES_PASSWORD=task-a-fixture --env POSTGRES_DB=whiteboard_test postgres:16-alpine
```

Install and all builds passed. Install reported 13 dependency advisories;
no dependency changes were attempted. PostgreSQL bound only loopback;
the recorded password is a disposable fixture value. The real-stack harness
created random `e1_*` schemas, temporary users/keys, local Go/collab/MCP/Vite
processes and separate object-store Compose projects. No inherited app `.env`
or live AI provider credentials were used.

## Embedded drawing check

| Exact command | Fresh result | What it proves |
| --- | --- | --- |
| `rtk go test ./internal/usecase -run TestAIPlanFigureAllowsOnlyTypedPreset -count=1 -v` (cwd `src/backend`) | PASS, 1 test | Fake-provider funnel response accepted; malformed/unsupported plan structures rejected. Does not test all four through HTTP/provider. |
| `rtk proxy npx vitest run src/store/ai-store.test.ts src/components/whiteboard/ai-command-panel.test.tsx` (cwd `src/frontend`) | PASS, 5/5 | Mocked HTTP responses compile all four presets; invalid rising funnel rejected; matrix waits for explicit Apply; scene changes disable Apply. |
| `rtk proxy npx vitest run src/catalog.test.ts` (cwd `src/packages/diagram-kit`) | PASS, 30/30 | All 23 catalog presets, including matrix-2x2, threshold, funnel, causal-loop, compile to stable editable native elements; meaningful figure constraints and threshold/funnel geometry checked. |
| `rtk proxy npx vitest run tests/render.integration.test.ts -t 'explanatory figures normalize' --maxWorkers=1` (cwd `src/mcp`) | PASS, 1 selected; 15 unselected/skipped | Actual isolated browser compiler normalizes all four, produces no images and orders containers before bound text. Matrix MCP dry-run works. No durable write in this test. |

Source inspection: `ai-command-panel.tsx` binds Plan figure/Apply to store
compilation; `excalidraw-wrapper.tsx` passes current edit access and routes
Apply through `collab.applyAgentElements`, with a separate legacy draft/save
path. This is wiring evidence, not end-to-end execution evidence. The preview
is preset name/element count text, not a rendered graphical preview.

**Gap:** no checked-in real-stack browser test exercises the embedded
Plan figure → provider response → Apply → native canvas → second browser →
reload for all four presets. The unit panel test covers matrix only and
uses a callback spy. No live provider, viewer-denial browser, four-preset
undo/reload, or embedded-vs-external-agent concurrent planning acceptance
was established. Do not close WB-EMBEDDED-AGENT on these passes alone.

## Two-agent collaboration check

For every browser command below, cwd was `src/frontend`, with exact prefix:

```sh
rtk proxy env ACCESS_TEST_DATABASE_URL=postgres://postgres:task-a-fixture@127.0.0.1:56531/whiteboard_test npx playwright test --config playwright.collab.config.ts
```

| Arguments appended to that prefix | Result |
| --- | --- |
| `multi-agent.spec.ts --grep 'two independent agents and two browsers converge' --workers=1` | FAIL, 1/1 at line 286: audit expected `failure`, actual `invalid` for stale `generate_diagram`. Earlier writes, duplicate receipt replay, request-ID rejection, stale conflict, refresh/retry and browser convergence reached their assertions. Later revocation/reconnect steps were not reached. |
| `mcp-stdio-agents.spec.ts --workers=1` | FAIL, 1/1 at line 42: expected 14 tools, actual 70. Both independent stdio client connections and browser setup succeeded; mutation/race/revocation steps were not reached. |
| `multi-agent.spec.ts --grep 'concurrent agent writes from one revision' --workers=1 --output=/tmp/wb-task-a-concurrent-results` | PASS, 1/1 (32.6s total). Two independent keyed HTTP MCP clients race from one sequence; exactly one wins, loser refreshes/retries, two browser contexts and agent read preserve both fields, durable receipts match committed requests. |
| `multi-agent.spec.ts --grep 'two agents preserve native bindings and strokes' --workers=1 --output=/tmp/wb-task-a-native-results` | Initial overlapping run FAIL in fixture migrations: `gin_trgm_ops` absent. Sequential rerun PASS, 1/1 (33.0s total). Two keyed clients preserve native bindings/strokes, second-client patch, two browser reloads and per-key/durable audit assertions. These are native primitives, not four explanatory presets through the embedded panel. |

Failure analysis without code edits: `agent_audit.go:21` explicitly classifies
remote `CONFLICT` as outcome `invalid`; the broad HTTP test's expectation
is stale relative to that implementation. The stdio test retains its old
literal 14-tool catalog assertion. Neither failure proves mutation loss,
but both prevent claiming the full acceptance paths pass. Controller should
reconcile audit policy and discovery assertions, then rerun unchanged scope
through revocation and reconnect.

Fixture limitation: overlapping Playwright processes share a database even
though each has its own schema. A schema-scoped `pg_trgm` extension can be
removed by one fixture while another needs its operator class. After both
prior processes terminated, `pg_extension` showed only plpgsql; the sequential
native-binding rerun passed. Use serialized runs or one database per process;
the overlapping failure is not product coverage. Zero product fix attempts.

## Disposition and cleanup

Two-agent HTTP conflict/retry/convergence and native primitive reload have
fresh complete local evidence. Broad HTTP revocation and stdio acceptance
remain red, and full embedded four-preset browser/provider acceptance remains
unproven. This sidecar is complete as a report; the Whiteboard goal is not.

Harness cleanup ran in fixture `finally` blocks. After the final run,
`rtk proxy docker exec wb-task-a-postgres psql -U postgres -d whiteboard_test -c "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'e1_%';"`
returned zero rows. `rtk proxy docker rm --force --volumes wb-task-a-postgres`
removed the disposable database. Browser traces/build outputs remain ignored
local artifacts and are not deliverables. No production release/UAT claimed.

## Controller reconciliation on active branch

The two stale assertions were changed to match the authoritative audit contract: `CONFLICT` is `invalid` with `failure_class=CONFLICT`; stdio discovery asserts required drawing tools rather than the historical 14-tool count. A third three-agent conflict assertion was corrected consistently. Fresh serialized reruns against a separate disposable loopback PostgreSQL 16 fixture passed: the broad two-agent HTTP/two-browser conflict, retry, revocation and reconnect case **1/1**; the two-process stdio/two-browser case **1/1**; the three-key/two-browser independent-patch and reload case **1/1**. These passes cover the listed tests, not every discovered MCP tool. A later [dedicated four-preset embedded browser test](2026-12-06-embedded-browser-acceptance.md) closed the local Plan → Apply → second-browser → reload gate **4/4** using a deterministic provider stub. Live-model and production acceptance remain open.
