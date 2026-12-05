# Exact-toolchain upstream bundle and ER export probe — 2026-12-05

Purpose: close the pnpm-version uncertainty from the [first consumer spike](2026-12-05-upstream-editor-consumer-spike.md) and test the native ER `0..n` marker before changing Whiteboard. This is an isolated `/tmp` build/browser experiment, not a product dependency or schema change. [Proposed upgrade design](../tickets/WB-EXCALIDRAW-SDK-NEXT/DETAIL_DESIGN.md) remains pending specific Rule 6 review.

## Inputs and reproducibility

- Official source commit `4372494df0805507ec302026cdc69ae76b9304dc`, shallow filtered sparse checkout (`packages`, `scripts`). Node `v24.22.1`; upstream-declared pnpm `11.28.12`; frozen upstream lockfile.
- `node /Users/dungxbuif/.cache/node/corepack/pnpm/11.28.12/bin/pnpm.cjs install --frozen-lockfile --filter @excalidraw/excalidraw... --filter @excalidraw/utils...` passed in 52.1 seconds. The first exact-entrypoint `build:packages` also passed, but inspection showed its nested `pnpm` subprocesses resolved global 11.25.0. That run alone did **not** establish exact-toolchain reproducibility.
- A disposable PATH shim made every nested `pnpm` invoke 11.28.12; `pnpm --version` through that PATH returned 11.28.12. Two fresh `build:packages` runs and `pnpm pack` of all eight packages passed. SHA-256 for each tarball was **identical across the two exact-toolchain builds**. This establishes deterministic archives in this checkout/environment; clean-machine and CI reproducibility remain untested.

| Same-commit package tarball | Exact-toolchain SHA-256 |
| --- | --- |
| `excalidraw-common-0.18.0.tgz` | `f613e145792fd4bc7bece92e9b7175d9985efa0f8809c3019bc883997671fa2c` |
| `excalidraw-element-0.18.0.tgz` | `a9970ddd1bbf11a1740ac79811c4b286e711326822cd49fd2f566ed8f26e9f6c` |
| `excalidraw-excalidraw-0.18.0.tgz` | `8eb809f3ded46efeec1514aef747ddd3385cdeeb9bc991ec617ca8a22c028c21` |
| `excalidraw-fractional-indexing-3.3.0.tgz` | `a919837776c6657fed7a079874d7b3aef3809d61b8a3d1313393f1a5007e710d` |
| `excalidraw-history-0.18.0.tgz` | `238d0ceded71d51ff4cbcd8fb5fc617dc17839a179d96515746ec5c90f8b11a6` |
| `excalidraw-laser-pointer-1.3.1.tgz` | `aebe9dc7f231ba79d3fc59ed3ff23c7888427a51f924868dd0cbd52215b870a9` |
| `excalidraw-math-0.18.0.tgz` | `9abd49ae6f129f99434dfeb42a3853ec8cb57d5c13af5a168e7964c547b770b5` |
| `excalidraw-sloppy-0.18.0.tgz` | `d466f8d18d93ca87044638e2e86e6f0bcdf7d692fa1922915f0ddaa5302a7797` |

The changed hashes versus the earlier global-11.25.0 bundle are expected evidence that the toolchain choice matters. Treat these exact-toolchain hashes as the current spike baseline, not as production provenance until the clean build gate passes.

## Independent consumer/browser results

Installed all eight local tarballs into a separate React 19.2.0/Vite 7.3.0 consumer: `npm install --package-lock=false --no-audit --no-fund` passed (177 packages); `npm run build` passed. In Chromium, drawing a sticky and entering `Exact pnpm sticky` yielded live `stickynote` plus `text` elements. Drawing an arrow and selecting **Cardinality (zero or many)** from the editor's arrowhead menu yielded `endArrowhead: "cardinality_zero_or_many"` in `onChange` scene data. After a reload from a temporary saved scene, the canvas visibly showed the sticky, date footer and circle/crowfoot arrow endpoint: [browser screenshot](2026-12-05-exact-toolchain-native-sticky-er.png).

The source editor's public root export API has changed: `exportToSvg` and `exportToBlob` imports used by Whiteboard's `src/mcp/render/main.ts` are not exported by this bundle. The consumer failed to load when importing `exportToSvg`. Upstream root exports `exportScene` instead; switching the disposable consumer to `exportScene({type,data,config})` succeeded. On the scene above, native `0..n` SVG had 8,872 markup bytes and nine paths; replacing only its end arrowhead with legacy `arrow` produced 7,807 bytes and seven paths. Native PNG export returned `image/png`, 17,201 bytes. This proves a distinct SVG/PNG rendering path for the native marker in the consumer, **not** Whiteboard's MCP renderer compatibility or bound-node movement. The test-app console also had a missing favicon and browser `unload` Permissions Policy warning, with no failure of these interactions.

## Remaining gates

The old Whiteboard renderer must adapt to `exportScene` and preserve its 4096-pixel, 20 MiB, font, asset and timeout limits. The strict scene contract, Go validators, collaboration adapter, library import, version restore and deployed rollback remain untested against the new format. The source bundle is not yet a supported production replacement. No product or public docs changed in this probe.
