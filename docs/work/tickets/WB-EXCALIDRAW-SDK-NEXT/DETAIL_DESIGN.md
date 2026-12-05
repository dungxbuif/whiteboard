---
artifact_type: detail_design
id: WB-EXCALIDRAW-SDK-NEXT
status: blocked
owner: shared
updated: 2026-12-05
approval: approved_2026-12-05_in_chat
---

# Evaluate a pinned upstream Excalidraw editor build

Owner approved this specific design in chat on 2026-12-05 after receiving links to this design and `WB-MCP-ADD-ELEMENTS`. This authorizes the pinned eight-package compatibility implementation and two-stage rollout design, subject to its verification and rollback gates; it is not approval for unreviewed Plus feature contracts.

Implementation provenance update: [two independent normalized builds](../../verification/2026-12-05-upstream-vendor-provenance.md) found path-dependent absolute Sass URLs in one development source map, normalized them, and reproduced the new editor tarball hash across checkout paths. The other seven package hashes are unchanged. This is a recorded packaging ruling under the approved reproducible-source design; runtime bundles are unchanged.

Integration finding: the approved release-A requirement to use the new editor while writing only the old scene format is blocked by a semantic binding change. New bindings use `mode`/`fixedPoint`; the durable old format uses `focus`/`gap`. Converting back would lose bound-node movement semantics. The local package switch was reverted after the failing strict-schema render tests. The [concrete staged-writer amendment](STAGED_WRITE_AMENDMENT.md) needs owner review before resuming product changes; see [evidence](../../verification/2026-12-05-upstream-vendor-provenance.md#whiteboard-integration-gate).

## Why this cross-cutting item exists

The owner wants the paid Excalidraw+ behavior inside Whiteboard, including native sticky notes and editable ER optional cardinalities. The [release-gap audit](../../verification/2026-12-05-excalidraw-upstream-release-gap.md) found that npm `@excalidraw/excalidraw` still publishes 0.18.1, while current official source already defines `stickynote`, `baseHeight`, and `cardinality_zero_or_many`. The installed editor and Whiteboard validator do not. [Sticky design](../WB-PLUS-STICKY-BOARDS/DETAIL_DESIGN.md), [Mermaid design](../WB-PLUS-MERMAID/DETAIL_DESIGN.md), [canvas compatibility probe](../../verification/2026-12-05-excalidraw-canvas-sdk-probe.md), [backlog](../../BACKLOG.md), and [validation](../../VALIDATION_MATRIX.md) are the related records. Source declarations suggest one native editor transition may solve two structural gaps, but they do not prove a usable package or runtime behavior.

## Proposed isolated feasibility spike

1. Pin one exact upstream commit SHA and record MIT license, build tooling, transitive workspace packages, package sizes and supply-chain hashes. Build the official editor and its monorepo dependencies in a disposable checkout with no Whiteboard app dependency change. Do not consume moving `master` in a production manifest.
2. Pack a local artifact and test it in an isolated Whiteboard worktree, using the same version for frontend, MCP render worker and any Excalidraw-dependent tests. Record API/type drift and an explicit migration list rather than introducing permissive `any` or accepting unknown scene fields.
3. Compare native sticky creation/edit/move/reflow/footer/export and ER `0..1`/`0..n` marker rendering and bound-node movement against the pinned 0.18.1 baseline. Test all existing slide, image, arrow, Yjs collaboration, library, version restore and export flows because the new source uses `created`, `baseHeight`, fixed-point binding `mode`, additional arrowheads and possibly different ordering/serialization fields.
4. Measure browser bundle, render-worker RSS/time, font assets, VM100 build/restart/rollback and saved-scene forward/backward compatibility. A scene written by the new editor must remain readable after rollback or the release must define a safe one-way migration with backup and explicit cutover policy.

This spike is reversible and does not authorize deployment. Its output is a comparison table: source-built native path versus current-0.18 composite path, with exact tests, missing behavior, implementation size and rollback risk. A production upgrade is selected only after that evidence and a reviewed public/durable contract. Avoid using the old editor with a broadened schema alone: it cannot render an arrowhead it does not implement.

The first [pinned build spike](../../verification/2026-12-05-upstream-editor-build-spike.md) succeeded at commit `4372494df0805507ec302026cdc69ae76b9304dc` after including the `@excalidraw/utils` workspace. Its 31 MB editor tarball is not a standalone installable upgrade because several packed `0.18.0` workspace dependencies are absent from npm. Next proof must bundle matching packages and run an independent consumer/editor smoke before touching Whiteboard. Exact upstream pnpm 11.28.12 build reproducibility is still open.

The [follow-up consumer spike](../../verification/2026-12-05-upstream-editor-consumer-spike.md) bundled eight matching workspace packages, installed them in a separate React/Vite consumer, built successfully and created a native `stickynote` with bound text in Chromium. This removes the standalone-install uncertainty only for a complete locally packed bundle. Next proof is a Whiteboard compatibility spike after specific Rule 6 review: schema/adapter, all browser and render-worker paths, collaboration, exports, saved scenes, migration and rollback. That spike had not yet verified the exact pnpm version; the follow-up below addresses it.

The [exact-toolchain and ER probe](../../verification/2026-12-05-upstream-exact-toolchain-er-probe.md) subsequently used pnpm 11.28.12 for every nested build command and reproduced all eight tarball hashes across two builds. Its isolated browser created a native sticky and `cardinality_zero_or_many` arrow, then exported distinct SVG and PNG. Crucially, the new root package no longer exports `exportToSvg`/`exportToBlob`; Whiteboard's current MCP renderer import would fail until migrated to `exportScene({type,data,config})`. Clean-machine/CI rebuild and Whiteboard integration are still open.

## Concrete implementation proposal for review

Choose the **pinned native-source path** if its compatibility gates below pass. Keep the composite sticky implementation as a fallback, not a parallel scene format. Build all eight upstream packages from commit `4372494df0805507ec302026cdc69ae76b9304dc` using the upstream-declared pnpm 11.28.12 and a frozen lockfile. The [license at that commit](https://github.com/excalidraw/excalidraw/blob/4372494df0805507ec302026cdc69ae76b9304dc/LICENSE) is MIT; retain its notice and record SHA-256 for every resulting tarball. Vendor the eight tarballs plus manifest under `src/vendor/excalidraw/<commit>/` so the three npm-workspace Docker builds do not depend on unpublished Excalidraw packages; reference exact `file:` tarballs from the root lockfile/workspace manifests. Add the vendor directory to the frontend, collaboration and MCP Docker build contexts before `npm ci`, and verify hashes before build. Do not use moving `master`, registry `latest`, an unpinned Git URL or a single editor tarball without its matching workspace packages. If exact-toolchain rebuilds differ, stop and investigate before committing binary artifacts.

The current code paths that must change together are:

| Boundary | Current evidence | Required change/check |
| --- | --- | --- |
| Npm workspaces and images | `src/frontend/package.json` and `src/mcp/package.json` pin `@excalidraw/excalidraw` 0.18.1; `src/{frontend,mcp,collab}/Dockerfile` each runs root `npm ci`. | Consume the same eight-package bundle in every build, including `@collab/contracts`' imported editor types; test clean Docker builds and license/SHA manifest. |
| Durable scene contract | `src/packages/collab-contracts/src/index.ts` derives `NativeElement` from the old SDK and uses strict Zod element unions, old `lastCommittedPoint`, legacy crowfoot values and `{elementId,focus,gap}` bindings. | Add an explicit format version/read adapter and a typed new union for `stickynote`, text-container linkage, `created`, `baseHeight`, current binding shape and cardinality values. Keep rejection of unsafe fields and references; do not loosen the schema to `passthrough` or cast to `any`. |
| Go library/duplicate paths | `src/backend/internal/usecase/library_ucase.go` enumerates allowed element types/fields and text containers; `duplicate_durable_validation.go` validates old bindings and arrowheads. | Make both validators understand the versioned new format, preserve IDs/file references and reject malformed new fields. Add older-scene and new-scene import, duplicate and restore cases. |
| Collaboration and browser | `src/collab/src/{document,version-restore,promotion}.ts`, `src/frontend/src/collab/excalidraw-adapter.ts` and `excalidraw-wrapper.tsx` all parse or project the native elements; public reader uses the same editor. | Prove round-trip without field loss, stale-client denial, Yjs two-browser convergence, offline recovery, undo/redo, frame membership and text editing. No client may submit new-format writes while any deployed reader only supports old format. |
| Dashboard font asset | `src/frontend/src/styles/dashboard.css` loads Virgil from the npm package's `dist/prod/fonts/Virgil/Virgil-Regular.woff2` path for the Sketch variant. | Verify the source-built tarball includes that asset at the same path, that Vite emits it, and that the browser reports the actual `Whiteboard Virgil` face loaded in light/dark/mobile after the SDK swap. |
| MCP and rendering | `src/mcp/src/{render-worker,render-child,export-tools}.ts` validates scenes; `src/mcp/render/main.ts` uses `exportToSvg`, `exportToBlob` and `convertToExcalidrawElements`. The pinned source root no longer exports the first two. | Replace the old calls with typed `exportScene({type,data,config})`, preserving background, padding, dimensions, embedded fonts/assets and current size/time limits; build render bundle against the exact same editor and test Mermaid/diagram conversion, sticky/ER PNG/SVG, malicious-input denial and bounds. |

### Format rollout and rollback policy

Use two releases behind a server-enforced new-format write gate. **Release A** replaces editor/reader/renderer and accepts both old and new scenes, but continues writing the old format; test old persisted scenes and all current browsers/MCP paths. A rollback from A to the current image is safe only while no new-format scene has been written. **Release B** enables new-format writes only after all browser, collaboration, API, Go validator and MCP render instances run A-compatible code. A rollback from B must target the A-compatible image, never the pre-upgrade 0.18.1 image. Disable the write gate before rollback and preserve new scenes; restoring an old database snapshot and losing user edits is not an acceptable normal rollback. Record the first new-format write and retain an A-compatible image until the next migration proves otherwise.

Persist a top-level `nativeFormatVersion` discriminator only if the full backend/API/schema compatibility review confirms it is the least disruptive marker; the current strict scene contract would reject it. Before choosing it, compare a version field in the scene envelope with explicit version inference from element shape, including empty scenes and old clients. Do not silently down-convert `stickynote` or `cardinality_zero_or_many` into legacy rectangles/crowfeet, because that changes editing and diagram semantics.

### Acceptance and stop conditions

1. Verify exact-toolchain reproducible tarballs, clean npm lockfile install and all three Docker builds; record editor/browser and renderer bundle sizes versus the 0.18.1 baseline.
2. Run stored-scene compatibility fixtures through browser, Go library/duplicate validator, collaboration projection, MCP renderer, version restore and export, including old text, freehand, images, arrow bindings, frames and custom metadata. Assert byte/semantic preservation where expected.
3. Create/edit a native sticky, stretch it with text, move it with bound text and arrows, group/reorder it, save/reload, collaborate through two browsers and two keyed agents, then export and restore it. Check ER `0..1` and `0..n` arrowheads visually and after bound-node movement.
4. Rehearse A→B→A rollback on a restored production-like database after a new-format write. Require zero lost scenes/files, bounded renderer RSS/time and passing health/readiness. A failure of backward read, new-format safety or rollback blocks the upgrade and returns to the composite path for features it can faithfully deliver.

This proposal is the specific major-dependency/scene-contract/runtime design for owner review under Rule 6. Approval of the broad Whiteboard goal alone does not select the artifact provenance, format version or rollout policy. If approved, the first product change is an isolated worktree implementation of the package bundle and typed adapter with narrow tests; no production promotion occurs until the acceptance gates pass.

## Likely implementation contract if selected

Use one pinned, reproducibly built editor artifact throughout browser and render paths. Version the `SceneContent` schema and adapter; explicitly migrate old crowfoot arrowheads, bindings and image metadata without silently discarding data. Preserve native IDs, manual changes, frames, libraries, Go authority, Yjs writer, audit and export. Keep producer/consumer schema versions compatible during rolling deploy, gate new-element writes until all readers/renderers support them, and include a rollback rehearsal on a restored production-like database. Reconcile human/agent-readable format guides and example scenes only after the new behavior ships.

## Alternatives and decision gate

The current native composite sticky approach passed a focused two-browser drag/edit/undo probe and remains a fallback. A custom ER optional marker would need to survive bound-node movement and every export; a static circle or lossy crowfoot mapping is rejected. Waiting for an npm release might avoid source-build maintenance but cannot satisfy a current delivery without a dated release commitment. A vendored fork gives control but adds patch maintenance. Compare all against the spike rather than declaring the newest source automatically safe.

| Path | Proven now | Main remaining cost/risk | Decision |
| --- | --- | --- | --- |
| Pinned upstream source bundle | Eight matching tarballs install/build in a separate consumer; native `stickynote` and text can be created in Chromium. | Native format and dependency transition crosses all readers, validators, renderers and rollback targets; ER cardinality still needs visual/runtime proof. | Preferred for actual native parity if the acceptance gates pass. |
| Composite on npm 0.18.1 | Two-browser drag, bound-text edit, arrow binding, reload and undo passed for rectangle/text/footer composite. | No native sticky element/auto-growth guarantee; optional ER arrowheads remain absent and need a separate faithful renderer. | Fallback for sticky boards if source migration fails. |
| Wait for published npm release | No current package migration required. | No date or compatibility commitment; paid feature goal remains incomplete. | Re-evaluate only if a suitable release appears before cutover. |

The source-built package would change major dependencies, public/native element contracts, architecture, runtime and potentially migrations. Repository `AGENTS.md` Rule 6 requires specific design approval before any product implementation. For the isolated read-only/build-only spike, record the exact commands and outputs in a verification note; if the spike edits Whiteboard code even in a worktree, seek the required approval first. Public docs and ERD do not change from the spike alone; after selected implementation, update architecture, API/scene schema, operation runbook, human/agent docs, changelog, backlog, validation and context.
