# Agent access

Owners can create a workspace-bound bearer key with selected scopes and optional scene targets. Copy the key once; only its SHA-256 digest is stored. Revoking a key or removing/deactivating its owner prevents subsequent requests. Agents can manage scene-wide share links only with `scene:share`; workspace member changes require separate workspace-wide `workspace:members:manage`; scene member overrides require `scene:permissions:manage`. Keys cannot change other agent keys.

## Personal agent quick start

The public frontend proxies Streamable HTTP at `/mcp`; no separate MCP host or
account-wide credential is required. Create a key for your own default
workspace with the normal signed-in session, then give only the one-time `key`
value to the agent runtime:

```sh
export WHITEBOARD_ORIGIN=https://whiteboard.dungxbuif.com
export WHITEBOARD_LOGIN_TOKEN='...keep this in your password manager...'
export WORKSPACE_ID='...your personal workspace UUID...'

curl --fail --silent --show-error -X POST \
  -H "Authorization: Bearer $WHITEBOARD_LOGIN_TOKEN" \
  -H 'Content-Type: application/json' \
  "$WHITEBOARD_ORIGIN/api/v1/workspaces/$WORKSPACE_ID/agent-keys" \
  -d '{"scopes":["workspace:read","scene:read","scene:create","scene:write","scene:export"],"sceneIds":[]}'
```

The response contains `key` exactly once. Store it as `WHITEBOARD_AGENT_KEY`
in the agent's protected environment and use
`https://whiteboard.dungxbuif.com/mcp` as its Streamable HTTP URL. The key is
limited to that workspace and its selected scopes; it is not a login token and
must never be placed in a URL, source file, prompt, or chat transcript.

Scopes are `workspace:read`, `workspace:settings:manage`, `workspace:members:manage`, `workspace:invites:manage`, `collection:read`, `collection:manage`, `folder:manage`, `comment:read`, `comment:write`, `activity:read`, `scene:read`, `version:read`, `version:manage`, `version:restore`, `scene:create`, `scene:write`, `scene:move`, `scene:manage`, `scene:trash`, `scene:duplicate`, `scene:export`, `scene:share`, `scene:permissions:manage`, `library:read`, `library:manage`, and `library:insert`. Tools require their named scope independently; write does not imply read, create or share. A scene-targeted key can read feature activity for its selected scenes, checkpoint metadata, JSON and verified ready image assets, create or edit checkpoint metadata, or restore a checkpoint when the corresponding independent scope was granted. It cannot read workspace-wide activity, change workspace settings, create arbitrary scenes, read or manage collections, manage folders or manage workspace members/invitations. Current owner permissions also apply.

In the signed-in app, an owner can open **Workspace settings → Agent keys**, choose these scopes and copy the new key once. The current feature-branch page includes collection read/manage, folder manage, workspace settings, member and invitation management, scene duplicate, library read/manage/insert and feature activity read. Selecting specific scenes disables workspace-wide settings/member/invitation/collection/folder/library-read/library-manage scopes and scene creation; `activity:read` remains available for that scene's feed. To use `duplicate_scene`, select both **Copy scenes** and **Export scenes**; the page prevents issuing a duplicate-only key. This UI update is locally verified and awaits the normal production release.

MCP exposes workspace, shared collection, folder and scene discovery, owner-scoped folder create/rename/move/star/trash/restore, scene creation and placement, native drawing, activity, export and `check_layout` diagnostics. Lists return at most 50 results and a cursor, without global totals. `get_scene` projection returns at most 500 elements and 256 KiB. On larger scenes, use `search_scene_content` with a text, type or frame locator; it returns matched native elements without image bytes. The separately authorized layout projection accepts up to 5,000 elements/25 MiB and never returns full scene content to the agent. Oversized projections fail instead of being truncated.

### Current tool catalog

MCP discovery exposes **87 tools in this local release candidate**. This table is an agent-readable inventory. MCP tool discovery supplies their JSON input schemas; diagram, chart, table, native element and format-guide resources are also available through authenticated MCP. Every tool call needs an authenticated MCP connection, including calls with no scene scope.

