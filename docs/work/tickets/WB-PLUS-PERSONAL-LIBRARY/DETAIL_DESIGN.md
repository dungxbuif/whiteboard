---
artifact_type: detail_design
id: WB-PLUS-PERSONAL-LIBRARY
status: draft
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Server-saved private library for one user

## Intent and evidence

The owner requested functional parity with current Excalidraw+ paid capabilities. Its [official comparison](https://plus.excalidraw.com/pricing) distinguishes a browser-stored personal library from a server-saved Plus personal library. The [Whiteboard library audit](../../verification/2026-12-05-library-parity.md) finds only workspace-scoped, member-visible library rows; `owner_id` controls revision publication, not privacy. The native bridge is unwired. This design traces to [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), [current library model](../../../architecture/ARCHITECTURE.md), [human library guide](../../../user/libraries.md) and the agent-readable [user docs index](../../../../src/frontend/public/llms.txt).

The proposed feature is **My library**, persisted under the authenticated user account and available in every workspace the user may edit. A separate **Workspace libraries** catalog retains its current visibility and owner-publish rules. This adds API, schema, authorization, asset and UI contracts; repository `AGENTS.md` Rule 6 requires design approval before implementation.

## Ownership and privacy decision

Use separate account-scoped tables and API paths instead of making `workspace_id` nullable in the existing `library_items` family. Existing workspace revisions, uniqueness constraints, immutable triggers and scene-asset pins remain intact. A personal item/revision belongs to exactly one `user_id`; list/get/export/publish/delete require that authenticated user. Agent workspace keys, public guest sessions and other workspace members cannot read or mutate a personal library, even if they can edit a scene into which its content was inserted. Insertion copies native elements and approved image bytes into the destination scene, producing fresh IDs and assets; it does not expose the source library or its storage grant.

`My library` survives a user leaving a workspace. Its image objects therefore must not be long-lived references to `scene_assets` from a workspace. Stage validated raster bytes into a private account-scoped object namespace with independent ownership, checksum, size cap, retention and garbage collection. Reuse the existing `.excalidrawlib` element and binding validator where safe, but validate embedded image bytes and links at the personal import boundary. Never persist an expiring signed URL or a source scene credential in library content.

## User behavior and API

- The canvas library panel has separate **My library** and **Workspace libraries** tabs. A signed-in user can import, rename/publish, export, search and delete their own personal items. Workspace operations retain current role checks. The native editor library must load personal items for the signed-in user and persist personal changes through the account API with revision fencing; switching accounts clears the prior account view. The server remains authoritative across devices. A failed sync leaves a visible local recovery/export path rather than silently discarding edits.
- Account API: list with stable cursor and bounded limit, create/import, get immutable revision, publish with expected revision/request ID, export, and soft-delete/restore or explicit permanent-delete policy. All responses expose scope `personal`; no workspace ID is required. Reuse `LibraryInsertResult` semantics for insertion into an authorized workspace scene, but require current scene edit access plus personal item ownership and a fresh expected scene sequence. A destination workspace policy may disable workspace publishing without disabling a user's personal export; insertion still follows scene edit and asset policy.
- Names may repeat across users but must be unique within one user's active personal catalog. A revision remains immutable; delete does not silently remove already inserted scene content. Preserve current 25-MiB/item and 500-item/import limits initially, subject to benchmark. Reject or provide a clear capacity error for excessive images or browser memory use.
- Migration must be additive and reversible without rewriting existing workspace library rows. Backup/restore must include private object bytes and database metadata together. An account deletion/export workflow must include these personal assets; retention and purge behavior must be explicit before deployment.

## Alternatives and tradeoffs

Reusing `library_items.owner_id` as a privacy flag would conflict with current workspace-only list/read queries and scene-asset pins, making accidental member exposure likely. Client-only IndexedDB is simpler but does not meet server persistence or two-device acceptance. Separate account tables and object ownership create more migration work, but make authorization and restore boundaries explicit.

## Verification and docs

1. Database migration/restore tests: account owner isolation, duplicate names across users, immutable revisions, asset/object checksum, soft-delete/recovery and account purge. Prove workspace item queries cannot return personal rows and vice versa.
2. API/security tests: user A cannot list/export/insert user B's item; workspace agent key and public guest cannot access either user's catalog; revoked workspace membership does not block A's personal export; scene insertion still requires current target edit permission. Test cross-workspace image insertion, pinned source deletion and object cleanup.
3. Browser acceptance on disposable real stack: user imports a native item with and without an image on device A, signs in on device B, finds it in My library, inserts into two workspaces with fresh element IDs, publishes a new revision, sees a conflict on stale revision, exports exact bytes and switches accounts without seeing A's items. Test offline local edit/recovery and large-list cursor/search. Verify no personal asset URL leaks into scene JSON or audit.
4. Reconcile human library guide, agent-readable Markdown/index, API schema/catalog, operations backup/restore, architecture, backlog, validation matrix, context and changelog after implementation. Public docs should explain clearly that insertion copies content into a scene while My library remains private. Production-origin two-device proof is a release gate.

## Decisions requested

Approve the account-global scope, separate private tables/object namespace, and the rule that personal export remains available after loss of a workspace membership. Decide retention for deleted items and account deletion before code, because those choices determine schema and object lifecycle. This design does not authorize the separate editor Import-role correction; that UI/backend mismatch has its own backlog item.
