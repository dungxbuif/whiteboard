---
artifact_type: detail_design
id: WB-EXCALIDRAW-CATALOG
status: in_progress
owner: ai
updated: 2026-12-06
approval: owner_autonomous_design_2026-12-05
---

# Official Excalidraw library catalog in Whiteboard

## Intent and existing boundary

The owner wants useful open-source Excalidraw integrations to work natively in Whiteboard and wants agents to control the whole app. The official [public library catalog](https://github.com/excalidraw/excalidraw-libraries) publishes `libraries.json` and `.excalidrawlib` files. Whiteboard already imports a local version-2 file through a signed-in owner, persists workspace library revisions, and lets an editor insert an item into a scene. It has no catalog browser, catalog install or agent library tools. Import/publish have no durable request receipt; scene insertion has one. Go import validation and diagram-kit insertion validation differ, so an import can persist content that later cannot insert. See the [ecosystem inventory](../../verification/2026-12-04-excalidraw-integration-inventory.md), [plugin gap audit](../../verification/2026-12-06-plugin-integration-gap-audit.md) and [app-wide control audit](../../verification/2026-12-06-app-wide-mcp-gap-audit.md).

The intended end state is a catalog-backed workspace library workflow: browse entries and compatibility, install a reviewed item with source attribution, insert it in an authorized scene, and offer the same durable operations to scoped MCP agents. Unsupported items must remain visible with a reason. This is an integration of public library files, not installation of an arbitrary plugin runtime or a second scene writer. Catalog import does not establish live synchronization with the upstream repository.

## Source and compatibility decision

Pin catalog revision `297a349eaff859e678f78d4dbc8e68df5fce42e5` for the first accepted set. Its [catalog index](https://github.com/excalidraw/excalidraw-libraries/blob/297a349eaff859e678f78d4dbc8e68df5fce42e5/libraries.json), [license](https://github.com/excalidraw/excalidraw-libraries/blob/297a349eaff859e678f78d4dbc8e68df5fce42e5/LICENSE), source path, author, original byte hash and adapter version must travel with an installed revision. The upstream repository license is MIT; retain attribution and notice, without inferring trademark rights. Never accept a caller-provided source URL or trust a `.excalidrawlib` file's `source` field as the download URL.

Use the pinned [Network elements library](https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/297a349eaff859e678f78d4dbc8e68df5fce42e5/libraries/samu_x86/network-elements.excalidrawlib) (SHA-256 `281841505e2701957644385e04b481668b2c82a87e882dfb6645ce359a09d22f`) as the first real package. It has five version-2 items. A local strict-validator probe found `Switch`, `Firewall` and `Router` can normalize without losing supported geometry; `Edge` has an out-of-range binding focus and stale references, while `Load Balancer` has stale bound-element references. Present those two as unsupported. Do not drop them silently from a whole-pack import. Historical version-1 files such as Stars also require a separate adapter and are not accepted as version 2. Image-backed packages need a separate asset-ingestion contract.

Build a bounded adapter in `diagram-kit` for one selected version-2 item. It may supply only known legacy defaults (`roundness`, `index`, `frameId`, `link`, `locked`), remove obsolete `strokeSharpness`, and convert `boundElementIds` to typed `boundElements` **only** when every referenced element is present and its type is supported. Preserve the original element/group/binding IDs until the existing insertion remapper allocates new ones. Reject unknown fields, unsupported types, dangling references, invalid binding geometry, image/file references without verified assets, excessive bytes/items and any output failing `validateLibrary` plus strict scene validation. Return a typed unsupported reason; never coerce a binding value merely to pass validation.

For the first shipped candidate, bundle only reviewed source bytes and a generated normalized result for supported item IDs, tied to the pinned SHA in a manifest. That makes install deterministic and avoids runtime GitHub availability or arbitrary network fetches. The adapter and manifest generator must be tested against the original pinned source, and the generated output hash checked at build/test time. Catalog expansion can add reviewed entries through this path; it is not claimed that all 232 catalog entries or third-party plugins are compatible. Direct live catalog browsing and unreviewed remote install require a separate fetch/provenance/availability design.

Adapter v1 selects one item by its original ID after checking the whole source's serializability, 25 MiB byte limit, version and 500-item limit. An unsupported sibling does not block the selected item. It returns `NativeLibrary` or throws `OfficialLibraryError` with a stable code and selected item/element context. Legacy `strokeSharpness=sharp` maps to `roundness=null`; `round` maps to `{type:2}` on line/arrow and legacy `{type:1}` on rectangle. Only absent `index`, `frameId`, `roundness`, `link`, `locked` get `null`, `null`, `null`, `null`, `false`, respectively; a native `roundness` wins if present. `boundElementIds` becomes typed `boundElements` only for present arrow/text targets with reciprocal binding in both directions; if both legacy and native binding fields are present, reject. Missing `boundElementIds` maps to `boundElements=null`. All other fields retain their original values and strict validation remains final authority.

The source catalog metadata lists all five original item IDs and compatibility reasons. The install manifest contains only the three supported normalized artifacts. A reproducible generator serializes normalized JSON with compact `JSON.stringify` and a trailing newline, records source/output SHA-256 and adapter version, and checks the committed artifacts byte-for-byte. Go reads those generated artifacts in Task 2. This catalog slice does not complete native agent library revision reads, arbitrary native import, export or publication; those remain tracked in the app-wide MCP gap audit.

## Authority, persistence and agent control

Add a read-only catalog endpoint/resource returning bounded entry/item metadata, compatibility status, author, source revision and notice link. The owner-facing workspace library panel can show the reviewed catalog and install supported items; an editor can insert the installed item but cannot install. Catalog writes use a new workspace-wide `library:manage` agent scope, current key creator owner role and enabled library policy; scene-targeted keys are denied. `library:read` is independent for workspace library list/revision reads. Insertion into a scene needs a separate `library:insert` scope plus current scene edit/target authority and an exact scene sequence. These scopes must not imply `scene:write`, raw asset access or user impersonation. Preserve the actual agent principal in receipts, activity and Go/adapter audit. The existing signed collaboration writer remains the sole scene content writer.

Implement `install_catalog_library_item` with `{workspaceId,catalogId,nativeItemId,requestId}` selected from the pinned manifest; no arbitrary JSON or URL. An install creates one native library item/revision and a provenance row atomically. A receipt binds principal, workspace, request ID, catalog/item IDs, source hash and normalized output hash; exact retry returns the original IDs, changed payload fails, and revoked/demoted/policy-disabled replay is denied before reading the receipt. A conflicting same-name install has an explicit error rather than an implicit overwrite. The human catalog button uses the same core without forging an agent identity. `list_catalog_library_items` is read-only and paged; `list_workspace_libraries` and `insert_workspace_library_item` complete the agent workflow. The latter reuses existing library staging and collaboration receipts, with agent-specific capability and Node principal guards. This requires migration(s) for scope/audit/receipt/provenance; down migrations refuse while data or audit would be lost.

Avoid routing a catalog URL through the human file-import handler: it loses pinned provenance and has no retry receipt. Avoid copying a public library's PNG preview as editable elements. Avoid exposing a generic fetch/import tool that turns an agent key into an arbitrary URL fetcher. No new authentication architecture or ADR is needed if these methods preserve the native MCP/Go/collab boundary; record an ADR if review requires a different ownership model.

## Risks and acceptance

### Adapter checkpoint (2026-12-06)

Backend checkpoint: authenticated catalog metadata and owner-only install routes now consume the embedded generated artifacts. Migration 65 stores provenance, principal-bound request receipts and audit in the same transaction as the native library revision; guarded down refuses rows. Focused PostgreSQL tests cover exact replay, changed request, duplicate name, concurrent install, disabled/demoted/foreign authority, unsupported item and audit rollback. Full `go test ./... -count=1` and `go vet ./...` passed against disposable PostgreSQL; independent read-only review reported no P1/P2 issue. This is a feature-branch API candidate. Agent authority/MCP, catalog UI, browser insertion proof and production acceptance remain open.

The bundled pinned Network elements source and upstream MIT notice are in `src/packages/diagram-kit/fixtures/official-catalog/`. Adapter v1 converts Switch, Firewall and Router to native v2 JSON while retaining original element/group IDs and Router's reciprocal arrow binding. Independent review found and corrected legacy rectangle roundness (`type:1`) and reverse arrow-binding validation; the generated hashes were refreshed. Edge reports `INVALID_BINDING` (out-of-range focus; also stale references); Load Balancer reports `DANGLING_REFERENCE`. Image elements, unverified files, version 1, malformed items and unsupported top-level fields fail with typed errors. `npm run catalog:generate` writes three normalized artifacts and a five-item metadata manifest; `npm run catalog:check` compares each committed byte against deterministic regeneration. Source hash is verified first. The focused suite passed 9/9 after review; the full diagram-kit suite passed 129/129 and the TypeScript build/hash check passed. This is an adapter checkpoint only: no catalog install, UI, agent tool or production deployment exists yet.

The main risks are library schema drift, missing binding targets, file/asset references, duplicate or partial installs, and agent authority changing between receipt replay and use. A source file can pass Go's current loose validator and fail the TypeScript writer; catalog candidates must pass both before persistence. The panel's existing dashboard insertion uses sequence `0` for a selected scene and may conflict after edits. Add an authenticated, scene-edit-authorized `GET /workspaces/{id}/scenes/{sceneId}/library-sequence` returning only the current durable collab sequence, read immediately before a dashboard insert. The existing insert endpoint remains the exact sequence fence, so an intervening edit yields a conflict rather than an implicit retry. Verify a previously edited scene and a concurrent edit.

Three fixtures: (1) the pinned native `Router` item with group and binding, owner install → editor insert → two independent agents/observers → fresh browser reload → JSON/PNG export, verifying new IDs, group and reciprocal binding; (2) a project-authored image-backed wrapper referencing the pinned preview, rejected with no library/asset/scene write until asset ingestion is designed; (3) a malformed valid-plus-unsupported item, rejected atomically. Also test `Edge` and `Load Balancer` report unsupported reasons. Negative authority: editor install, viewer insert, foreign workspace, scene-target key, revoked/demoted key, disabled policy, changed-payload retry, stale sequence and concurrent install. Check Go and MCP audit, stored provenance/hash and exact retry. Run full Go, diagram-kit, collab, MCP and frontend tests plus two fresh-browser proof. Production canary and owner-supplied external agent remain separate.

Update human catalog/agent docs, served Markdown and `llms.txt`, architecture, operations, backlog, validation matrix, changelog and context after implementation. Public docs must distinguish compatible native catalog items, image limitations, and local candidate versus production release. Release only through owner-created `prod-<semver>` on app main and the protected homelab-ops pipeline.

### MCP-only adapter checkpoint (2026-12-06)

The isolated adapter slice adds catalog list/install and workspace library list
through agent-only routes, with strict bounded inputs and library scope audit
labels. [Implementation, verification and integration limits](../../verification/2026-12-06-mcp-catalog-slice.md).
This checkpoint does not establish new Go route authority, real catalog replay,
UI/served docs parity, scene insertion or production acceptance.

### Integrated local checkpoint (2026-12-06)

Go now checks current workspace-wide `library:read` or `library:manage`, owner
membership and enabled policy for the three agent catalog routes. Migration 66
admits their audit tool names; a successful install, revision, provenance,
receipt and success audit share one transaction. Disposable PostgreSQL tests
cover exact and changed replay, cross-key conflict, revocation, owner demotion,
policy disable and forced audit rollback. Two independent MCP keys passed a
real-stack catalog install/read/replay/revocation/audit browser fixture. The
dashboard fetches current scene sequence before insertion; an edited-scene
owner/editor browser fixture passed. The MCP suite passed 174/174, full Go
suite passed, and the frontend unit suite/build passed. These are local
feature-branch proofs. Agent scene insertion, group/binding export proof,
negative asset fixtures, whole-branch review and production release remain.

### Agent scene insertion checkpoint (2026-12-06)

The feature branch now has a fourth library MCP tool,
`insert_workspace_library_item`, with independent scene-targetable
`library:insert`. Go checks the active key, its creator's current owner role,
workspace library policy and scene edit/target access; `scene:write` alone does
not grant insertion. Go signs a short-lived mutation decision and uses the
existing library staging and Node collaboration writer. Node accepts agent
decisions only for this named action and persists the agent principal in the
receipt. A real-stack MCP→Go→Node→PostgreSQL case passed insert, exact replay,
stale sequence conflict, revocation, and a wrong-scope denial. The first
attempt exposed missing agent edit mapping and grant expiry; the stack test
confirmed both fixes. This is local proof, not production acceptance. Image
pin authority, two-agent concurrent insertion and group/binding export remain
to be exercised in Task 5.

Independent review found a grant-to-write gap: owner membership and the
library policy can change after initial route authorization while asset staging
runs. Grant issuance must recheck both under the workspace lock, and the Node
writer must check enabled policy and current key/owner/target state inside its
write transaction before reading a replay receipt. A denied write must leave
scene sequence and receipt unchanged; test a policy toggle and owner demotion
between authorization and write. The Go scope repository now checks current
owner and policy within the capability's workspace lock, and Node checks
library policy plus active key/owner/target inside the append transaction
before any receipt lookup. A focused Node regression exercises disabled
policy, demoted owner and revoked key after an otherwise valid signed grant.
The real-stack insertion case now uses one MCP agent to insert Router and a
second scoped agent to export JSON. It confirms five fresh IDs, one shared
group, an arrow binding to the remapped ellipse, and the reciprocal bound
element after the durable write. A PNG export from the second agent returned
the PNG signature, and a fresh editor browser loaded all five element IDs.
A separate two-agent MCP case starts both insertions at
sequence 0: exactly one persists, the other conflicts, and a new request at
sequence 1 persists as sequence 2 with two distinct agent principals.

Independent whole-slice review found an uncertain dashboard retry gap: after
an insertion commits and its response is lost, the dashboard reads the new
scene sequence on the next click, while the client keys pending request IDs by
that sequence. It can therefore create an overlapping second copy. Keep one
pending insertion identity per workspace/scene/item/revision/native item and
retain its original sequence until a response or a definitive server error.
The UI may read a fresh sequence before calling the client, but the pending
retry must send its original request ID and sequence together. A successful
receipt clears the identity so a deliberate later click inserts a new copy.
Verify response-loss replay and a 409 conflict followed by a new attempt.

The test-only human/agent overlap case passed in the disposable real stack:
both browser principals retained the editor rectangle and all five Router
elements; the agent receipt remained attributed to its key. The full library
real-stack file passed 6/6 before the dashboard retry fix. A focused browser
case then intercepted the first successful server response and aborted its
delivery to the dashboard. The second click sent the same request ID and the
original sequence; the scene stayed at sequence 1 with one insertion receipt.
The frontend unit suite passed 279/279 and production build passed after the
fix. Diagram-kit passed 130/130 with explicit image-backed and malformed item
codes; the pinned catalog still does not contain an installable image item.

### Human and agent overlap acceptance

Open the same scene in two independently authenticated browser contexts. Start
an editor's native rectangle draw and a scoped MCP library insertion from the
same durable sequence without serializing them in the test. If the agent
receives a sequence conflict, read the current durable sequence and retry with
a new request ID. Wait for both browsers to converge, then verify the editor's
rectangle and all inserted Router IDs are present, the collaboration receipts
name the correct actors, and no partial Router group was written by a failed
attempt. This tests the existing exact-sequence contract rather than adding an
implicit server retry or a new scene writer.