| Tool | Required key scope | Purpose |
| --- | --- | --- |
| `list_workspaces` | `workspace:read` | Discover workspaces allowed by the key. |
| `get_workspace` | `workspace:read` | Read workspace ID and name with a workspace-wide key whose creator remains owner. |
| `get_workspace_policy` | `workspace:read` | Read current feature booleans and decimal revision with the same authority; no provider credentials. |
| `rename_workspace` | `workspace:settings:manage` | Set the workspace name to 3–100 Unicode characters; repeat converges. |
| `update_workspace_policy` | `workspace:settings:manage` | Patch one or more feature booleans using a UUID request ID and the current decimal revision. Exact retry returns the original result; stale revision conflicts. |
| `list_workspace_members` | `workspace:read` | Page up to 50 member IDs, roles and join times. Requires a workspace-wide key whose creator remains owner; no email or identity provider details. |
| `set_member_role` | `workspace:members:manage` | Set an existing member's role to editor or viewer. Current owner and a workspace-wide key required; owner/self cannot be changed. |
| `remove_member` | `workspace:members:manage` | Remove an existing non-owner member. A second removal reports not found; list the roster after an uncertain response. |
| `list_invites` | `workspace:invites:manage` | Page up to 50 pending invitation records with email, role and expiry, without the secret URL or token hash. |
| `create_email_invite` | `workspace:invites:manage` | Create an editor/viewer invitation for an email. Returns its single-use URL once; no email is sent and creation is not retry-safe. |
| `revoke_invite` | `workspace:invites:manage` | Revoke a pending invitation by ID; a second revoke reports not found. |
| `list_scene_overrides` | `scene:permissions:manage` | Page at most 50 explicit member scene overrides by UUID and role; inherited roles and emails are omitted. |
| `set_scene_override` | `scene:permissions:manage` | Set one current member's scene role to `editor` or `viewer`, or clear it with `null` to inherit; owner is protected. |
| `list_catalog_library_items` | `library:read` | Page pinned catalog metadata, compatibility and provenance with offset/limit. Workspace-wide key, current owner and enabled libraries required. |
| `install_catalog_library_item` | `library:manage` | Install one reviewed item by catalog/native item IDs and durable UUID requestId; no caller URL/content. Same authority as catalog list. |
| `list_workspace_libraries` | `library:read` | List metadata only with optional literal q and limit; same workspace authority. |
| `insert_workspace_library_item` | `library:insert` | Insert one existing library item into a targeted editable scene at its exact decimal sequence. Returns a durable collab receipt; no arbitrary content or placement override. |
| `list_collections` | `collection:read` | Page at most 50 workspace-visible collections by UUID. Private collections are excluded. Requires a workspace-wide key, enabled collections and the key creator's current owner role. |
| `get_collection` | `collection:read` | Read one workspace-visible collection and at most 100 active scenes. Larger collections return `PROJECTION_TOO_LARGE`; private collections are unavailable. |
| `create_collection` | `collection:manage` | Create a shared collection with UUID `requestId` and a trimmed name of 1–100 characters. The key creator remains owner; the agent is the recorded actor. |
| `update_collection` | `collection:manage` | Rename a shared collection at decimal `expectedRevision`; its visibility cannot change. |
| `delete_collection` | `collection:manage` | Delete a shared collection at `expectedRevision` without deleting its scenes. |
| `add_scene_to_collection` | `collection:manage` and `scene:read` | Add one active authorized scene at `expectedRevision`. Hidden, trashed and foreign scenes are denied. |
| `remove_scene_from_collection` | `collection:manage` and `scene:read` | Remove one authorized scene at `expectedRevision`. |
| `reorder_collection_scenes` | `collection:manage` and `scene:read` | Reorder exactly the current scene IDs, at most 500, at `expectedRevision`. |
| `list_folders` | `workspace:read` | Page folder IDs, names and parents with a workspace-wide key; scene-targeted keys are denied. |
| `create_folder` | `folder:manage` | Create a root/child folder with UUID `requestId`, trimmed name (1–100 characters) and explicit `parentId` UUID or `null`. Exact retries return the original folder; changed input returns `REQUEST_ID_REUSED`. Current owner and workspace-wide key required. |
| `rename_folder` | `folder:manage` | Set a trimmed folder name (1–100 characters); current workspace owner and workspace-wide key required. |
| `move_folder` | `folder:manage` | Set parent UUID or `null` for root; cycle/depth and foreign-parent checks apply. |
| `set_folder_star` | `folder:manage` | Set shared starred state; exact retries converge. |
| `list_trashed_folders` | `folder:manage` | Page at most 50 trashed folder metadata rows; `restoreSupported:false` marks legacy trash that needs human review. |
| `trash_folder` | `folder:manage` | Trash a folder subtree and its active scenes; exact retry leaves it trashed. Current workspace owner required. |
| `restore_folder` | `folder:manage` | Restore only folder/scene rows removed by that folder cascade; exact retry leaves it active. Legacy trash is refused for agents. |
| `list_scenes` | `scene:read` | Page scene metadata within an allowed workspace. |
| `search_scenes` | `scene:read` | Search scene titles case-insensitively with a literal query (1–100 characters); page up to 50 metadata rows. Scene-targeted keys see only their target IDs. |
| `search_scene_content` | `scene:read` | Find native elements by text, type or direct frame membership, including scenes too large for `get_scene`. Results follow saved order, at most 50 elements and 220 KiB per page. The signed cursor expires after five minutes and rejects changed scene sequence or filters. |
| `get_scene` | `scene:read` | Read a bounded current scene and durable sequence. |
| `list_scene_versions` | `version:read` | Page up to 50 version metadata rows for an allowed scene, newest first; default 20. The key creator must still own the workspace. No checkpoint content or image URLs. |
| `create_scene_version` | `version:manage` | Capture an immutable manual checkpoint from the exact current scene sequence. Requires a UUID request ID; returns metadata, not scene content. This scope does not permit restore or read history. |
| `update_scene_version` | `version:manage` | Change a checkpoint label or pin using its ID, UUID request ID and current decimal `metadataRevision`. At least one field is required. Exact retry returns the same result; a stale revision conflicts. The scene content sequence does not change. |
| `restore_scene_version` | `version:restore` | Replace the current scene with one checkpoint at an exact decimal sequence. Requires `sceneRef`, `versionId` and a UUID `requestId`. Returns a durable receipt and a pinned pre-restore recovery checkpoint ID. Exact retry returns the same receipt; a stale sequence conflicts. This scope is independent of history read/manage. Local candidate only. |
| `get_scene_version` | `version:read` | Return a five-minute same-key grant for checkpoint JSON. Use `sceneRef` and `versionId`; download with the same bearer key and verify bytes with `artifactSha256`. Image bytes are a separate request. |
| `get_scene_version_asset` | `version:read` | Use `sceneRef`, `versionId` and a `fileId` from that checkpoint's JSON to receive a five-minute same-key grant for one verified PNG/JPEG/GIF/WebP image (up to 10 MiB). Download with the same bearer key; compare its bytes with `artifactSha256`. Only `ready` pins qualify. Legacy checkpoints return unavailable rather than substituting current bytes. Local feature-branch candidate only. |
| `diff_scene_version` | `version:read` + `scene:read` | Compare one checkpoint with the current durable scene at `againstSequence`. Supply `workspaceId`, `sceneId`, `versionId`, decimal sequence and optional decimal `cursor`/`limit` (default 20, maximum 100). Follow `nextCursor` with the same version and sequence until absent; categories are added, removed, changed element IDs, then changed app-state fields. A changed scene returns `REVISION_CONFLICT`. Each page is capped at 32 KiB and returns category totals, not scene content or image bytes. Local feature-branch candidate only. |
| `list_share_links` | `scene:share` | Page at most 50 scene link metadata rows; no token or password is returned. |
| `create_share_link` | `scene:share` | Create a view/edit public scene link with UUID `requestId`, optional password and expiry. Exact retry returns the same token while the link remains active. |
| `revoke_share_link` | `scene:share` | Revoke a link and its guest sessions; repeated calls converge. |
| `create_scene` | `scene:create` | Create an empty scene with a workspace-wide key. Creation is not automatically idempotent. |
| `duplicate_scene` | `scene:duplicate` and `scene:export` | Copy the current durable scene within its workspace. Supply `workspaceId`, `sceneId`, UUID `requestId`, title (1–200 characters), and explicit destination `folderId` UUID or `null`. A scene-targeted key may copy only its allowed source. An exact retry returns the same copy; changed input returns `REQUEST_ID_REUSED`. A busy request returns `DUPLICATE_IN_PROGRESS`; retry the same UUID after its two-minute lease to clean an abandoned hidden copy before restaging. `DUPLICATE_REPAIR_REQUIRED` means cleanup is uncertain; retry the identical input after two minutes. Repeated failure needs operator review. |
| `move_scene` | `scene:move` | Set a scene destination folder, or `null` for root; requires current edit access. Repeating the same destination converges to the same folder. |
| `rename_scene` | `scene:manage` | Set a scene title of 1–200 characters; repeating the title converges. |
| `set_scene_star` | `scene:manage` | Set a scene's shared starred state to `true` or `false`; repeating the value converges. |
| `list_trashed_scenes` | `scene:trash` | Page up to 50 trashed scene metadata rows, filtered by key targets and current workspace owner authority. |
| `trash_scene` | `scene:trash` | Move one scene to trash. Repeating the call leaves it trashed. |
| `restore_scene` | `scene:trash` | Restore one trashed scene. Repeating the call leaves it active. |
| `list_comment_threads` | `comment:read` | Page up to 50 thread metadata rows in one authorized scene; use `get_comment_thread` for messages. |
| `get_comment_thread` | `comment:read` | Read one thread with up to 50 messages per page, subject to a 240 KiB projection cap. |
| `create_comment_thread` | `comment:write` | Create an anchored thread with `requestId`, `{x,y,elementId?}` and body (1–4000 characters); creator must currently edit the scene. |
| `reply_comment_thread` | `comment:write` | Reply to a thread using an exact `requestId` and body. |
| `edit_comment_message` | `comment:write` | Edit this agent key's own message using `requestId` and decimal `expectedRevision`. |
| `delete_comment_message` | `comment:write` | Delete this agent key's own message using `requestId` and decimal `expectedRevision`. |
| `set_comment_thread_resolved` | `comment:write` | Set resolved/open using `requestId` and decimal `expectedRevision`; current scene edit access required. |
| `check_layout` | `scene:export` | Diagnose the current scene or a native frame without editing it. Returns revision, bounded issue IDs, total and truncation. |
| `list_diagram_types` | none beyond authentication | Discover supported native diagram presets. |
| `get_diagram_template` | none beyond authentication | Read a preset's schema and example. |
| `validate_diagram` | none beyond authentication | Validate typed preset input without writing. |
| `compile_mermaid` | none beyond authentication | Compile the documented Mermaid subset to editable elements without writing. |
| `read_diagram_format` | none beyond authentication | Read the versioned native diagram workflow, example, resources and current limits. |
| `read_presentation_format` | none beyond authentication | Read how native frames and children form slides, with explicit unsupported slide controls. |
| `read_freeform_format` | none beyond authentication | Read native shape creation, targeted editing and conflict guidance. |
| `generate_diagram` | `scene:write` when saving | Compile a preset and commit it with an exact sequence; `dryRun` only previews. |
| `create_chart` | `scene:write` when saving | Create or replace one of nine editable native chart forms from typed source data. Use the same `chart.objectId` to replace; `replaceModified` is required after inspecting a manual edit. |
| `create_table` | `scene:write` when saving | Create or replace an editable native table with bound cells, wrapping, RTL and optional frame placement. Use the same `table.objectId` to replace. |
| `reorder_presentation` | `scene:write` | Save the complete slide order from every live native frame ID, exactly once. Requires `requestId` and the current `expectedSequence`; does not control a live presentation. |
| `reorder_elements` | `scene:write` | Set the complete back-to-front native draw order using every canonical element ID, including deleted tombstones. Requires `requestId` and `expectedSequence`. |
| `move_element` | `scene:write` | Move one live element or frame block within its parent draw layer without supplying every ID. Requires `requestId` and `expectedSequence`. |
| `set_canvas_settings` | `scene:write` | Patch durable background, grid size/step/visibility or shared light/dark theme. Omitted keys stay unchanged. Requires `requestId` and `expectedSequence`. |
| `add_elements` | `scene:write` | Add 1–100 complete native elements in one durable mutation, including frames and children. |
| `request_image_upload` | `scene:write` | Request one constrained short-lived raster upload URL for a scene/file ID, MIME, exact byte count and SHA-256. Returns the asset/attempt IDs and required PUT headers, or `ready:true` for identical verified bytes. |
| `finalize_image_upload` | `scene:write` | Verify and publish bytes from the same agent's upload attempt. Returns the ready asset ID and SHA-256. The key must still have scene edit access. |
| `patch_elements` | `scene:write` | Update named fields of existing element IDs. |
| `delete_elements` | `scene:write` | Tombstone existing element IDs. |
| `get_scene_activity` | `scene:read` | Page bounded, redacted committed activity. |
| `list_workspace_activity` | `activity:read` | Read retained workspace feature events with an opaque cursor; requires a workspace-wide key and current owner role. Default 25, maximum 50 per page. |
| `list_scene_feature_activity` | `activity:read` | Read retained feature events for one allowed scene with the same opaque cursor; distinct from the collab sequence log. Default 25, maximum 50. |

