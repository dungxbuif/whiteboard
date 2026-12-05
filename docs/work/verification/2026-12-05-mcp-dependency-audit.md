# MCP release-candidate dependency audit — 2026-12-05

Scope: clean `feature/wb-mcp-add-elements` checkout at `a9b0783` plus a documentation-only follow-up. This is an npm advisory inventory, not an exploitability assessment or a deployment verdict.

## Evidence

- `npm ci --ignore-scripts` in `src`: installed the pinned lockfile without changing it.
- `npm audit --json` in `src`: 13 vulnerable packages: 1 low, 5 moderate, 6 high, 1 critical.
- `npm audit --omit=dev --json` in `src`: 8 vulnerable packages: 3 moderate, 4 high, 1 critical. The reported production-set names are `@hono/node-server`, `body-parser`, `cross-spawn`, `dompurify`, `fast-uri`, `follow-redirects`, `hono` and `ws`.
- npm reports a semver-compatible direct fix for `ws` (`8.23.1`) and a fix path for the seven transitive entries. The critical `cross-spawn` advisories in this audit describe Windows command/argument injection; Whiteboard's documented runtime is Linux/Mac. That platform observation does not clear the rest of the inventory.

## Release follow-up

Trace each package to the shipped MCP, collab and frontend artifacts; distinguish reachable server paths from build-only or platform-specific code. Prepare a separately reviewed lockfile/dependency update, rerun unit, integration, two-agent/browser and production build gates, and compare the post-update `npm audit --omit=dev` result. Keep the production canary pending until this review has a disposition. No package version was changed by this audit.

Related: [MCP implementation evidence](2026-12-05-mcp-add-elements.md), [validation matrix](../VALIDATION_MATRIX.md), [backlog](../BACKLOG.md).
