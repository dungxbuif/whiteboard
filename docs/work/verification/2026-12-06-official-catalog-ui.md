# Official catalog UI slice

Base: `feature/wb-app-wide-mcp` at `d3ab42e`. Implements the browser portion of [the approved catalog design](../tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md) and [plan task 5](../../superpowers/plans/2026-12-06-official-library-catalog.md).

## Intended behavior and verification

The existing library panel will read the authenticated workspace catalog, show its source author/revision and all five item compatibility statuses, including the server reasons for Edge and Load Balancer. Only owners (`canImport`) may install a compatible item. Successful installation refreshes workspace libraries; editors retain insertion and catalog metadata access. Catalog paging uses offset/limit, and install sends catalogId/nativeItemId/requestId through the existing authenticated client. Uncertain install retries reuse a request ID; definitive HTTP failures clear it. Loading, failure recovery and pending install feedback are accessible.

Scope: library-panel.tsx, library-api.ts, frontend unit tests and this UI note. No Go, MCP, schema, deployment or backend documentation changes. Dashboard scene-sequence correction and real-stack catalog acceptance are owned by the integrating task.

Verification: add failing API/component regressions, implement, run focused and full frontend unit tests and production build. Review for role gating, unsupported item denial, pagination, retry identity, installation refresh and stale responses after workspace changes. This note records actual results below. Public catalog/API reference already describes the contract; this implementation does not expand it. No new ADR is needed.

## Evidence

- RED: `npm run test:unit -- src/lib/library-api.test.ts src/components/library/library-panel.test.tsx` failed 10 new cases because catalog methods/UI did not yet exist; the three existing cases passed.
- GREEN: the same focused command passed 13/13 tests. Tests cover attribution, all five entries and unsupported reasons/disabled install, owner install and list refresh, pending feedback, editor metadata/insertion without install, load/install recovery, additional pages, stale-workspace response suppression, authenticated API route/paging and request-ID retry behavior.
- Setup: `npm ci --ignore-scripts`; the first full test/build attempt found missing generated workspace package outputs. `npm run build --workspace @collab/contracts` then `npm run build --workspace @collab/diagram-kit` passed without source changes.
- `npm run test:unit` from `src/frontend`: pass, 53 files / 276 tests. Rerun after strengthening disabled-button, refresh-count and stale-response assertions also passed.
- `npm run build` from `src/frontend`: pass (`tsc -b && vite build`). Existing Browserslist, vendor annotation and bundle-size warnings remain; no dependency or lockfile changes.
- Playwright CLI session `wb-catalog-ui` against isolated Vite port 5197: mounted the real LibraryPanel with the committed pinned manifest and a fixture API. Owner sees five items, author/revision and unsupported reasons. Clicking Router sends the exact catalog/native IDs and displays the refreshed workspace item. Switching to editor hides all install controls while retaining Insert. At 375px viewport, no horizontal overflow. Screenshot inspected at `/tmp/wb-catalog-ui-editor.png`. This is component browser proof, not real-backend authorization or durable insertion acceptance.
- Final diff self-review (no reviewer subagent tool available): restricted file ownership, server contract, role guards, retry identities, compatibility denial and stale response guards checked; no blocking findings. `git diff --check`: pass.

## Usage and reconciliation

Open the existing workspace library panel. Read source attribution and compatibility in **Official library catalog**. An owner can choose **Install** on Switch, Firewall or Router, then use **Insert** on the installed workspace library below. Edge and Load Balancer remain visible with unsupported reasons and cannot install. Editors can browse this metadata and insert existing workspace items; owner-only import/install controls are hidden. Installation errors retain a retryable button; catalog loading failures offer **Retry catalog**.

The implementation matches the approved API and role model; no API/config/schema/runtime/architecture decisions changed. This Markdown note is both the internal UI proof and a plain agent-readable record. Existing public catalog/API docs already describe the behavior, so no public reference update is required for this scoped slice. Shared context/backlog/matrix/changelog and backend/MCP docs are deliberately left to the integrating task under the user's ownership restriction. Full-stack owner/editor/viewer, agent, reload/export and production acceptance remain in plan task 5; this commit claims only the UI slice.