| `export_scene` | `scene:export` | Export the current scene as JSON, SVG or PNG through a short-lived authenticated artifact URL. |
| `screenshot_frame` | `scene:export` | Export one native frame as an exact-size SVG or PNG, excluding its label and neighboring content. |

To read the Activity panel's feature events, grant `activity:read` and call `list_workspace_activity({workspaceId,limit:25})` with a workspace-wide key, or `list_scene_feature_activity({sceneRef:{workspaceId,sceneId},limit:25})` with a key targeted to that scene. Continue with the returned opaque `nextCursor` until it is absent; `retainedSince` is the oldest currently retained event. The workspace feed may include owner-visible workspace security events. The scene feed includes only that scene's feature events. Both require the key creator to remain an owner and the Activity policy to stay enabled. Use `get_scene_activity` when you need durable canvas command history instead; its cursor is a scene sequence and cannot be mixed with a feature-feed cursor. This is a locally verified candidate, awaiting production and the owner's external agent.

Before drawing, call `read_diagram_format({})`, `read_presentation_format({})` or `read_freeform_format({})` for the relevant workflow. Their results are also available as `whiteboard://formats/diagram`, `whiteboard://formats/presentation` and `whiteboard://formats/freeform` JSON resources. They require an authenticated agent key but no scene scope, return no scene data and do not mutate anything. Follow the linked element/diagram schemas before submitting a write. The version-2 presentation guide covers frame slides and saved slide order; speaker notes, reveal effects and semantic composition remain unavailable through MCP.

