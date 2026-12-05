# MCP live scene tools

Release-candidate addition: `add_elements({sceneRef,requestId,expectedSequence,elements})` adds 1–100 complete native shapes, text and frames with `scene:write`. Read the authenticated `whiteboard://elements/<type>` schema resources and `whiteboard://elements/frame-child-example` before constructing elements. Obtain the decimal `expectedSequence` from `get_scene` (`scene:read`), submit one batch, then use the returned receipt and `createdIds`. The writer places newly added bound text after its containing shape even when the text comes first in the request. `type: "frame"` becomes a slide; `magicframe` does not. The writer preserves the existing visible slide order, even when the old saved order was absent or incomplete, before appending new frames. On `CONFLICT`, read again and submit a new request ID; if the outcome is uncertain, retry the exact prior arguments. The command limit is 1 MiB, IDs must be unique and absent from the scene, and images need existing authorized assets.

Status: collaboration v2 is deployed on VM100. The 2026-10-19 public HTTPS
release checklist records MCP authentication, discovery, read/write/export and
revoked-key denial passing for that baseline. Owner-supplied external-agent
acceptance and proposed new tools remain open.

## Personal agent quick start

The production frontend exposes Streamable HTTP at `/mcp`. Create a scoped
workspace key with the normal authenticated API, copy the one-time `key` field,
and configure it only in the agent's protected environment:

```sh
export WHITEBOARD_ORIGIN=https://whiteboard.dungxbuif.com
export WHITEBOARD_LOGIN_TOKEN='...'
export WORKSPACE_ID='...'
curl --fail -H "Authorization: Bearer $WHITEBOARD_LOGIN_TOKEN" \
  -H 'Content-Type: application/json' -X POST \
  "$WHITEBOARD_ORIGIN/api/v1/workspaces/$WORKSPACE_ID/agent-keys" \
  -d '{"scopes":["workspace:read","scene:read","scene:create","scene:write","scene:export"],"sceneIds":[]}'
```

Set the returned value as `WHITEBOARD_AGENT_KEY` and connect to
`$WHITEBOARD_ORIGIN/mcp`. Keys are workspace-scoped bearer credentials, are
stored server-side only as SHA-256 digests, and are shown once at creation.
Do not put a key in a URL, source file, prompt, or logs.

