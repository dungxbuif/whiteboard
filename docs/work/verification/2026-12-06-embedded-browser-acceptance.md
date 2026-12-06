# Embedded four-preset browser acceptance

Status: verified (bounded local browser acceptance only). Reference:
`ddaab44f0b6155da73e684f7eef2dc1b7e5e00e5`.
Isolated branch: `codex/wb-embedded-acceptance`.

Trace: [prior independent recheck](2026-12-06-embedded-multiagent-recheck.md),
[embedded design](../tickets/WB-EMBEDDED-AGENT/DETAIL_DESIGN.md),
[native figures](../tickets/WB-NATIVE-FIGURES/DETAIL_DESIGN.md),
[backlog](../BACKLOG.md), [validation matrix](../VALIDATION_MATRIX.md).
The prior recheck was read from the controller worktree; it is not present at
the frozen reference revision. Its reported missing embedded browser gate is
the scope of this task.

## Intended verification, recorded before test implementation

Own only `src/frontend/e2e/real-stack/embedded-agent.spec.ts` and this note.
Use the existing real-stack harness unchanged: Go HTTP/auth/provider proxy,
collaboration writer/WebSocket, PostgreSQL, Vite and Chromium. Start a test-only
OpenAI-compatible HTTP stub bound to loopback, inject its disposable API key
into the harness environment before startup, and record each backend request.
No browser API interception, mocked store, direct scene writes or live provider.
Use a dedicated disposable PostgreSQL 16 database so extension cleanup cannot
race another worker. All other harness services and schemas are disposable.

For each `matrix-2x2`, `threshold`, `funnel`, `causal-loop`:

1. Open an empty promoted scene in independent owner/editor browser contexts.
2. Open AI assistant, fill a deterministic prompt, click Plan figure. Check
   backend/provider request and typed response, preview, and zero board writes.
3. Click Apply to board. Wait for durable Saved and both browser projections.
4. Copy selected native canvas objects through Excalidraw's real keyboard copy;
   inspect the clipboard's native elements, IDs, labels, geometry and bindings,
   including no image fallback. Capture browser screenshots.
5. Reload both browsers and also open a clean editor context (no prior IndexedDB)
   to prove server persistence. Recheck native clipboard content and projections.

If a product issue blocks a step, leave its assertion failing and record the
exact error, reached boundary and unverified remainder. Do not edit product code.
Test fixture/setup corrections are allowed within the owned test file and must
be logged. Limit to five execution cycles, three corrections for one path.

Small task exemption: yes. Reason: bounded acceptance-only test and evidence;
no product behavior changes. Impact checked: API=no, DB=no, Security=no,
Runtime=no (only disposable test configuration), Standards=no.

Internal docs affected: this verification note. Public human/AI docs, master
architecture/API/schema/ADR and central backlog/context are unchanged because
the user restricted ownership to the test and note. Controller must reconcile
the resulting evidence centrally. UAT here is automated local acceptance; live
provider quality, production, undo and concurrent agent planning are outside
this bounded task. No deploy or push.

## Execution evidence

Cycle 1: matrix passed backend/provider, preview/no-write, Apply, both browser
projections and durable Yjs checks, then failed at native copy because
`canvas.first()` targeted Excalidraw's static canvas. Trace shows the interactive
canvas intercepting its pointer events. Sent SIGINT to the owned Playwright
runner to stop the same fixture mistake: matrix failed, threshold interrupted,
two cases did not run. Fixture cleanup completed. Corrected the test locator to
`canvas.interactive`; no product change or bypass/forced click.

Cycle 2: full rerun **PASS, 4/4, 51.4 seconds**, zero skipped/flaky/unexpected.
Run started `2026-12-06T01:25:41.906Z`. Each case checks all the intended stages,
including two browser reloads and a third clean browser context logged in as
the workspace editor. The clean context has no inherited IndexedDB/offline
drafts. The test reconstructs durable Yjs content directly from the PostgreSQL
snapshot plus ordered updates and compares IDs, types, geometry, original text,
container/arrow bindings, points and reverse bindings against browser/native
clipboard content. Volatile selection/version fields are deliberately excluded.

| Preset | Native elements | Native types | Full flow |
| --- | ---: | --- | --- |
| matrix-2x2 | 14 | arrow, rectangle, text | pass |
| threshold | 12 | arrow, rectangle, text | pass |
| funnel | 11 | arrow, line, text | pass |
| causal-loop | 12 | arrow, rectangle, text | pass |