To order slides, read the scene and collect **every live `frame` element ID** (exclude deleted frames and `magicframe`). Call `reorder_presentation({sceneRef,requestId,expectedSequence,frameIds})` with those IDs in the desired order. Example: `{"sceneRef":{"workspaceId":"<UUID>","sceneId":"<UUID>"},"requestId":"order-1","expectedSequence":"4","frameIds":["slide-2","slide-1"]}`. It accepts at most 1000 frame IDs, writes one durable receipt, and rejects duplicates, omissions or a stale sequence. After `CONFLICT`, reread and use a new request ID. It changes the saved order shown in Present mode; live host controls are separate.

To change the shared canvas, call `set_canvas_settings({sceneRef,requestId,expectedSequence,settings})`. For example, `{"sceneRef":{"workspaceId":"<UUID>","sceneId":"<UUID>"},"requestId":"canvas-1","expectedSequence":"4","settings":{"viewBackgroundColor":"#f5f5f5","gridModeEnabled":true,"gridSize":24}}`. You may also set positive `gridStep`, `gridSize:null` or `theme:"light"|"dark"`. At least one supported key is required. Exact retry returns the same receipt; after a conflict, read the new sequence and use a new request ID. This changes the durable scene for collaborators, not one agent's viewport.

To change which element draws on top, read `get_scene.content.elements` in its current back-to-front order and call `reorder_elements({sceneRef,requestId,expectedSequence,elementIds})` with **every ID exactly once**, including deleted elements. For example, if `red` is behind `blue`, `elementIds:["blue","red"]` places red on top. Keep bound text immediately after its container, without an unrelated element between them; Excalidraw draws the pair together. Exact retry returns the original receipt; after `CONFLICT`, reread and use a new request ID. The tool changes only draw order, not the saved slide sequence.

For a large scene, locate a live ID with `search_scene_content`, then call `move_element({sceneRef,requestId,expectedSequence,elementId,position,anchorId?})`. `position` is `front`, `back`, `before` or `after`; supply `anchorId` only for `before` and `after`. Example: `{"sceneRef":{"workspaceId":"<UUID>","sceneId":"<UUID>"},"requestId":"move-1","expectedSequence":"4","elementId":"red","position":"after","anchorId":"blue"}`. The target and anchor must be live siblings in the same immediate frame. A frame or container moves with its descendants or bound text; select the container rather than its bound text as the target. This changes the native draw order and leaves the saved slide order and element fields unchanged. Retry an uncertain result with identical arguments and request ID; on `CONFLICT`, search again and use a new request ID.

