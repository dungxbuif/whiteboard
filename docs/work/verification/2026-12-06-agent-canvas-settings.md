# Agent canvas settings — local verification

## Contract and implementation

`set_canvas_settings` uses the existing `scene:write` key, scene target, exact request ID, expected sequence, Go audit and signed collab writer. It patches only the five existing durable app-state fields. Go binds the tool to `canvas-settings`; Node validates the nonempty patch with the shared strict schema before updating Yjs `appState`. Omitted keys and elements stay unchanged. Migration `000060` extends the audit constraint with a data-preserving down guard. No new application data table, key scope, runtime service or dependency was added.

## Evidence

| Check | Result |
| --- | --- |
| `npx vitest run src/commands.test.ts -t 'durable canvas settings'` in `src/collab` | RED before writer code (`Unknown command`), then PASS 2/2 after strict patch implementation. |
| `ACCESS_TEST_DATABASE_URL=… go test ./internal/repository/postgres -run '^TestAgentCanvasSettingsBridgeBindsToolAndWriteScope$' -count=1` | RED (`invalid agent input`) before tool mapping; PASS after Go bridge/migration. Mismatched op, read-only key and foreign-scene target never reach collab; a revoked key cannot replay; success is audited under `scene:write`, and the down migration refuses to discard that audit. |
| `ACCESS_TEST_DATABASE_URL=… COLLAB_TEST_DATABASE_URL=… npx vitest run tests/scene-tools.integration.test.ts -t 'applies real MCP'` in `src/mcp` | RED (`UNKNOWN_TOOL`) before MCP wiring; PASS 1/1 after. Two independently keyed agents patch complementary settings, exact retry keeps receipt, changed-payload reuse and read-only attempt fail, durable read preserves elements and all settings. |
| `ACCESS_TEST_DATABASE_URL=… COLLAB_TEST_DATABASE_URL=… npm exec -- playwright test --config playwright.collab.config.ts e2e/real-stack/multi-agent.spec.ts --grep 'two agents change durable canvas settings'` in `src/frontend` | PASS 1/1 after rebuilding MCP. Owner/editor browsers open before two agent writes; both show dark editor, rendered `#123456` canvas and grid pixels in place and after reload. MCP read retains background, grid and theme; Go audit has two distinct principals. An initial run used a stale MCP dist and returned `UNKNOWN_TOOL`; rebuilding resolved the harness artifact mismatch. |

The first broad Go/MCP/collab suites ran concurrently against one disposable PostgreSQL instance. The MCP suite exposed a regression in this change: the edited Go `agentAuditTools` list accidentally omitted `remove_scene_from_collection`. A solo reproduction failed at that tool; restoring the audit name made the same test pass 1/1. The collab recovery suite requires a different exact disposable database URL, and one 30k-element search hit its 5-second limit under concurrent load. Broad reruns and the exact recovery fixture are tracked below once complete.

The collab full suite with the exact recovery DB passed 265/266; the only failure was the 30k-search test's outer 5-second Vitest timeout (5.724 seconds total). The same test file ran by itself in 4.77 seconds and its internal search/writer timing assertions passed. The setup constructs and promotes 30,000 elements before measuring the operation. The root cause is an outer whole-test budget too close to setup cost under suite concurrency. Raise that one test's outer budget to 10 seconds while retaining both explicit 3-second operation assertions; this changes no product performance target or runtime code. Re-run the full suite after that adjustment.

Final broad reruns (serial, with disposable loopback PostgreSQL 16): `ACCESS_TEST_DATABASE_URL=… go test ./... -count=1` in `src/backend` **PASS**; `ACCESS_TEST_DATABASE_URL=… COLLAB_TEST_DATABASE_URL=… npm test --workspace @whiteboard/mcp` in `src` **PASS, 17 files / 151 tests**; `COLLAB_TEST_DATABASE_URL=postgres://…@127.0.0.1:55439/devtool_a1_test?sslmode=disable npm test --workspace @collab/runtime` in `src` **PASS, 34 files / 266 tests**. A focused Go rerun after adding the migration down guard also passed. The exact recovery fixture uses a second dedicated container at `127.0.0.1:55439`; the access/MCP fixture used `127.0.0.1:59372`.

`npm run build --workspace devtool-dashboard` in `src` **PASS**. The build printed existing Browserslist age and large-bundle warnings. The new test and documentation do not add a dependency or bundle feature.

## Limits and docs review

The browser test samples the rendered Excalidraw static canvas to check the background and grid, checks the dark theme class, and confirms all values through an authoritative read. It does not test a physical device. The owner's external agent, production image and protected-tag canary remain pending. Element stacking order remains the other half of app-wide audit G03. Human MCP guide, public Markdown/`llms.txt`, architecture, operations, changelog, backlog, validation matrix and context are reconciled for the local candidate. Human non-agent API and scene schema docs need no change because those contracts are unchanged.