Each test made exactly one authenticated backend request to the disposable
OpenAI-compatible provider. The stub checks method/path/key/model and the exact
unique prompt, then returns typed preset data, never native scene elements.
The browser receives the real Go `figure-plan` response, compiles it through the
application's diagram-kit, and writes only after the explicit Apply click.
Before Apply both scenes remain empty and the durable sequence is unchanged.
After Apply the sequence advances, pending offline writes drain, both editors
converge and every expected label is present. Native copies have the real
`excalidraw/clipboard` envelope and contain no image/bitmap objects. Native
copy/selection uses keyboard events and the interactive canvas, not internal
Excalidraw hooks or a direct test write.

## Reproduction commands

Repository root: `/Users/dungxbuif/workspace/projects/devtool-wb-embedded-acceptance`.
All dependency/build commands below ran in `src`:

```sh
rtk npm ci --ignore-scripts
rtk npm run build --workspace @collab/contracts
rtk npm run build --workspace @collab/diagram-kit
rtk npm run build --workspace @collab/runtime
rtk npm run build --workspace @whiteboard/mcp
```

All passed. Install reported 13 existing dependency advisories; lockfile and
dependencies were not edited. MCP build emitted existing bundle/directive
warnings. The harness builds its Go binaries, starts real collab/MCP/Vite and
its own object-store Compose project without importing the app's `.env`.

```sh
rtk proxy docker run --detach --name wb-embedded-acceptance-db --publish 127.0.0.1:56542:5432 --env POSTGRES_PASSWORD=embedded-fixture --env POSTGRES_DB=whiteboard_test postgres:16-alpine
```

Final browser command, cwd `src/frontend`:

```sh
rtk proxy env ACCESS_TEST_DATABASE_URL=postgres://postgres:embedded-fixture@127.0.0.1:56542/whiteboard_test npx playwright test --config playwright.collab.config.ts embedded-agent.spec.ts --workers=1 --output=/tmp/wb-embedded-acceptance-results-2
```

The initial cycle used the identical command with output directory
`/tmp/wb-embedded-acceptance-results`. Its observed runner PID was stopped with
`rtk proxy kill -INT 2221`; teardown finished before cycle 2 started.

Focused TypeScript check, cwd `src/frontend`, **PASS**:

```sh
rtk proxy npx tsc --ignoreConfig --noEmit --module ESNext --moduleResolution Bundler --target ES2022 --skipLibCheck --esModuleInterop e2e/real-stack/embedded-agent.spec.ts
```

The preceding invocation without `--ignoreConfig` was rejected by TypeScript 7
with TS5112 (explicit source file plus existing tsconfig); this was a command
correction, not a source or product failure.

`rtk git diff --check`: pass. Final Git status before staging contained exactly
this note and `embedded-agent.spec.ts` as new files.

## Artifacts, limits and cleanup

Sixteen screenshots remain in `/tmp/wb-embedded-acceptance-results-2`, four per
case: plan preview, owner native canvas, editor native canvas and clean editor
native canvas. The JSON reporter at
`src/frontend/test-results/real-stack-results.json` includes four attached
`native-elements.json` bodies. These are ignored local artifacts; the test and
this note are the deliverables. Fresh-editor screenshots for all four presets
were visually inspected: native editable shapes/text and selection properties
render. The properties panel overlays some left-hand content and the initial
viewport does not fit every figure; this test does not certify visual layout,
auto-fit or screenshot pixel equivalence.

After the final run, this command returned **zero schemas**:

```sh
rtk proxy docker exec wb-embedded-acceptance-db psql -U postgres -d whiteboard_test -c "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'e1_%';"
rtk proxy docker rm --force --volumes wb-embedded-acceptance-db
```

The harness `finally` closed its Vite/provider/Go/collab/MCP processes, removed
its temporary directories and object-store Compose projects. The dedicated
database container and volume were removed. No production or shared worker
state was changed. No deploy or push was performed.

This closes the previously missing local four-preset embedded browser/provider
gate. It proves transport and application behavior with a deterministic stub,
not an external model's ability to choose or author a valid plan. Live-provider
quality, undo/stale-preview/viewer denial browser tests, simultaneous external
agent planning, production canary and overall Whiteboard goal completion remain
outside this bounded result. Public human/AI docs and central status documents
need controller reconciliation only; no product contract changed and no ADR or
schema documentation change is required.