For charts and tables, read the authenticated `whiteboard://generated/chart/schema` or `whiteboard://generated/table/schema` resource first. `create_chart` takes `{sceneRef,requestId,expectedSequence,chart,replaceModified?,dryRun?}`; `create_table` uses `table` in place of `chart`. The chart source includes `objectId`, `frameId`, bounds and one of `column`, `bar`, `line`, `area`, `pie`, `donut`, `scatter`, `waterfall` or `funnel`. The table source includes `objectId`, columns and rows, with optional sizing, direction, highlight and frame placement. A dry run returns generated IDs and bounds without writing. Example: `{"sceneRef":{"workspaceId":"<UUID>","sceneId":"<UUID>"},"requestId":"chart-2026-12-06-1","expectedSequence":"0","chart":{"objectId":"sales","frameId":null,"type":"column","x":100,"y":100,"width":800,"height":500,"categories":[{"id":"q1","label":"Q1"}],"series":[{"id":"revenue","label":"Revenue","values":[10]}]}}`. Source data is stored in scene content; do not put secrets there. The writer checks the actual frame with a 16 px inset and rejects generated content outside it. The stored marks must exactly match what the pinned compiler derives from the source, including for direct API callers; use these typed tools to generate them. `GENERATED_CONTENT_MODIFIED` means a person changed a generated mark: inspect the scene before explicitly setting `replaceModified:true`. An exact retry keeps the same request ID and arguments. These tools are verified locally and remain unreleased in production.

For two agents, issue **two different keys** with the least scopes and scene targets they need. Each agent should retain its own key, request IDs and observed sequence. On `CONFLICT`, refresh with `get_scene` using a read-scoped key, or restart a bounded `search_scene_content` query when the scene exceeds `get_scene` limits. Inspect the new results, then submit a deliberate new mutation with a new request ID and current sequence. If a response is uncertain, retry only the **same** mutation bytes and request ID; changing the body while keeping that ID is rejected. Revoking one key should stop only that agent's future calls. Browser edits use the same durable scene and may advance the sequence between an agent's read and write.

For example, search `{"sceneRef":{"workspaceId":"…","sceneId":"…"},"query":"auth flow","types":["text"],"frameId":"slide-1","limit":25}`. `query` matches text after Unicode case folding and common separator removal; `frameId` matches direct children. Keep all filters and `limit` unchanged when passing `nextCursor`. A changed scene sequence returns `CONFLICT`, so start again without the old cursor. Search never matches against `customData`, image bytes or deleted elements; a `scene:read` key can still page all native elements by selecting all supported types. Asset bytes and exported files continue to need `scene:export`. A single oversized match returns `PROJECTION_TOO_LARGE`, and a scan over one second returns retryable `SEARCH_OVERLOADED`.

Check `get_scene.content.elements` before using `patch_elements` to bind existing text. The target container must precede that text in durable element order. If the text precedes the container, the writer rejects the patch atomically with `INVALID_UPDATE`; the sequence and content remain unchanged. For newly added bound text, `add_elements` places it after the container automatically.

To draw a slide, call `get_scene` with a read-scoped key to obtain its `sequence`. Read `whiteboard://elements/frame`, `whiteboard://elements/rectangle` and `whiteboard://elements/frame-child-example` for complete element schemas and an example. Submit `add_elements` with `sceneRef`, a stable `requestId`, `expectedSequence` and `elements`. IDs must be unique and unused; a child may reference a frame created in the same batch. New bound text is saved after its containing shape regardless of request order. A native element with `type: "frame"` becomes a slide; `magicframe` remains an element but does not appear in the slide navigator. Before appending a new frame, the writer saves the existing visible frame order if an older scene had no or only partial saved order. The command is limited to 1 MiB; an image needs an existing authorized asset reference. A write-only key needs the sequence supplied separately. On `CONFLICT`, refresh the scene and use a new request ID; on an uncertain result, retry the identical request.

To add a new raster image, create a unique `fileId` and compute the exact byte count and lowercase SHA-256 of a PNG, JPEG, GIF or WebP file (maximum 10 MiB). Call `request_image_upload({sceneRef,fileId,mimeType,byteSize,sha256})` with a scene-targeted `scene:write` key. PUT the bytes to the returned `uploadUrl` with its `headers` before `expiresAt`, then call `finalize_image_upload({sceneRef,fileId,assetId,attemptId})` using the same key. If the grant says `ready:true`, the identical file is already published. Call `add_elements` with an `image` element whose `fileId` matches and an optional `files` map entry `{[fileId]:{id:fileId,assetId,mimeType,created}}` in the same exact-sequence mutation. The writer accepts at most 10 new files and verifies every new image reference against a ready asset in that scene. Upload alone does not put an image on the canvas. A rejected scene mutation leaves the uploaded asset available for a deliberate retry; reuse the original request ID and body only when the previous mutation outcome is uncertain. This is a local feature-branch candidate, awaiting production and owner-agent acceptance.

Use Streamable HTTP `/mcp` with `Authorization: Bearer <key>` in clients that support explicit headers. For stdio clients, run the remote adapter with `WHITEBOARD_API_URL`, `WHITEBOARD_PUBLIC_URL` and `WHITEBOARD_AGENT_KEY` in protected client environment/configuration. It does not start a database. Keep credentials out of arguments, URLs, logs, and source control. This is PAT-compatible access; OAuth discovery and PKCE are a separate extension, not implemented OAuth compliance.

Owner management: GET/POST `/api/v1/workspaces/{id}/agent-keys`, DELETE `/api/v1/workspaces/{id}/agent-keys/{keyId}` using normal login authentication. Creation body: `{ "scopes": ["workspace:read", "scene:read"], "sceneIds": [] }`. Empty sceneIds permits the workspace; an explicit list narrows scene tools. The response `key` is shown once.

