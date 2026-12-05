---
artifact_type: detail_design
id: WB-MCP-BOUND-ELEMENT-ORDER
status: draft
owner: shared
updated: 2026-12-05
approval: pending
---

# Bound text order in native element batches

## Finding

The approved `add_elements` tool accepts a batch whose text element has `containerId` pointing to a rectangle later in the same batch. The document validator accepts the references and the durable writer appends IDs to scene order in input order. The frontend's pinned Excalidraw package then assigns fractional indices in that order. The existing two-browser session can show the elements, but on page reload Excalidraw reports `Fractional indices invariant for bound elements has been compromised` and the collaborative canvas fails to reach `Saved`. A real-stack trace from 2026-12-05 captured `a0:native-label:text` before `a2:native-rect:rectangle`. The same test passed all create, invalid-binding rejection and patch assertions before reload.

This does not establish a database corruption or authorization failure. It does establish that accepted native content can make the browser scene unusable after reload. The current native schema validates references but does not enforce the renderer's order invariant.

The same gap is reachable through **patch**, not only `add_elements`. A no-database probe against the built shared writer created an unbound text before a rectangle, then patched `containerId` and the rectangle's `boundElements` in one command. `commandUpdate` plus `validateCandidate` accepted the result and retained `order=["label","rect"]`. It also accepted a fresh `add` batch with text before rectangle. Both cases gave the same result on a second run (`rtk proxy node /tmp/wb-bound-order-probe.mjs`); the disposable script is not part of the product branch.

A subsequent [disposable real-stack browser probe](../../verification/2026-12-05-mcp-main-integration.md#disposable-binding-patch-browser-probe--2026-12-05) directly tested the patch path. With no browsers open during the agent writes, `get_scene` returned `["probe-label","probe-rect"]` at sequence `"2"` after `patch_elements`. Two independent runs then opened two fresh browser principals and failed the intended `Saved` assertion: the first emitted one `InvalidFractionalIndexError`; the second emitted two. The number of affected sessions varied, but the durable bad order and at least one fresh-browser failure reproduced twice. When browsers were already open during the writes, both reached `Saved`, so that variant was not a valid isolation of the persisted bad order. The add-path failure remains separately established by the earlier two-browser reload trace.

## Proposed contract and decision needed

The pinned `@excalidraw/excalidraw@0.18.1` implementation of `validateFractionalIndices` **reports an error when** `text.index <= container.index` with bound-text validation enabled; it does **not** require adjacency. Thus a bound text must follow its container in scene order. The decision must cover all shared writer commands, including multiple `add` commands in one mutation and `patch` of `containerId` or `boundElements` on existing elements. Normalizing new additions while rejecting a patch that newly creates an invalid existing-element order is one option. Reordering existing elements on patch is another, but it changes z-order and may affect collaborators. Rejecting all invalid `add` batches is narrower for the writer, but makes the public tool contract caller-order-dependent. The exact policy for existing invalid scenes also needs definition. Do not silently change IDs or create a partial mutation. This shared-writer/API choice needs owner approval under Rule 6 before implementation.

## Verification plan

1. Red test at the shared command/document boundary: text before a new container is normalized or atomically rejected under the approved choice, including cross-command `add` order. Cover `patch` that binds pre-existing earlier text to a later container, and text added to an existing container. Check that invalid requests leave the original document and sequence unchanged.
2. Real-stack test: two agents, two browsers, reload both after both `add` and binding `patch`, assert the canvas reaches `Saved`, the text remains bound for accepted cases, and the sequence and audit receipt are unchanged on exact retry.
3. Check non-text arrow bindings, frames, slide order, z-order, undo/replay and legacy content. Run affected collab/MCP suites, frontend build and the focused browser spec.

## Documentation and rollout

This changes shared writer behavior or public tool rejection semantics, so repository Rule 6 requires owner approval of a detailed design before product code changes. Update the human MCP guide, JSON schema/example and agent-readable guide to describe the approved `add` and `patch` behavior. Reconcile the internal API/validation matrix and recovery runbook. No production deployment is included in this ticket.
