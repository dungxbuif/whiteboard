# MCP release-candidate dependency audit — 2026-12-05

Scope: clean `feature/wb-mcp-add-elements` checkout through `c20dbdb` plus a disposable npm-resolution experiment. This is an npm advisory inventory and release design input, not an exploitability assessment or a deployment verdict.

## Evidence

- `npm ci --ignore-scripts` in `src`: installed the pinned lockfile without changing it.
- `npm audit --json` in `src`: 13 vulnerable packages: 1 low, 5 moderate, 6 high, 1 critical.
- `npm audit --omit=dev --json` in `src`: 8 vulnerable packages: 3 moderate, 4 high, 1 critical. The reported production-set names are `@hono/node-server`, `body-parser`, `cross-spawn`, `dompurify`, `fast-uri`, `follow-redirects`, `hono` and `ws`.
- npm reports a semver-compatible direct fix for `ws` (`8.23.1`) and a fix path for the seven transitive entries. The critical `cross-spawn` advisories in this audit describe Windows command/argument injection; Whiteboard's documented runtime is Linux/Mac. That platform observation does not clear the rest of the inventory.

## Release follow-up

The direct `ws` dependency is imported by collab. `@hono/node-server`, `hono`, `body-parser`, and `fast-uri` enter through the MCP SDK; presence in the tree does not prove the corresponding vulnerable path is executed. `dompurify` comes through Excalidraw/Mermaid, `follow-redirects` through frontend Axios, and `cross-spawn` through the SDK or Excalidraw. MCP and collab Dockerfiles copy root `node_modules` after npm prune; frontend serves a static Nginx image. A first scratch lock update nested `ws@8.23.1` under `collab/node_modules`, which the current collab runtime image would omit.

In a disposable directory containing only package manifests, a clean lockfile resolution with direct `ws@8.23.1`, Vite `7.3.8`, and overrides for `follow-redirects@1.16.3` and `postcss-selector-parser@6.1.6` gave zero `npm audit` findings, both full and `--omit=dev`. Plain `npm ci --ignore-scripts --no-fund --no-audit` passed (614 packages), then `npm prune --omit=dev --ignore-scripts --no-audit --no-fund` passed; `ws` resolved from root `node_modules`. Regeneration required `--legacy-peer-deps` in this npm 10.1.0 scratch setup after plain lock-only install failed in Arborist with `Cannot read properties of null (reading 'edgesOut')`; this flag was **not** needed for `npm ci`. The candidate lock changes 277 package-version/path entries, with 135 added and 158 removed paths. No product manifest, lockfile, Dockerfile or running service was changed. This scratch proof is not a Linux image or runtime test.

The reviewed [dependency design](../tickets/WB-MCP-DEPENDENCIES/DETAIL_DESIGN.md) specifies implementation, Linux image smoke, full regression, rollback, and documentation. Keep the production canary pending until the design and actual candidate have a disposition.

Related: [MCP implementation evidence](2026-12-05-mcp-add-elements.md), [validation matrix](../VALIDATION_MATRIX.md), [backlog](../BACKLOG.md).
