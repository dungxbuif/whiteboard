# Workspace library Import role correction

Status: in_review. Source: [library ownership audit](../../verification/2026-12-05-library-parity.md), [backlog](../../BACKLOG.md) and [local proof](../../verification/2026-12-06-library-import-role.md).

## Intended behavior and decision

Workspace owners can import a native `.excalidrawlib` into the shared workspace catalog. Editors can browse, export and insert existing items into scenes they may edit, but do not see Import because the existing Go library publish/import path requires owner authority. The same `LibraryPanel` appears in both canvas and dashboard; both call sites must pass owner-only import capability. Its `canManage` prop currently gates only Import, so this change does not alter insertion or export. Keep backend authorization unchanged.

Affected flow: frontend `LibraryPanel` props and the canvas/dashboard call sites. No API, database, runtime or agent key change. Public library guide should state the editor browse/insert versus owner import behavior. AI-readable docs index should link that guide; no new MCP tool is created.

## Verification

Add a panel regression test that an editor-like `canManage=false` render has no Import input while Insert remains available and callable. Add a role-level canvas/dashboard assertion if practical. Run focused frontend tests and build; inspect existing Go denial test for editor import. Reconcile [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), [library audit](../../verification/2026-12-05-library-parity.md), public guide, context and changelog. Production-origin owner/editor canary remains a release gate under the protected tag contract.
