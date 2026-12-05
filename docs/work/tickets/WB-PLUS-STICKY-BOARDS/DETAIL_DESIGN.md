---
artifact_type: detail_design
id: WB-PLUS-STICKY-BOARDS
status: draft
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Editable sticky notes and clustered boards

## Intent and current boundary

The owner requested functional equivalents of paid Excalidraw+ features and an agent-operable Whiteboard. The [official Plus MCP catalog](https://plus.excalidraw.com/docs/mcp/tools) documents `create_sticky_notes`: colored note clusters, optional headings, compact grid/columns, explicit placement or slide `frameId`, return IDs/bounds, and an optional creation-date footer. It also documents individual `stickynote` additions through its general editor tool. [Backlog](../../BACKLOG.md), [validation](../../VALIDATION_MATRIX.md), [Plus matrix](../../verification/2026-12-04-excalidraw-plus-parity.md) and [SDK/browser probe](../../verification/2026-12-05-excalidraw-canvas-sdk-probe.md) record the Whiteboard gap.

Whiteboard pins the open-source Excalidraw React package at 0.18.1. Its installed element union has rectangle, text and arrows but no `stickynote`; the current Whiteboard schema likewise has no such type, and the inspected editor menus have no sticky-note command. This design targets the paid *behavior* using native editable composites rather than introducing an unknown element type that the pinned editor would reject. It must pass browser move/edit/export proof before parity can be claimed.

The [upstream release-gap audit](../../verification/2026-12-05-excalidraw-upstream-release-gap.md) found a real native `stickynote` in current official source, but not in the latest published npm package. Therefore the [pinned-source editor spike](../WB-EXCALIDRAW-SDK-NEXT/DETAIL_DESIGN.md) is an explicit alternative to evaluate before selecting this composite for production. The composite proof below demonstrates compatibility with 0.18.1; it does not make that path the final decision or prove native sticky auto-growth.

## Public and human contracts

Add `create_sticky_notes({sceneRef,requestId,expectedSequence,clusters,columns?,notesPerRow?,noteSize?,frameId?,bounds?,showDates?})` requiring `scene:write`. `clusters` contains bounded items with optional title, one of yellow/blue/green/pink/orange and nonempty short note texts. Require either a valid slide `frameId` or explicit scene placement/default placement; validate that each note can fit the requested board bounds. Return board ID, each cluster cell, heading IDs, each note's body/shape/footer IDs and bounds, warnings, durable receipt and scene URL. Use existing exact-byte request-ID replay, sequence conflict and audit attribution. Limit cluster/note counts, text length, total elements and command bytes from a measured real-stack capacity probe before advertising numbers.

Add a human Sticky note command and a compact note editor in the Whiteboard toolbar. A person can create, edit text, change color, resize and move a note without losing its board metadata; this is not agent-only parity. A single note uses the same native composite with no cluster heading. If direct canvas double-click cannot reliably edit bound text in the pinned editor, expose an accessible edit action and preserve standard Excalidraw selection/undo behavior. Both human and agent edits must use the same Yjs durable scene, ACL, versions and exports.

## Native representation

Each note is a colored rectangle with one bound Excalidraw text element. The rectangle is the arrow-binding target, so arrows stay attached when it moves; shape/text share `frameId` and a stable `groupId`. Store a namespaced, versioned sticky marker in safe JSON `customData` on the rectangle: note ID, board ID, cluster ID, color, source text hash and optional creation time. Cluster headings are standalone text; grouping/bounds preserve their position. A date footer, when requested, is an additional small text element grouped with the note and explicitly reflowed/moved with it. Never rely on a second bound text container until the pinned editor proves it safe. All text remains native and selectable; a screenshot-only note is not acceptable.

The generated board's source layout and child IDs may reuse the reviewed `generatedObjects` Yjs root proposed by [chart/table design](../WB-PLUS-CHART-TABLE/DETAIL_DESIGN.md), with `kind: sticky-board`; if that root is not approved, a separately reviewed schema must carry equivalent stable provenance. Do not silently ship two incompatible generated-object stores. Manual edits to a note must survive later board changes; replacement either preserves edited note IDs/content or fails with a specific conflict unless the caller explicitly chooses to overwrite. A human-created note is never deleted by an unrelated agent board refresh. Colors and text contrast must work in both Sketch light/dark variants, browser presentation and PNG/SVG/PDF/PPTX export.

## Layout, authority and risks

Measure text with the pinned editor fonts and fallback glyphs; wrap without mid-word breaks, grow/shrink within the configured min/max note size, and report overflow rather than clipping. Lay clusters in stable row/column order, use a collision-free placement envelope and fit all children inside the native frame safe area when `frameId` is supplied. The board builder compiles native elements off the Go auth path, validates `SceneContent`, then submits one fenced collab writer operation. Go audits `create_sticky_notes`, verifies `scene:write` and extends the historical audit check constraint with an additive migration coordinated with other new MCP tools. No Plus credential, external fetch or new privilege is needed.

The biggest compatibility risks are composite drag/group semantics, footer movement, bound-text resizing, arrow reflow, undo/redo and strict native-schema acceptance. These require browser proof on the installed 0.18.1 editor; merely validating JSON or rendering PNG is insufficient. Building the current upstream editor source would expose its real `stickynote` type but touches every sync/export/version surface and needs the cross-cutting dependency/architecture review above. If the selected path cannot meet the acceptance criteria, do not label it full sticky-note parity.

## Verification and reconciliation

Small task exemption for a real-editor compatibility probe: yes. Reason: a test-only scene seeded with existing native elements will exercise drag/group and bound-arrow behavior in the pinned editor without changing product behavior. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. The result is evidence for the composite decision, not a shipped sticky-note feature.

The [completed two-browser compatibility case](../../verification/2026-12-05-sticky-composite-browser-proof.md) passed 1/1 after extending the test: grouped body/footer moved with the note rectangle, arrow remained bound, body text edited and synchronized, undo restored the old text, and reload retained the moved footer. The pinned editor needs two double-clicks to edit a selected grouped body: first enters the group, second opens its text editor. Provide an explicit one-action Edit control. Long-text reflow, cluster layout, agent tool, visuals and exports remain unproven.

1. Isolated native fixture: one note and multi-cluster board; strict schema validation and visual PNG/SVG; test note move with arrow binding, footer group, text edit/reflow and undo in the real editor.
2. Disposable real stack: two agent keys and two browser principals create, edit, recolor, move and delete notes while preserving IDs and manual additions across reload and version restore. Deliberate same-sequence conflict, exact replay, changed-body denial, revoked-key denial and audit/receipt attribution.
3. Slide and accessibility proof: two-color-variant screenshots at desktop/mobile widths, frame-scoped presenter camera, keyboard creation/edit, screen-reader labels, export and no off-frame clipping. Check colors/contrast and long Vietnamese/Japanese/RTL text.
4. Reconcile requirements, architecture/Yjs metadata, MCP ADR/audit migration, toolbar guide, human [agent guide](../../../user/agents.md), agent-readable schema/examples, changelog, backlog, validation and context. Public docs update only with shipped behavior.

## Rule 6 decision

Review the native composite versus editor-upgrade choice, shared generated metadata, human editing contract, date footer/move behavior and measured limits before implementation. The public MCP tool, UI, schema and audit migration require specific approval under repository `AGENTS.md` Rule 6.
