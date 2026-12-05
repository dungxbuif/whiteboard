# Library ownership and Excalidraw+ parity audit — 2026-12-05

Owner scope: functional parity with the current Excalidraw+ paid feature set and a clean Whiteboard backlog. The [official pricing comparison](https://plus.excalidraw.com/pricing) distinguishes a browser-stored free personal library from a server-saved Plus personal library; it labels workspace libraries as “soon.” This audit is read-only source inspection, not an implementation or production test.

## Whiteboard behavior evidenced in source

| Question | Evidence | Finding |
| --- | --- | --- |
| Is there a server-saved, user-private library? | `src/backend/internal/domain/library.go`, `usecase/library_ucase.go`, `repository/postgres/library_repo.go` | No personal scope was found. Every item has `workspace_id`; list filters only by workspace, and read/export/insert require enabled workspace-library policy and membership. `owner_id` limits who may publish a revision, but does not make the item private. A private scene collection is a different model. |
| Is the native Excalidraw personal library synced? | `src/frontend/src/components/library/native-library-bridge.ts`, `components/whiteboard/excalidraw-wrapper.tsx` | `onPersonalLibraryChange` is a no-op, `updateWorkspaceLibrary` has no production call site, and the embedded editor is not given a library sync callback. The managed workspace panel is separate from the native editor library. Browser-local SDK behavior was not verified, so no claim is made about local persistence. |
| Can a non-owner publish a workspace item? | `LibraryService.store()` calls `authorize(..., owner=true)`; `docs/user/libraries.md` says owners import. The canvas passes `canManage={workspaceRole === 'owner' || workspaceRole === 'editor'}` to `LibraryPanel`. | UI shows Import to editors, but the API denies their publish/import request. This is a verified frontend/backend authorization mismatch. Export and insertion remain distinct operations. |
| Can large library catalogs be browsed completely? | `LibraryService.List` accepts at most 50, repository uses `LIMIT`, `libraryClient.list` always requests 50, `LibraryPanel` stores only that page. | The panel has search but no cursor/load-more path; a result set beyond the first 50 cannot be traversed by browsing. No production-scale behavior was measured. |

## Delivery implications

1. Treat **personal server-saved library** as a separate account-scoped data model and authorization contract. Do not reinterpret `owner_id` on workspace items as privacy; that would risk exposing an owner's personal assets to members. The [draft design](../tickets/WB-PLUS-PERSONAL-LIBRARY/DETAIL_DESIGN.md) specifies identity, import/export, image asset ownership and cross-workspace use; deletion retention and Rule 6 review remain open.
2. Correct the editor Import affordance to match the approved workspace publish role, with a frontend test against an editor role and backend denial proof. This changes user-visible behavior and needs repository Rule 6 review even though the code change is small.
3. Design pagination or bounded search for catalogs above 50 only after deciding expected scale and access ordering. The paid comparison currently calls enhanced search “soon,” so this is a Whiteboard usability gap, not a claim that current Plus already ships it.
4. Validate native editor library import/reopen across two devices before claiming Plus personal-library parity. A local browser cache is insufficient proof of server persistence.

No product code, public API, schema, runtime configuration or user-facing documentation changed in this audit. The current [human library guide](../../user/libraries.md) correctly describes workspace libraries and must not be relabeled as a personal library.
