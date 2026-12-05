# Excalidraw upstream source versus published SDK — 2026-12-05

Owner goal: functional paid-feature parity and useful Excalidraw integrations inside Whiteboard. This is a read-only dependency/source audit, not an editor upgrade or release.

## Direct evidence

- `rtk proxy npm view @excalidraw/excalidraw version dist-tags --json` from `src` returned `version: 0.18.1`, `latest: 0.18.1` on 2026-12-05. The installed `src/node_modules/@excalidraw/excalidraw/package.json` is also 0.18.1. Its shipped `element/types.d.ts` lists no `stickynote`; its `Arrowhead` union has legacy `crowfoot_*` forms but no `cardinality_zero_or_many`.
- The [official current upstream element types](https://github.com/excalidraw/excalidraw/blob/master/packages/element/src/types.ts) declare `ExcalidrawStickyNoteElement` with a `baseHeight` field and include it in `ExcalidrawElement` and text-container unions. The same source declares `cardinality_zero_or_one` and `cardinality_zero_or_many` arrowheads, among other cardinality forms.
- The [official current package manifest](https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/package.json) still says `version: 0.18.0` in source and depends on monorepo `workspace:*` packages plus Mermaid converter 3.6.0. The source tree is not a drop-in npm upgrade to the published 0.18.1 package. This is an inference from the manifest and registry observation, not a build attempt.

## Consequence for Whiteboard

The published package cannot render/validate the native sticky type or the optional ER cardinality arrowheads. Whiteboard's strict `SceneContent` schema mirrors that package. A source build pinned to an upstream commit *might* supply both capabilities through one editor transition, but would require a separate compatibility migration across native element schema, Yjs document, browser adapter, assets, versions, export renderer, tests and VM100 package build. Neither a source type declaration nor the master branch alone proves those runtime paths.

The existing [sticky composite two-browser proof](2026-12-05-sticky-composite-browser-proof.md) remains a valid fallback, but it does not prove the upstream native behavior (auto-growing note height, actual sticky type). The [Mermaid ER audit](2026-12-04-excalidraw-integration-inventory.md) still rejects a lossy legacy arrowhead map. Do not claim full parity from a composite marker or a package name change. Evaluate a pinned source-build prototype and compare its scope/risks with the composite path before the Rule 6 implementation decision.

Public documentation does not change from this investigation. The source links above are live upstream references and may change; any implementation must pin a commit and record its hash/license and reproducible build.
