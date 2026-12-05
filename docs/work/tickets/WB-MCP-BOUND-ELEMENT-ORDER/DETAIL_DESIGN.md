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

## Proposed contract and decision needed

The pinned `@excalidraw/excalidraw@0.18.1` implementation of `validateFractionalIndices` checks `text.index <= container.index` when bound-text validation is enabled; it does **not** require adjacency. Thus a bound text must follow its container in scene order. For `add_elements` and any shared `add` ingress, normalize a new batch so each bound text follows its new or existing container before writing the scene order, preserving unrelated relative order where possible. A text added to an existing container normally appends after it, but replacement/replay and explicit index fields need separate checks. Rejecting invalid order is a narrower alternative; it would make natural batches depend on caller ordering and would not cover all shared ingress. Do not silently change IDs or create a partial mutation. This shared-writer/API choice needs owner approval under Rule 6 before implementation.

## Verification plan

1. Red test at the shared command/document boundary: text before a new container is either normalized into a renderer-valid durable order or rejected atomically under the approved choice. A text attached to an existing container is covered separately.
2. Real-stack test: two agents, two browsers, reload both, assert the canvas reaches `Saved`, the text remains bound, and the sequence and audit receipt are unchanged on exact retry.
3. Check non-text arrow bindings, frames, slide order, undo/replay and legacy content. Run affected collab/MCP suites, frontend build and the focused browser spec.

## Documentation and rollout

This changes shared writer behavior or public tool rejection semantics, so repository Rule 6 requires owner approval of a detailed design before product code changes. Update the human MCP guide, JSON schema/example and agent-readable guide if order becomes a caller requirement; otherwise describe normalization. Reconcile the internal API/validation matrix and recovery runbook. No production deployment is included in this ticket.