To change workspace settings, issue a workspace-wide key with `workspace:settings:manage`. Use `rename_workspace({workspaceId,name:"Studio"})` for the name. Read `get_workspace_policy({workspaceId})` with a separately granted `workspace:read` scope, then call `update_workspace_policy({workspaceId,requestId:"<uuid>",expectedRevision:"<current revision>",patch:{commentsEnabled:true}})`. The patch may contain any nonempty subset of the 11 feature booleans. These settings affect all members. If the response is lost, repeat the exact request ID and patch; changed input returns `REQUEST_ID_REUSED`. On `REVISION_CONFLICT`, read current policy and deliberately retry with a new request ID. This scope cannot change members, invitations or agent keys.

To let an agent maintain existing workspace members, create a separate workspace-wide key with `workspace:members:manage` and no scene targets. Use `set_member_role({workspaceId,userId,role:"viewer"})` or `"editor"` to change an existing member's role, and `remove_member({workspaceId,userId})` to remove one. The owner cannot be demoted or removed. A repeated role set converges; after an uncertain removal, read `list_workspace_members` with a `workspace:read` key to check whether the user is still present. These tools do not create invitations or change workspace policy.

To invite someone, grant a separate workspace-wide `workspace:invites:manage` key to the agent. Call `create_email_invite({workspaceId,email,role:"viewer"})` (or `"editor"`) and save the returned `inviteUrl` immediately. Deliver the link to the intended person yourself; the server sends no email. `list_invites({workspaceId,cursor?,limit?})` shows pending metadata, never a lost URL. If creation may have succeeded but its response was lost, list pending invitations, revoke the ambiguous one with `revoke_invite({workspaceId,inviteId})`, and deliberately create a replacement. Do not automatically retry creation: it creates another secret link. After an uncertain revoke, check the pending list before acting again. Invites expire after seven days and work once.

To let an agent manage public links for one scene, create a key with `scene:share` and that scene ID in `sceneIds`. Call `list_share_links({sceneRef,limit:50})` for metadata, `create_share_link({sceneRef,requestId,access:"view",allowComments:false,password?,expiresAt?})` to receive a link token, or `revoke_share_link({sceneRef,linkId})` to close it. `access` may be `view` or `edit`; password is 6–72 UTF-8 bytes and `expiresAt` must be a future ISO timestamp. Build the guest URL from your configured public origin as `<public-origin>/p/<token>`. The token is a bearer secret: send the URL to the intended guest through a trusted channel, never in a prompt or log. Retrying the exact create call with the same key and UUID returns the same token while its link is active; changed input returns `REQUEST_ID_REUSED`. After revocation, retrying creation with that request ID returns `NOT_FOUND`; create a new link with a new ID if needed. List never shows raw tokens or password hashes. The key creator must remain workspace owner, and a scene-targeted key cannot operate on other scenes. This is scene-wide sharing; slide-only links and live-presentation invitations use separate controls.

For share-link passwords, the limit counts UTF-8 bytes rather than visible
characters: `ééé` is six bytes, and 24 copies of `界` are 72 bytes. Both work.
Passwords are preserved exactly; there is no trimming, Unicode normalization or
truncation. Omit `password` to create an unprotected link.

Implementation verification: isolated PostgreSQL tests check scope/target
intersection, revoked owner/key, hash-only storage and room credential
revocation. Real MCP HTTP and stdio tests check initialization, tool discovery,
authentication on each call, origin validation, principal-bound sessions and
bounded tenant-filtered pagination. Owner dashboard routing and local
MCP-to-browser mutation/export acceptance passes locally. The production HTTP
adapter authenticates and exposes the expected baseline tools. The 2026-10-19
Collaboration v2 public HTTPS release checklist records native MCP read/write/
export and revoked-key denial as passing. The newer owner goal still needs
acceptance with the owner-supplied external agent and the proposed new tools;
the historical canary does not prove those additions.


### Remote stdio setup

From `src/`, build generated workspace dependencies first: `npm run build --workspace ./packages/collab-contracts`, then `npm run build --workspace ./packages/diagram-kit`, then `npm run build --workspace ./mcp`. The final command also builds the isolated export renderer. Native compilation/generation in stdio also needs the pinned Playwright Chromium runtime: from `src`, run `./node_modules/.bin/playwright install chromium` and install the browser system libraries required by your OS. HTTP clients use the deployed service's browser runtime. Configure your client to launch `node` with the absolute path to `src/mcp/dist/stdio.js`. Set `WHITEBOARD_API_URL` to your Go API origin (for example `https://api.whiteboard.example`), `WHITEBOARD_PUBLIC_URL` to the public frontend/reverse-proxy origin serving `/w/...` and `/mcp/...` (for example `https://whiteboard.example`), and `WHITEBOARD_AGENT_KEY` to your copied key in the client's protected environment settings. Public and API origins may differ; public scene/artifact links and remote exports use `WHITEBOARD_PUBLIC_URL`, while authenticated Go requests use `WHITEBOARD_API_URL`. Remote API origins require HTTPS; loopback HTTP is allowed for local development. The adapter never follows redirects with the key.

For the HTTP service, set `WHITEBOARD_API_URL`, `WHITEBOARD_PUBLIC_URL`, comma-separated exact `MCP_ALLOWED_ORIGINS`, and optionally `PORT` (default 3002). It binds to loopback by default; deployment may set `MCP_BIND_HOST` behind its configured reverse proxy. HTTP sessions expire after ten minutes, and clients initialize a fresh session after a 404. A key is checked again for every HTTP request. Keep normal login tokens and agent keys separate.

