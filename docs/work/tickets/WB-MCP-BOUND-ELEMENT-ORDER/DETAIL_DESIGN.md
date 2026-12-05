---
artifact_type: detail_design
id: WB-MCP-BOUND-ELEMENT-ORDER
status: validated-local
owner: shared
updated: 2026-12-05
approval: owner-authorized
---

# Bound text order in native element batches

## Finding

The approved `add_elements` tool accepts a batch whose text element has `containerId` pointing to a rectangle later in the same batch. The document validator accepts the references and the durable writer appends IDs to scene order in input order. The frontend's pinned Excalidraw package then assigns fractional indices in that order. The existing two-browser session can show the elements, but on page reload Excalidraw reports `Fractional indices invariant for bound elements has been compromised` and the collaborative canvas fails to reach `Saved`. A real-stack trace from 2026-12-05 captured `a0:native-label:text` before `a2:native-rect:rectangle`. The same test passed all create, invalid-binding rejection and patch assertions before reload.

This does not establish a database corruption or authorization failure. It does establish that accepted native content can make the browser scene unusable after reload. The current native schema validates references but does not enforce the renderer's order invariant.

The same gap is reachable through **patch**, not only `add_elements`. A no-database probe against the built shared writer created an unbound text before a rectangle, then patched `containerId` and the rectangle's `boundElements` in one command. `commandUpdate` plus `validateCandidate` accepted the result and retained `order=["label","rect"]`. It also accepted a fresh `add` batch with text before rectangle. Both cases gave the same result on a second run (`rtk proxy node /tmp/wb-bound-order-probe.mjs`); the disposable script is not part of the product branch.

A subsequent [disposable real-stack browser probe](../../verification/2026-12-05-mcp-main-integration.md#disposable-binding-patch-browser-probe--2026-12-05) directly tested the patch path. With no browsers open during the agent writes, `get_scene` returned `["probe-label","probe-rect"]` at sequence `"2"` after `patch_elements`. Two independent runs then opened two fresh browser principals and failed the intended `Saved` assertion: the first emitted one `InvalidFractionalIndexError`; the second emitted two. The number of affected sessions varied, but the durable bad order and at least one fresh-browser failure reproduced twice. When browsers were already open during the writes, both reached `Saved`, so that variant was not a valid isolation of the persisted bad order. The add-path failure remains separately established by the earlier two-browser reload trace.

## Decision

## Implementation decision (2026-12-05)

The owner has authorized autonomous implementation. The shared command writer will normalize newly added bound text after its container once the complete command batch is applied, including cross-command adds. It will reject a patch that newly binds an existing earlier text to a later container with `INVALID_UPDATE` and leave sequence/content unchanged. Existing legacy invalid order is not repaired as a side effect of unrelated commands. This keeps existing element z-order stable while making fresh agent adds independent of caller order. `get_scene` exposes the resulting canonical order. No schema or deployment change is needed. Human and machine MCP guides must document this behavior.

Verification covers text-first add, cross-command add, and rejected patch with an unchanged original document. A dedicated legacy-scene regression and production acceptance remain open.

The pinned `@excalidraw/excalidraw@0.18.1` implementation of `validateFractionalIndices` **reports an error when** `text.index <= container.index` with bound-text validation enabled; it does **not** require adjacency. Thus a bound text must follow its container in scene order. The chosen policy normalizes new bound text and rejects newly invalid bindings of existing text atomically, preserving the latter's z-order.

## Verification plan

1. Red test at the shared command/document boundary: text before a new container is normalized or atomically rejected under the approved choice, including cross-command `add` order. Cover `patch` that binds pre-existing earlier text to a later container, and text added to an existing container. Check that invalid requests leave the original document and sequence unchanged.
2. Real-stack test: two agents, two browsers, reload both after both `add` and binding `patch`, assert the canvas reaches `Saved`, the text remains bound for accepted cases, and the sequence and audit receipt are unchanged on exact retry.
3. Check non-text arrow bindings, frames, slide order, z-order, undo/replay and legacy content. Run affected collab/MCP suites, frontend build and the focused browser spec.

## Documentation and rollout

This changes shared writer behavior and public tool rejection semantics. The human MCP guide and agent-readable index now describe the `add` and `patch` behavior; command schema shape and database schema did not change. No production deployment is included in this ticket.

## Local verification result

- Shared writer: three focused tests cover text-first add, cross-command add and atomic patch rejection.
- Collaboration: 28 suites / 210 tests passed on disposable PostgreSQL 16. Four separate recovery tests require a fixed `127.0.0.1:55439/devtool_a1_test` and refused this database; they did not exercise the change.
- MCP scene integration: 5/5 tests passed through the Go/Node/PostgreSQL path.
- Real browser: an existing two-agent native-elements case passed with bound text first in the request. A new case sent a text-first batch without browsers open, checked saved order, rejected an invalid existing-text patch without advancing sequence or writing a collab receipt, and then opened two fresh browser principals; both reached `Saved` and retained the binding. Both focused Playwright cases passed 1/1.
- Production and owner-provided external-agent acceptance remain open. Legacy invalid saved scenes are not repaired by unrelated commands.
