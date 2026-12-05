---
artifact_type: detail_design
id: WB-MCP-DEPENDENCIES
status: draft
owner: shared
updated: 2026-12-05
approval: pending
---

# MCP release-candidate dependency remediation

## Trace and problem

This release gate follows the approved [native MCP element ticket](../WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md), the [collaboration phase](../../phases/PHASE-COLLAB-V2.md), [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), and [advisory inventory](../../verification/2026-12-05-mcp-dependency-audit.md). On the isolated `feature/wb-mcp-add-elements` branch, `npm audit --omit=dev` reports eight vulnerable packages, including direct `collab` WebSocket dependency `ws@8.22.0`. The production MCP and collaboration Dockerfiles install the root npm workspace, prune dev dependencies, and copy only root `node_modules` into runtime images. A lockfile that nests a runtime dependency under a workspace can therefore pass host tests and still fail in the image.

The intended outcome is a reproducible, audited, runnable set of production dependencies for the same MCP/collab/frontend behavior. This is a dependency and image release gate, not a feature or a production deployment approval.

## Scope and proposed change

1. In `src/collab/package.json`, pin `ws` to `8.23.1`. In `src/frontend/package.json` and root `src/package.json`, pin Vite to `7.3.8` so the workspace has one declared version. Preserve `@modelcontextprotocol/sdk@1.32.1` and `@excalidraw/excalidraw@0.18.1` unless a test proves they must change.
2. Add root npm overrides only for unresolved transitive advisories: `follow-redirects@1.16.3` and `postcss-selector-parser@6.1.6`; let compatible transitive releases resolve `@hono/node-server`, `body-parser`, `cross-spawn`, `dompurify`, `fast-uri`, and `hono`. Commit the resulting single `src/package-lock.json`; do not commit a project `.npmrc` with `legacy-peer-deps` or run `npm audit fix --force`.
3. Regenerate the lockfile from clean manifests. A scratch proof used npm 10.1.0 with `npm install --package-lock-only --ignore-scripts --legacy-peer-deps`; the resulting lockfile then passed plain `npm ci --ignore-scripts` and `npm prune --omit=dev` and resolved `ws` from root. The scratch lockfile changed 277 package-version/path entries, added 135 paths and removed 158, so review the entire diff rather than assuming a security-only patch. If a narrower reproducible lock update works with the same pins and audit result, prefer it. If plain `npm ci` fails or the image has missing modules, stop and amend this design before promotion.
4. Keep the existing two Dockerfiles unless image proof finds a nested runtime dependency. If so, amend this design for a Docker copy/module-layout change before implementing it. Do not rely on host module resolution as image proof.

## Impact and alternatives

Public API, MCP tool schemas, DB schema, authorization, and user-visible flows are unchanged. Security supply-chain state and build/runtime contents change. The frontend Nginx image serves built assets; its package tree is build-only. The MCP and collab images include root npm modules after pruning, including some workspace packages not imported by those runtimes. `cross-spawn`'s listed command-injection advisory is Windows-specific; production is Linux, but the package remains in the audit inventory until fixed.

Rejected: patch only direct `ws` while leaving the seven transitive findings. Rejected: trust a lockfile that passes `npm audit` without `npm ci`, production image startup, and actual module resolution. Deferred: upgrade the MCP SDK or Excalidraw SDK wholesale, since that changes API/integration risk beyond this release gate.

## Verification and rollback

- Red baseline: record `npm audit --omit=dev --json` and package paths from the committed lockfile; the current result is eight findings. Confirm direct `ws` is imported by the collab server.
- Green: `npm ci --ignore-scripts`, `npm audit --json`, `npm audit --omit=dev --json`, `npm ls`, and `npm prune --omit=dev --ignore-scripts` against the candidate lockfile. Require zero advisories for both audits or separately document any irreducible finding with owner review. Confirm `ws` resolves inside the copied runtime tree.
- Build actual Linux/amd64 MCP and collab images using the committed Dockerfiles. Start the collab server and MCP HTTP/stdio processes in a disposable environment; verify health and representative authenticated MCP write, audit receipt, WebSocket connection, and export. A host-only `require.resolve` is insufficient.
- Rerun MCP 45/45, collab 215/215 on disposable PostgreSQL, Go `go test ./... -count=1`, frontend build, and the six-case two-agent/two-browser suite. Compare behavior with [prior evidence](../../verification/2026-12-05-mcp-add-elements.md).
- Roll back by redeploying the previously pinned image digest; do not mutate the production database or agent keys for this dependency gate. Do not promote until the owner-origin production canary separately passes.

## Documentation reconciliation

Before implementation this design and the [dependency inventory](../../verification/2026-12-05-mcp-dependency-audit.md) are the work notes. After implementation update the [architecture dependency note](../../../architecture/ARCHITECTURE.md), [release checklist](../../../operations/RELEASE_CHECKLIST.md), [validation matrix](../../VALIDATION_MATRIX.md), [backlog](../../BACKLOG.md), [context](../../../CONTEXT.md), and [changelog](../../../releases/CHANGELOG.md) with exact evidence and image digests. The [public agent guide](../../../user/agents.md) and its `src/frontend/public/docs/` copy need no content change if MCP contracts and setup remain identical; verify that assumption. No ADR is expected because package ownership and runtime boundaries stay the same; create one if image layout changes.

## Approval gate

Repository `AGENTS.md` Rule 6 requires detail-design approval for security, runtime configuration, and major dependency changes. Approval of the earlier `add_elements` design does not cover this separate lockfile and image gate. Await review of this exact scope before changing product manifests, lockfile, or Dockerfiles.