- Scopes are independent: `workspace:read`, `collection:read`, `collection:manage`, `folder:manage`, `comment:read`, `comment:write`, `scene:read`, `scene:create`, `scene:write`, `scene:move`, `scene:manage`, `scene:trash`, `scene:duplicate`, `scene:export`.
- Build from `src/` in order: `npm run build --workspace ./packages/collab-contracts`, `npm run build --workspace ./packages/diagram-kit`, then `npm run build --workspace ./mcp` (includes export renderer).
- Configure `WHITEBOARD_API_URL` for Go, `WHITEBOARD_PUBLIC_URL` for the public frontend/reverse-proxy serving `/w/...` and `/mcp/...`, `WHITEBOARD_AGENT_KEY`, and a unique absolute `MCP_AUDIT_PATH`. Both origins require HTTPS remotely (loopback HTTP is allowed), with no credentials, path, query or fragment. Scene/artifact links and remote exports use the public origin; it does not fall back to the API origin. Never give remote adapters internal service secrets.
- Discover with `list_diagram_types`, `get_diagram_template({preset})`, `validate_diagram({preset,data,instanceId,...})`. Catalog/schema resources provide structured inputs.
- The native-figure candidate adds `matrix-2x2`, `threshold`, `funnel`, and `causal-loop` to the catalog. Fetch each template's `whiteboard://diagrams/{id}/schema`; supply real numbers for threshold/funnel, signed links for causal loops, and exactly four cells for the matrix. Preview with `generate_diagram({...,dryRun:true})` before saving. See [figure examples](./diagram-catalog.md). These four presets are local candidates until the release gate passes.
- The editor's **Plan figure** assistant uses the same native compiler and the signed-in user's existing scene writer. It is not an MCP client and does not put an agent bearer key in the browser. The 48-tool MCP candidate adds folder management, comments, shared collection management and several scene dashboard actions; membership, sharing and settings still need separate agent contracts.
- `generate_diagram({sceneRef:{workspaceId,sceneId},preset,data,instanceId,requestId,expectedSequence,dryRun})` compiles native elements and submits one durable mutation, or returns a preview when dryRun is true.
- `patch_elements({sceneRef,patches:[{id,fields}],requestId,expectedSequence})` patches targeted fields. A patch that newly binds existing text ahead of its container fails atomically with `INVALID_UPDATE`; no content or sequence changes. Read `get_scene.content.elements` order before binding existing text and place the container earlier. The writer does not reorder existing elements on patch.
- `delete_elements({sceneRef,ids,requestId,expectedSequence})` writes tombstones.
- `get_scene_activity({sceneRef,cursor?,limit?})` returns at most50 metadata events.
- `move_scene({workspaceId,sceneId,folderId})` sets the scene folder; use `null` for workspace root. Requires `scene:move`, target membership and current edit access. Repeating the same destination is safe; audit and timestamps may advance.
- `rename_scene({workspaceId,sceneId,title})` sets a trimmed title of 1–200 characters. `set_scene_star({workspaceId,sceneId,isStarred})` sets the shared starred state. Both require the separately granted `scene:manage` scope, scene target membership and current edit access. Repeating the same value converges; audit and timestamps may advance. Responses include bounded scene metadata without canvas content.
- `list_trashed_scenes({workspaceId,cursor?,limit?})` pages at most 50 trashed scene metadata rows. `trash_scene({workspaceId,sceneId})` moves a scene to trash; `restore_scene({workspaceId,sceneId})` makes it active again. All three require `scene:trash`, key target membership and the key creator's current workspace owner role. Trash and restore are absolute-state operations: retrying the same tool leaves the scene in that state. They do not return canvas content, and hidden pending duplicates never appear. If a scene's parent folder remains trashed, restore follows the dashboard's existing folder behavior.
- `duplicate_scene({workspaceId,sceneId,requestId,title,folderId})` creates a same-workspace copy of the current durable scene. `requestId` is a UUID, title is 1–200 characters, and `folderId` is a UUID or explicit `null` for root. The key needs both `scene:duplicate` and `scene:export`, the source scene target, and current owner/edit authority; destination must exist in the same workspace. Exact retries return the same metadata `{id,workspaceId,folderId,title,contentVersion}`. Changed input with the same request ID returns `REQUEST_ID_REUSED`; `DUPLICATE_IN_PROGRESS` means retry the identical request later; after the two-minute pending lease expires, an exact retry cleans the abandoned hidden copy before restaging. `DUPLICATE_REPAIR_REQUIRED` means cleanup is uncertain; retry the identical input after two minutes. Repeated failure needs operator reconciliation. Local two-agent acceptance includes v2 image bytes copied through S3-compatible storage and two fresh browser loads. Stale-worker recovery and production acceptance remain.
- `check_layout({sceneRef,frameId?,maxIssues?})` diagnoses the current durable scene or one native frame with the pinned local Excalidraw CLI. It requires `scene:export`, does not write, and returns `{revision,issues,total,truncated}`. `maxIssues` defaults to 50 and caps at 100. Input is capped at 5,000 elements/25 MiB; images and nested frame selection return explicit unsupported errors. Layout checks can miss text overflow; use the returned revision when planning a fix.
- `get_workspace({workspaceId})` returns only the workspace ID and name. `get_workspace_policy({workspaceId})` returns current feature booleans plus workspace ID and decimal revision. Both need `workspace:read`, a workspace-wide key and the key creator's current owner role; scene-targeted keys are denied. They expose no SSO secrets or mutation ability.
- `list_collections({workspaceId,cursor?,limit?})` and `get_collection({workspaceId,collectionId})` read only workspace-visible collections under separate `collection:read`, enabled collections and the key creator's current owner role. Lists page at most 50; detail returns at most 100 active scenes, otherwise `PROJECTION_TOO_LARGE`. Private collections are never returned. Scene-targeted keys cannot carry this scope. These tools do not mutate collections.
- `create_collection`, `update_collection`, `delete_collection`, `add_scene_to_collection`, `remove_scene_from_collection`, and `reorder_collection_scenes` manage **shared** collections under separate `collection:manage`, an unrestricted workspace key, enabled collections and the key creator's current owner role. Each call needs a UUID `requestId`; all but create need the current decimal `expectedRevision`. Scene membership also needs `scene:read` for each active scene. Keep the exact request ID and arguments on uncertain retries; changed input returns `REQUEST_ID_REUSED`, competing revisions return `REVISION_CONFLICT`. Names trim to 1–100 characters; reorder accepts at most 500 scene IDs. Agents cannot manage private collections or change shared visibility to private. Delete removes the collection, leaving its scenes intact. The agent key is recorded in receipts, audit and events.
- `list_folders({workspaceId,cursor?,limit?})` returns at most 50 folder IDs, names, parent IDs and starred states per page. Requires `workspace:read` on a workspace-wide key; scene-targeted keys are denied.
- `create_folder({workspaceId,requestId,name,parentId})` creates a root folder with `parentId:null` or a child of an existing workspace folder. It requires `folder:manage`, a workspace-wide key and the key creator's current owner role. Name trims to 1–100 Unicode characters. Keep the same UUID `requestId` when retrying an uncertain response: the same input returns the original folder; a changed name or parent returns `REQUEST_ID_REUSED`. The folder, receipt and Go audit commit together. A revoked key cannot replay a receipt.
- `list_trashed_folders({workspaceId,cursor?,limit?})` pages at most 50 metadata rows with `restoreSupported`. `trash_folder({workspaceId,folderId})` and `restore_folder({workspaceId,folderId})` set absolute trash state under `folder:manage`, a workspace-wide key and the key creator's current owner role. For newly trashed trees, restore revives only folders and scenes deleted by that folder cascade; independently trashed scenes and later retrashes stay deleted. An old folder with `restoreSupported:false` cannot be restored by an agent because its cascade provenance was not recorded; use the signed-in human workflow for review. No scene content or folder path is returned.
- `rename_folder({workspaceId,folderId,name})` sets a trimmed folder name of 1–100 characters. `move_folder({workspaceId,folderId,parentId})` sets a parent UUID or `null` for root; cycles and excessive depth are rejected. `set_folder_star({workspaceId,folderId,isStarred})` sets the shared starred state. All three require separately granted `folder:manage` on a workspace-wide key and the key creator's current owner role. Repeating the same arguments converges without repeating a data mutation; each call is audited. Responses contain folder metadata only.
- Comment tools use scene-scoped `comment:read` (`list_comment_threads`, `get_comment_thread`) or `comment:write` (`create_comment_thread`, `reply_comment_thread`, `edit_comment_message`, `delete_comment_message`, `set_comment_thread_resolved`). Read/write are independent of `scene:read`/`scene:write` and each other. Write requires the key creator's current owner/editor scene access and enabled workspace comments. Agents can edit/delete only their own messages, cannot subscribe or moderate another author, and appear as “Agent” in the discussion. Creation/reply use a UUID `requestId`; edit/delete/resolve also require the current decimal `expectedRevision`. Retry identical arguments with the same request ID after uncertainty; changed payload gives `REQUEST_ID_REUSED`, stale revision gives `REVISION_CONFLICT`. Thread lists return metadata only; use `get_comment_thread` for messages. Both page limits cap at 50, a message body at 4000 Unicode characters, and a projected response at 240 KiB. Reduce `limit` after `PROJECTION_TOO_LARGE`. No canvas content is returned.
- `search_scenes({workspaceId,query,cursor?,limit?})` searches scene titles case-insensitively as literal text (1–100 characters). It returns at most 50 metadata rows per page, excludes trash, and honors scene-targeted keys. `%` and `_` are ordinary query characters. Requires `scene:read`; use `get_scene` separately for content.
- `get_scene({workspaceId,sceneId})` returns current durable `sequence`, content and document identity; maximum500 elements/256KiB.
- `expectedSequence` is a decimal string, not contentVersion. New empty scenes start at `"0"`. A write-only key can write with a supplied sequence; it cannot read content/activity.
- Successful scene-content writes return `{receipt:{requestId,sequence,stateVector},sceneUrl,createdIds,warnings}`. Keep identical request IDs and bytes on uncertain retries. Metadata and trash operations instead return their absolute state. Conflict requires a fresh read and deliberate new request; never blindly replace a whole scene.
- Dry-run compiles without changing revision. No permission/key/share-management tools are exposed.

