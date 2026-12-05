# Pinned upstream editor: independent consumer smoke — 2026-12-05

This is a disposable packaging/browser experiment for [WB-EXCALIDRAW-SDK-NEXT](../tickets/WB-EXCALIDRAW-SDK-NEXT/DETAIL_DESIGN.md), continuing the [first source build](2026-12-05-upstream-editor-build-spike.md). It does not change a Whiteboard dependency, scene schema or release status.

## Reproducible inputs

- Official Excalidraw source commit: `4372494df0805507ec302026cdc69ae76b9304dc`; shallow filtered checkout with `packages` and `scripts` under `/tmp/wb-excalidraw-bundle-spike`.
- Node `v24.22.1`; global pnpm 11.25.0. Upstream declares pnpm 11.28.12, so exact-toolchain reproducibility is still open.
- `pnpm install --frozen-lockfile --filter @excalidraw/excalidraw... --filter @excalidraw/utils...` passed; `pnpm build:packages` passed. Including utils in the install resolves the source type-generation link that the first spike missed.
- Packed eight packages from the same checkout: `@excalidraw/{fractional-indexing,laser-pointer,math,common,sloppy,element,history,excalidraw}`. Tarballs total about 32 MB, editor build `dist` about 52 MB. SHA-256 of the editor tarball: `399a2c149f886f60bdbbf343d3f2b79b9420a13cc1a206501af4871f0a584781` (a different build/archive from the first spike). Matching tarballs are necessary because packed `0.18.0` workspace dependencies are not published on npm.

| Packed tarball | SHA-256 |
| --- | --- |
| `excalidraw-common-0.18.0.tgz` | `a62724f557666ca18f9af92ecdf6583ac7531da3496aba8bef65c7928f38db6e` |
| `excalidraw-element-0.18.0.tgz` | `52d5d902e41956538fd975e57ab6e0ff08ebe7f9cbb08cdc1508970438818829` |
| `excalidraw-excalidraw-0.18.0.tgz` | `399a2c149f886f60bdbbf343d3f2b79b9420a13cc1a206501af4871f0a584781` |
| `excalidraw-fractional-indexing-3.3.0.tgz` | `7dab8e01fc19f88c626b52bb95b1006031da1051408a18370f61daab5f366529` |
| `excalidraw-history-0.18.0.tgz` | `9b57b6d67b6dca370b2279f620f91b50e67c6af19af2ad4db6557b3bdd2f2631` |
| `excalidraw-laser-pointer-1.3.1.tgz` | `aebe9dc7f231ba79d3fc59ed3ff23c7888427a51f924868dd0cbd52215b870a9` |
| `excalidraw-math-0.18.0.tgz` | `9abd49ae6f129f99434dfeb42a3853ec8cb57d5c13af5a168e7964c547b770b5` |
| `excalidraw-sloppy-0.18.0.tgz` | `d466f8d18d93ca87044638e2e86e6f0bcdf7d692fa1922915f0ddaa5302a7797` |

## Independent consumer result

Created a separate `/tmp/wb-excalidraw-consumer` with all eight `file:` tarball dependencies, React/React DOM 19.2.0 and Vite 7.3.0. `npm install --package-lock=false --no-audit --no-fund` passed (177 packages). `npm run build` passed; output was 6.8 MB overall, with one 1,820.52 kB JavaScript chunk (736.63 kB gzip). This is an unoptimized disposable consumer, not a Whiteboard bundle comparison.

Playwright CLI opened the Vite app in Chromium. The editor toolbar exposed **Sticky note**; clicking it, drawing a note and typing `Pinned source sticky` succeeded. A temporary consumer `onChange` callback reported a live `stickynote` element (`isDeleted: false`) and a linked `text` element with that text. The canvas exposed Undo afterward. Browser console reported a missing test-app favicon (404) and a browser Permissions Policy `unload` warning; neither prevented note creation. This proves the pinned native editor can be installed and run in an independent browser consumer with matching local packages.

## What this does not establish

No Whiteboard app code was changed. This smoke does **not** establish API/schema compatibility, collaborative sync, native sticky grouping/reflow/footer, ER optional-cardinality rendering, scene save/load, export, worker rendering, mobile behavior, performance under Whiteboard load or rollback safety. The pinned source release is still not a public npm replacement. Keep the product feature and SDK upgrade in progress/draft pending the Rule 6 design review and compatibility matrix.

The consumer, checkout and browser were temporary and can be removed after the results are recorded. No public documentation changed because no user-visible behavior shipped.