Scene creation needs `scene:create`, reading needs `scene:read`, and diagram
updates need `scene:write`. Move and trash scopes remain reserved for their
dedicated tools. Export uses its independent scope and separately authorized
projection; rendering and downloads use the bounded export service described
below. A projection error means the scene is too large for this discovery
response; it is not a partial or empty scene. Dashboard route integration is
implemented and deployed on VM100. The 2026-10-19 release checklist records
production native write/export passing for that baseline; external-agent and
new-tool acceptance remain open.

`get_scene` returns the live durable projection with `sequence`, `documentId`, `stateVector` and `content`. The sequence is a decimal string and is independent of the older materialized `contentVersion`. If the durable service is unavailable, reads fail; they do not substitute a potentially stale snapshot.


### Audit storage and failed calls

For HTTP, set `MCP_AUDIT_PATH` to an absolute path on persistent storage before starting the service. For stdio, the default is `~/.local/state/whiteboard-mcp/audit.jsonl`; set a separate absolute path for each simultaneously running adapter. One process must own each journal path. The adapter creates files with mode 0600 and retains an active file plus two archives, each bounded to 1 MiB. Collect these files before rotation removes older events. This adds synchronous disk writes to each call; unavailable audit storage blocks new operations.

The Go database records authoritative operation metadata and commits successful scene creation together with its audit entry. Adapter journals also cover validation, denial and unavailable-upstream failures, including malformed `tools/call` envelopes rejected before the SDK handler. Journal records identify themselves as `adapter_observed`; a local stdio client controls its own journal, so it is not authoritative server evidence. Neither layer records keys, token hashes, titles, documents, arguments or raw error messages. Correlation UUIDs link the layers: MCP returns `_meta.agentCallId` (or `error.data.agentCallId` for a malformed tool-call envelope), and Go accepts and returns `X-Agent-Call-ID`. Correlation does not grant access. Unknown identities remain null; callers cannot claim another key ID.

If the initial journal write fails, the tool returns `AUDIT_UNAVAILABLE` without running the operation. If writing the completion fails, `AUDIT_COMPLETION_UNCERTAIN` includes a correlation ID. Check authoritative audit/state before retrying `create_scene`, which can otherwise create duplicates. Idempotent mutations may retry their exact stable request ID and bytes; changing either starts a different operation. Existing action errors remain intact when their audit writes succeed.

### Live diagram workflow (D3 implementation)

Use `list_diagram_types`, `get_diagram_template` and `validate_diagram` to prepare native editable diagrams. Create an empty scene with `create_scene` if needed, then call `generate_diagram` with its `sceneRef`, preset/data, stable `instanceId`, stable `requestId` and decimal `expectedSequence`. New empty scenes start at sequence `"0"`. `dryRun:true` compiles a preview without saving. `get_scene` returns the current durable sequence; write scope does not imply read scope. A write-only key can use a revision supplied by the user.

The unreleased native-figure candidate adds `matrix-2x2`, `threshold`, `funnel`, and `causal-loop` to that same flow. Fetch the schema and example through `get_diagram_template`; use real source values and check the preview before saving. The figures produce editable shapes and arrows, not a pasted image. See the [diagram catalog](./diagram-catalog.md) for field limits and a threshold example.

The embedded **Plan figure** action in the editor uses the signed-in person's edit permission and the same compiler, then asks for an explicit Apply click. It does not open a browser-side MCP session. The local 74-tool MCP candidate includes durable canvas settings, frame screenshots, scene-wide share links, a bounded member roster, separately scoped member role/removal, invitation lifecycle, scene member overrides and workspace name/policy updates. Live presentation controls remain outside its agent contract. See [app-wide MCP gap](../work/tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md).

Mutations return a durable receipt, scene URL, created element IDs and warnings. `patch_elements` changes only the named fields; `delete_elements` creates tombstones. Keep the exact arguments and request ID when retrying an uncertain result. A stale revision requires a fresh read and a deliberate new request; a reused ID with changed data is rejected. `get_scene_activity` returns bounded metadata pages with sequence cursors, never document content or credentials. Export uses its independent scope.

When moving a frame through MCP, patching only the frame's `x/y` **does not move its children**. Read the frame and all descendant elements, calculate the same coordinate delta for each, and send their `x/y` patches together in one `patch_elements` call with the current sequence. The native editor moves frame children when a person drags the frame; MCP currently exposes field patches, not a group-transform tool. Respect the 500-patch limit and refresh on `CONFLICT` before recalculating.

For example, if a frame is at `(0, 0)` and its child is at `(60, 60)`, moving both by `(100, 50)` uses one call:

```json
{
  "sceneRef": { "workspaceId": "<workspace UUID>", "sceneId": "<scene UUID>" },
  "requestId": "move-frame-001",
  "expectedSequence": "42",
  "patches": [
    { "id": "frame-a", "fields": { "x": 100, "y": 50 } },
    { "id": "child-a", "fields": { "x": 160, "y": 110 } }
  ]
}
```

For nested frames, follow `frameId` recursively and include each live descendant once. Calculate coordinates from the latest `get_scene` response; if it is too large to project or the group exceeds the patch limit, stop and use a reviewed group-transform workflow. A local two-agent/two-browser test covers simple nested frames, conflict/retry and audit, but bound arrows crossing a frame boundary need separate geometry acceptance.

Verification uses real MCP calls, Go authorization/audit, Node private ingress, PostgreSQL and a live WebSocket replica. It covers retry receipts, conflicts, tombstones, preserved human fields, scoped reads/export, activity pages and restart. Browser visual acceptance and deployment remain separate programme gates.

