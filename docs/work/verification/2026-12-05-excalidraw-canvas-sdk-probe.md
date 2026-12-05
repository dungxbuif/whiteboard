# Canvas SDK compatibility probe — 2026-12-05

Related: [paid-feature matrix](2026-12-04-excalidraw-plus-parity.md), [backlog](../BACKLOG.md), [validation matrix](../VALIDATION_MATRIX.md).

## Question and method

Check whether Whiteboard can expose the requested Plus canvas additions simply by enabling functionality in its currently installed Excalidraw React package. This is a local package/API inspection; it does not change runtime behavior. The package is `@excalidraw/excalidraw` **0.18.1**, pinned in `src/frontend/package.json` and confirmed in `src/node_modules/@excalidraw/excalidraw/package.json`.

Inspected the package's shipped `dist/types/excalidraw/types.d.ts`, `element/types.d.ts` and development JS, then searched Whiteboard's frontend/backend/collaboration source for the same tool names. Source maps were excluded from JS searches because they contain embedded upstream source and generate misleadingly large matches.

## Findings

| Capability | Current installed package and Whiteboard evidence | Decision |
| --- | --- | --- |
| Frame and hand-drawn shapes | Element union includes `frame`, `magicframe`, rectangle, diamond, ellipse, text, line/arrow, freedraw and others. Whiteboard validates these native types and already uses frame slides. | Keep the native frame flow; do not add a duplicate frame plugin. |
| Bucket fill | Shipped JS uses `bucketFillIcon` for **Change stroke**, **Change background** and **Canvas background** commands. No dedicated flood-fill action/tool was identified in the shipped type API or named JS commands. | Color controls are not proof of bucket-fill parity. A separate interaction and document semantics design is needed. |
| Sticky notes | No `sticky` element discriminator exists in the installed element union. Whiteboard's strict `nativeElementSchema` also has no sticky type. | A new native sticky element would change schema/collaboration/export; assess a composed rectangle+text behavior separately before proposing it. |
| Minimap and autoshape | No named public type/API or Whiteboard feature implementation was found in the inspected installed package and source. | Treat as missing or unverified in this version; require a browser behavior probe and version/upgrade review before delivery claims. |

The package exposes a narrow `UIOptions.tools` surface (image), plus `renderTopRightUI`; it does not expose toggles for the requested four additions. An icon match alone does not prove an editing capability. Search absence is not a proof that no equivalent behavior can be implemented with lower-level APIs.

## Next delivery gate

First probe the pinned editor in a real browser for each interaction and record screenshots/scene output. For any missing behavior, write a focused detail design covering native scene compatibility, collaboration persistence, export, touch/keyboard accessibility and rollback before changing public UI or schema under repository Rule 6. A major editor upgrade is a separate compatibility decision because Whiteboard's strict scene validator and durable writer constrain new element fields.

Small task exemption: yes. Reason: run an isolated real-browser inventory of the currently installed editor's exposed controls and create one ordinary rectangle to inspect its saved native element type. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. This adds verification only and does not expose a new canvas tool. Compare both the initial and selected-shape tool lists, capture a screenshot, and record whether any minimap, sticky, autoshape or flood-fill affordance is actually visible. Use a disposable stack and delete it afterward.

## Real-browser follow-up

`cd src/frontend && ACCESS_TEST_DATABASE_URL=postgres://test:test@127.0.0.1:55439/devtool_a1_test npx playwright test -c playwright.collab.config.ts canvas-plus-inventory.spec.ts` passed **1/1** on a disposable local stack. The spec captured the base toolbar, **More tools**, the main menu, scene actions, and the selected rectangle's style panel. It waited for **Saved**, reloaded, and verified that the created element retained the same ID and native `rectangle` type.

The visible **More tools** list contains Frame tool, Web Embed, Laser pointer and Mermaid to Excalidraw. The main menu contained a dashboard link; scene actions contained Present and undo/redo. The selected rectangle panel offered stroke/background colors, widths, styles, roundness, opacity, layers and ordinary actions. None of these observed menus or panels exposed a minimap, sticky-note tool, automatic shape conversion or flood-fill action. The color swatches are fill *settings* for a selected element, not a bucket operation on an existing region. This strengthens the UI gap assessment for the pinned editor, but does not prove that no hidden shortcut or separate application route exists.

Visual evidence: [More tools](canvas-tool-probe/more-tools.png), [selected rectangle after save](canvas-tool-probe/selected-rectangle.png), [main menu](canvas-tool-probe/main-menu.png). All screenshots were inspected. This is local browser evidence, not a production-origin claim.
