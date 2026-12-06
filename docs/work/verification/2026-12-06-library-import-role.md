# Workspace library Import role — local proof

The existing Go library import/publish API permits workspace owners and rejects editors. Before the correction, both canvas and dashboard passed owner **or editor** as `LibraryPanel.canManage`, so editors saw an Import control that always failed. [Design](../bugs/WB-LIBRARY-IMPORT-ROLE/DETAIL_DESIGN.md) and [ownership audit](2026-12-05-library-parity.md) record the decision.

`LibraryPanel` now takes an explicit `canImport` prop. Both call sites pass owner only. The panel still shows list, export and Insert to editors; backend authority was not changed. No API, schema, runtime or MCP contract changed.

The real browser test was red before the fix because an editor saw Import in the canvas. After the fix, it passes for an owner and editor on separate browser contexts: owner sees Import in canvas and dashboard; editor sees no Import in either place, sees Insert, and successfully inserts the published item through the real writer (scene sequence advances to 1). The existing API case confirms editor Import returns 403. Together `enterprise-libraries.spec.ts` passed 2/2 against disposable loopback PostgreSQL 16. Frontend unit tests passed 249/249 and the production build passed.

Public human and agent-readable library docs now distinguish owner import from editor insertion. [Backlog](../BACKLOG.md), [validation matrix](../VALIDATION_MATRIX.md), [context](../../CONTEXT.md) and [changelog](../../releases/CHANGELOG.md) are reconciled. Production-origin owner/editor canary remains open; no release was made.