Go server setup for live tools: configure `COLLAB_INTERNAL_URL` to the trusted private Node ingress origin and `COLLAB_INTERNAL_SECRET` to its distinct secret (at least32 bytes). Configure both together; leaving both unset keeps live agent routes unavailable. Neither value belongs in remote MCP clients. Go capability issuance precedes the Node request and releases database locks first. The durable Node receipt/audit is the proof of append; Go metadata records the observed remote operation result, and MCP journals are adapter observations.

## Export a scene

Call `compile_mermaid({"source":"flowchart LR\nA[Start] --> B[Finish]"})` for editable native elements without saving. The supported flowchart/sequence subset is documented in [the diagram catalog](./diagram-catalog.md). Other syntax returns `UNSUPPORTED_NATIVE_DIAGRAM` with a typed preset alternative.

Call `export_scene({"sceneRef":{"workspaceId":"<workspace UUID>","sceneId":"<scene UUID>"},"format":"png"})` for `png`, `svg` or editable `json`. The key needs `scene:export` for that scene; read access alone is insufficient. The response includes an absolute `url`, `id`, `mimeType`, `expiresAt` and a decimal-string `revision` for the exported durable snapshot.

For one slide, call `screenshot_frame({"sceneRef":{"workspaceId":"<workspace UUID>","sceneId":"<scene UUID>"},"frameId":"<native frame ID>","format":"png"})`. Use `svg` for vector output. The response also includes `frameId`, `width` and `height`; the screenshot covers the frame rectangle without its canvas label or other frames. Deleted or unknown frames return `FRAME_NOT_FOUND`. It requires `scene:export` and uses the same five-minute, same-key download URL. Each request captures one durable revision; call again after concurrent edits.

Download the returned URL with the same key:

```sh
curl --fail --header "Authorization: Bearer $WHITEBOARD_AGENT_KEY" "$EXPORT_URL" --output scene.png
```

Do not share the bearer key. A URL without authentication will not download the file. Downloads expire within five minutes and immediately respect key, membership, target or export-scope revocation. Temporary exports disappear when the adapter restarts; create another export if needed. Use `.excalidraw` for JSON and `.svg` for SVG downloads.

Stdio forwards exports to authenticated `POST /mcp/exports` at `WHITEBOARD_PUBLIC_URL`; the HTTP service returns its temporary download URL. When Go is served through the frontend reverse proxy, set both URL variables to that public origin; otherwise keep the separately configured trusted HTTPS API origin. HTTP deployment may set `WHITEBOARD_API_URL` to private Go, but must set `WHITEBOARD_PUBLIC_URL` to the frontend origin serving scene and `/mcp` routes. No internal service secrets are required by clients.

Rendering is bounded to 10 seconds, 50,000 input characters, 500 nodes/1,000 edges, 4,096 pixels per axis and 20 MiB per artifact. PNG/JPEG/GIF/WebP assets are embedded after authorization; unsupported legacy SVG/AVIF, missing images or excessive dimensions fail explicitly. Shrink the scene or split a large diagram before retrying a limit error. `RENDER_BUSY` means the single renderer is occupied **before this diagram write was submitted**: wait briefly, then retry the same request ID and exact arguments. If the retry returns `CONFLICT`, refresh the scene sequence and deliberately submit a new request. Generated elements always remain native; raster output is only the explicitly requested PNG export.

Render timeouts terminate the job's browser and worker. The adapter removes temporary browser files before admitting another job. If cleanup itself fails, that renderer remains unavailable until the service operator restarts it; do not keep retrying a cleanup failure.

## Pinned library catalog (local candidate)

Use `list_catalog_library_items({"workspaceId":"<UUID>","offset":0,"limit":50})`
to discover IDs and compatibility before installing. Offset accepts integers
0–10000; all library list limits accept 1–50, default 50. Catalog offset defaults
to 0. These three tools require a workspace-wide key whose creator remains owner
and enabled libraries. `library:manage` does not imply `library:read`.

Call `install_catalog_library_item` with `workspaceId`, the discovered `catalogId`
and `nativeItemId`, and a new UUID `requestId`. Keep all values unchanged when
retrying an uncertain response. Go owns durable replay and authority checks;
changed request contents conflict. Unsupported items cannot install.
Then call `list_workspace_libraries({"workspaceId":"<UUID>","q":"Router","limit":50})`.
Search is optional and at most 100 characters; catalog/item IDs are nonempty,
at most 128 characters and contain no control characters. Schemas reject unknown
fields. There is no arbitrary URL, native JSON or image upload in this adapter
slice. Use `insert_workspace_library_item` with `workspaceId`, `sceneId`,
`libraryItemId`, `nativeItemId`, positive `revision`, exact decimal
`expectedSequence` and UUID `requestId`. It requires independent
`library:insert`, current owner and scene edit/target access, and enabled
libraries. The item is inserted at its saved source coordinates. Keep all
arguments unchanged on an uncertain retry; a stale sequence conflicts. Lists
return metadata, not native revision or asset bytes;
the adapter caps each Go JSON response at 256 KiB.

The reviewed Network elements catalog pins upstream revision
`297a349eaff859e678f78d4dbc8e68df5fce42e5`. Router, Switch and Firewall are the
supported items; Edge and Load Balancer stay visible with unsupported reasons.
Catalog expansion requires review rather than runtime fetching. MCP adapter
checks are local; matching Go route authority and full-stack acceptance remain
integration gates. This is not a production availability claim.