Read the human agent guide for setup, scopes, audit retention and failure
handling. Real MCP → Go → Node → PostgreSQL integration, live socket
convergence, restart, native browser IDs, rendered export and revoked downloads
pass locally. The 2026-10-19 public HTTPS release checklist also records native
MCP write/export passing on VM100; the owner-supplied agent and future tools
need separate acceptance.

## Export a scene

Call `compile_mermaid({"source":"flowchart LR\nA[Start] --> B[Finish]"})` for editable native elements without saving. The supported flowchart/sequence subset is documented in [the diagram catalog](./diagram-catalog.md). Other syntax returns `UNSUPPORTED_NATIVE_DIAGRAM` with a typed preset alternative.

Call `export_scene({"sceneRef":{"workspaceId":"<workspace UUID>","sceneId":"<scene UUID>"},"format":"png"})` for `png`, `svg` or editable `json`. The key needs `scene:export` for that scene; read access alone is insufficient. The response includes an absolute `url`, `id`, `mimeType`, `expiresAt` and a decimal-string `revision` for the exported durable snapshot.

Download the returned URL with the same key:

```sh
curl --fail --header "Authorization: Bearer $WHITEBOARD_AGENT_KEY" "$EXPORT_URL" --output scene.png
```

Do not share the bearer key. A URL without authentication will not download the file. Downloads expire within five minutes and immediately respect key, membership, target or export-scope revocation. Temporary exports disappear when the adapter restarts; create another export if needed. Use `.excalidraw` for JSON and `.svg` for SVG downloads.

Stdio forwards exports to authenticated `POST /mcp/exports` at `WHITEBOARD_PUBLIC_URL`; the HTTP service returns its temporary download URL. When Go is served through the frontend reverse proxy, set both URL variables to that public origin; otherwise keep the separately configured trusted HTTPS API origin. HTTP deployment may set `WHITEBOARD_API_URL` to private Go, but must set `WHITEBOARD_PUBLIC_URL` to the frontend origin serving scene and `/mcp` routes. No internal service secrets are required by clients.

Rendering is bounded to 10 seconds, 50,000 input characters, 500 nodes/1,000 edges, 4,096 pixels per axis and 20 MiB per artifact. PNG/JPEG/GIF/WebP assets are embedded after authorization; unsupported legacy SVG/AVIF, missing images or excessive dimensions fail explicitly. Shrink the scene or split a large diagram before retrying a limit error. A busy renderer asks you to retry after the active job. Generated elements always remain native; raster output is only the explicitly requested PNG export.

Render timeouts terminate the job's browser and worker. The adapter removes temporary browser files before admitting another job. If cleanup itself fails, that renderer remains unavailable until the service operator restarts it; do not keep retrying a cleanup failure.
