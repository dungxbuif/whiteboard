# Pinned upstream editor build spike — 2026-12-05

Owner goal: functional Plus feature parity through native editor behavior where possible. This is a disposable upstream build, not a Whiteboard dependency change or product release. [Source/release-gap audit](2026-12-05-excalidraw-upstream-release-gap.md) motivated the spike; [cross-cutting design](../tickets/WB-EXCALIDRAW-SDK-NEXT/DETAIL_DESIGN.md) lists the required Whiteboard gates.

## Source and commands

- `rtk proxy git ls-remote https://github.com/excalidraw/excalidraw.git HEAD` returned `4372494df0805507ec302026cdc69ae76b9304dc`. A shallow filtered sparse checkout of that commit under `/tmp/wb-excalidraw-upstream-spike` included `packages` and `scripts`; checked-out source was about 88 MB before install. No Whiteboard file or dependency changed.
- Upstream declares `pnpm@11.28.12`; global `pnpm` was 11.25.0. `corepack pnpm --version` failed in this environment with `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING`; directly invoking the cached pnpm 11.28.12 entrypoint reported the right version, but the build below used global pnpm 11.25.0. Exact-toolchain reproducibility remains unproven.
- `rtk proxy pnpm install --frozen-lockfile --filter @excalidraw/excalidraw...` passed supply-chain lockfile verification and installed 8/10 workspace projects. `rtk proxy pnpm build:packages` built the common/fractional-indexing/laser-pointer/math/sloppy/element/history packages but failed editor type generation: imports in `packages/utils/src` could not resolve editor/element modules. The filtered install omitted `@excalidraw/utils`, although editor `tsconfig.json` includes its source. Re-running type generation over the partial dist failed with TS5055 because declarations became compiler inputs.
- `rtk proxy pnpm install --frozen-lockfile --filter @excalidraw/utils...` added that workspace's dependency links; `rtk proxy pnpm --dir packages/excalidraw build:esm` then **passed** after clearing/rebuilding the editor dist. Built `dist` was about 52 MB and contained `dist/prod/index.js`, CSS and generated types with both `ExcalidrawStickyNoteElement` and `cardinality_zero_or_many`.
- `rtk proxy pnpm --dir packages/excalidraw pack --pack-destination /tmp/wb-excalidraw-upstream-spike` **passed**. The resulting `excalidraw-excalidraw-0.18.0.tgz` was about 31 MB; SHA-256: `7d39672d2ed9ba955cb4d151bcf18099f8c53087b0c20fc7b8b771aea234d5ff`. It was a local artifact only, not published or installed into Whiteboard.

## Packaging blocker and meaning

`pnpm pack` rewrote `workspace:*` dependencies to `@excalidraw/common`, `element`, `history`, `math`, `sloppy` version `0.18.0` (and Mermaid converter 3.6.0). Registry probes for `@excalidraw/element@0.18.0`, `common@0.18.0` and `history@0.18.0` each returned npm 404. The editor tarball alone therefore is **not an installable replacement** from the public registry; the matching workspace dependency set must also be built/packed and consumed together or otherwise vendored in a reviewed reproducible release bundle.

This spike establishes source-build feasibility of the editor package at one pinned commit, and a concrete packaging/dependency obstacle. It does not establish browser operation, `stickynote` insertion, ER rendering, old-scene migration, collaboration, renderer compatibility, production capacity, license review, rollback or a supported package publication. No Plus feature status advances from `planned` on this evidence alone.

The temporary checkout and tarball may be removed after recording this evidence. Public documentation does not change for an isolated build experiment.
