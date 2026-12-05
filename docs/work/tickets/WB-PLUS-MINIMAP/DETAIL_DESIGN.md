---
artifact_type: detail_design
id: WB-PLUS-MINIMAP
status: ready
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Native-scene minimap for Whiteboard

## Trace and intent

The owner wants functional parity with the current paid Excalidraw+ canvas tools. The [paid-feature matrix](../../verification/2026-12-04-excalidraw-plus-parity.md), [SDK/browser probe](../../verification/2026-12-05-excalidraw-canvas-sdk-probe.md), [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md) and [frontend architecture](../../../architecture/ARCHITECTURE.md) show that Whiteboard embeds Excalidraw 0.18.1 but exposes no visible minimap. The [official November 2026 changelog](https://plus.excalidraw.com/changelog) describes a toggleable corner minimap with an `Alt+M` shortcut. On a large collaborative scene, users need orientation and fast navigation without zooming the whole scene away from their working view.

Add a compact optional minimap of the current authorized scene and current local viewport. It is a navigation aid, not a new scene element. This is a user-facing behavior contract, so repository `AGENTS.md` Rule 6 requires review of this design before implementation.

## Approaches and decision to review

1. **Proposed:** Render a lightweight local overlay from the restored display snapshot currently shown by the embedded editor, including any local pending image draft. Subscribe to Excalidraw's public `onScrollChange`, use its exported `getCommonBounds`/`getVisibleSceneBounds` helpers, and change only local viewport state when the user selects a map position. This shares the existing access path and avoids a second writer or server render.
2. Use a captured raster thumbnail of the whole scene. This would better resemble the rough canvas but would require recurrent export work, image/asset access, cache invalidation and large-scene limits. A stale bitmap would mislead collaborators.
3. Upgrade or replace the editor to obtain an app-level minimap. The pinned package exposes no minimap toggle, and a version swap can affect strict native element validation and durable collaboration. That decision belongs to a separate compatibility upgrade.

The proposed overlay is the smallest coherent navigation feature. The owner has authorized Plus parity generally; this document requests review of its precise UI and scene boundary before building it.

## Behavior and interaction

- In ordinary scene editing and read-only viewing, a labeled **Minimap** toggle and `Alt+M` shortcut open a compact panel. The shortcut is ignored in text entry and presentation mode. The map depicts live, nondeleted native elements and frame outlines in scene-relative positions, plus a high-contrast rectangle for the local visible viewport. A fit-to-scene affordance is separate from clicking the map. The toggle state is browser-local and resets closed on a new scene; no minimap preference or geometry is written into scene content.
- Pointer click/drag within the map recenters the local canvas while preserving the current zoom. Keyboard users can focus the map and use arrow keys to pan by a documented fraction of the visible viewport; those keys are consumed while the map has focus so the editor cannot move a selected shape. Escape closes it and returns focus to the toggle. The toggle and map targets meet 44 px touch sizing where applicable, expose accessible names and focus, and respect reduced-motion preference.
- Keep the minimap hidden while local presentation mode is active, including a hosted or admitted audience view, so it cannot fight host camera control or cover slide navigation. Ordinary read-only users can navigate their own viewport without obtaining edit rights.
- If the user is following a collaborator, a minimap navigation first sends the existing `presence.follow(null)` request and waits for the local follow state to clear before moving the viewport. If unfollow fails or does not confirm, leave the viewport unchanged and surface the existing presence error. This prevents a subsequent remote camera update from snapping back. The local minimap's own viewport changes may still be broadcast ephemerally to users following *this* user, as the current presence protocol already does.
- Bound the map drawing to a maximum of 240×160 CSS pixels on desktop and a viewport-safe smaller size on narrow screens. Place it above the existing bottom-right status/action cluster; test overlap with the right-side panels, mobile browser chrome and safe-area insets. If layout cannot avoid overlap at a narrow width, collapse to the toggle rather than obscure canvas controls.
- The panel reflects durable remote edits as they arrive and any unsaved local elements currently displayed by Excalidraw, including a recovered image draft. It shows only the same scene content already visible to that principal. No separate fetch, link preview, file bytes or collaborator viewport is displayed.

## Data and viewport algorithm

Read `api.getSceneElements()` (or its `onChange` snapshot) as the map's single source, so local pending/recovered elements and durable remote edits match the actual editor display. Compute one bounding box using the installed SDK's exported `getCommonBounds` (including rotated/linear geometry), then include the local visible bounds so an empty or far-panned scene still gives a usable map. Add a fixed proportional margin and guard zero-width/height, nonfinite values and extreme coordinates. Draw simplified outlines/silhouettes in SVG, with escaped/no user text content; do not claim pixel-identical thumbnail parity. Nested-frame children remain scene coordinates and need no duplicate transform; clip their marks to the containing frame in the miniature so an out-of-frame child does not appear as visible canvas content. A deleted element is omitted.

Read viewport geometry from `api.getAppState()` initially and Excalidraw's `onScrollChange` after mount, using `getVisibleSceneBounds` with the editor viewport dimensions. A `ResizeObserver` on the editor container rereads appState and dimensions after resize or device rotation, since the installed scroll callback does not cover that case. Throttle redraw to an animation frame and memoize scene bounds by element signature; avoid recomputing every element on each pointer move. Freeze the map's scene-to-panel projection from pointer-down until pointer-up, then recompute bounds, so a drag outside the scene or concurrent remote edit cannot move the target under the pointer. The installed package supports the bounds helpers and scroll callback, but the exact click-to-scroll conversion must be verified in a browser fixture before release. Drive the viewport through Excalidraw's imperative API with the current zoom preserved; do not persist `scrollX`, `scrollY` or zoom through Whiteboard's canonical `appKeys` or collaboration writer. A minimap gesture must create no scene update, request receipt or audit row.

Render at most the already accepted scene element count. For dense boards, coalesce visual marks at subpixel resolution instead of silently omitting distant elements. Text and image content become neutral geometry; avoid loading image bytes or drawing text into a new privacy surface. If bounds cannot be computed, show an empty-state message and leave canvas controls usable.

## Integration, release and rollback

Add one isolated frontend component beside `excalidraw-wrapper.tsx`; pass only the editor's currently displayed scene snapshot, local viewport and a local navigation callback. No public API, database migration, MCP tool, asset grant, role or deployment setting changes. Keep the toggle behind ordinary scene UI and suppress it in presentation modes. Removing the component restores the previous UI without data migration; existing scene content remains valid.

After implementation, update the [human-facing scene guide](../../../user/live-presentation.md) or a dedicated canvas guide with the toggle and keyboard instructions; update the agent-readable user guide only if it describes viewport control (the MCP scene remains unchanged). Reconcile the feature matrix, backlog, validation matrix, context, changelog and relevant architecture note. Public docs must not claim the feature until browser acceptance passes.

## Verification plan

- Unit-level geometry: empty scene, deleted elements, rotated elements/linear points, nested frames and clipping, extreme coordinates, zero-size bounds and a far-panned viewport. Freeze projection during a drag with a concurrent remote edit; check deterministic output and no bad CSS coordinates.
- Frontend interaction: pointer and keyboard pan preserve zoom, focus/Escape behavior, light/dark contrast and 390 px mobile layout. A resize or device rotation with no pan refreshes the viewport rectangle. Viewer has the toggle; presentation host/audience do not. A follower's map gesture waits for confirmed unfollow and does not snap back on the next remote camera packet. Reduced-motion and panel overlap checked visually.
- Disposable real stack: two browsers edit one wide scene; the minimap updates after an authorized remote edit and each browser keeps its own viewport. Click a distant map region, verify the corresponding colored shape appears on the actual canvas, then reload and verify no scene-content change, sequence advance or durable writer receipt from the navigation. Add a locally pending/unuploaded image and move it; the map must follow the displayed draft without requesting file bytes. This is stronger than testing internal appState alone.
- Production-origin canary with a real large scene and mobile touch remains a release gate; the local browser spec alone cannot prove device performance or deployed behavior.

## Decision requested

Approve the local overlay approach, navigation semantics and presentation suppression above under repository Rule 6. Sticky notes, autoshape and bucket fill remain separate Plus parity work because they change element creation or editing semantics.
