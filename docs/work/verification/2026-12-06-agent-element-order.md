# Agent native element order — local verification

## Contract

`reorder_elements` accepts every canonical element ID exactly once, including tombstones, in back-to-front draw order. It requires the existing `scene:write` key, exact scene target, request ID and expected sequence. MCP forwards a typed `element-order` command through Go's signed collab bridge. Node validates the complete permutation and contiguous container/bound-text blocks, updates only the Yjs `order` array, and uses the existing candidate validation, receipt and audit path. Migration `000061` adds the Go audit name and refuses downgrade after use. There is no new key scope, SQL scene writer or browser-only state.

## Test-first and real-stack evidence

| Check | Result |
| --- | --- |
| Focused `src/collab/src/commands.test.ts` | RED (`Unknown command`) before implementation; GREEN 7/7 after review fix. Tests exact order, preserved frame references/app-state/slide order, missing/duplicate/foreign IDs, and bound text before or separated from its container. The new separation case failed before the fix, then passed. |
| Focused Go/PostgreSQL authority tests | RED valid-write rejection before mapping; GREEN nine focused cases on disposable PostgreSQL. Tool/op mismatch, write scope, exact scene target, revocation, audit rows, migration down guard and round trip covered. |
| Real `src/mcp/tests/scene-tools.integration.test.ts` | PASS 1/1 with two independent agent keys. Complete native order changes in saved scene; exact retry returns the original receipt, changed-payload replay and stale sequence fail, read-only key fails, both principals appear in Go audit and adapter journal. |
| Real `src/frontend/e2e/real-stack/multi-agent.spec.ts` | PASS 1/1. Owner and editor browsers open before the writes. Two overlapping native filled rectangles first render blue on top; after the second agent reorders, both static canvases render red on top in a sampled interior pixel, and red persists after both reload. The scene read exposes the same ID order and audit identifies both agents. |

The initial browser run returned `INVALID_UPDATE` because the harness executes `src/collab/dist/server.js` and that build still lacked `element-order`. Rebuilding `@collab/runtime` from current source resolved the artifact mismatch; the rerun passed. MCP's built stdio discovery test was RED at 74 tools, then GREEN at 75 after building contracts and MCP. This distinction matters when interpreting local failures: source integration and built browser harness use different artifacts.

Independent review found a renderer mismatch in the initial writer check: `[container,cover,label]` placed a bound label after its container in canonical order, but Excalidraw draws the label with its container before the opaque cover. The new writer check rejects any unrelated element inserted between a container and its bound text; the focused regression was RED before this change and GREEN after. This preserves what an agent sees in the real canvas.

After that fix, an O(1) preceding-element check replaced a potential quadratic scan across many bound labels. The full collab suite remained 273/273; the focused real MCP→Go→collab case and two-browser overlap/reload case each passed again on the rebuilt runtime. Independent read-only re-review found the original P2 addressed and no further concrete defect in this slice.

## Full suites and remaining gates

`ACCESS_TEST_DATABASE_URL=… go test ./... -count=1` in `src/backend` **PASS**, including repository tests. `ACCESS_TEST_DATABASE_URL=… COLLAB_TEST_DATABASE_URL=… npm test --workspace @whiteboard/mcp` in `src` **PASS, 17 files / 151 tests** after the bound-text fix. `COLLAB_TEST_DATABASE_URL=… npm test --workspace @collab/runtime` in `src` **PASS, 34 files / 273 tests** after the bound-text fix. `npm run build --workspace @collab/runtime`, `npm run build --workspace @whiteboard/mcp` and `npm run build --workspace devtool-dashboard` **PASS**. The frontend and MCP builds reported existing Browserslist age and large-chunk warnings; no new product dependency was added.

The complete-list tool is bounded by `get_scene` projection and the 1 MiB command limit, so large-scene order control is still open. No owner-supplied external agent, protected production image or source-tag canary has been run. Human MCP guide, public Markdown and `llms.txt`, architecture, operations, changelog, context, backlog and validation matrix are reconciled for this local candidate. Non-agent HTTP API and scene schema references need no edit because those contracts did not change.
