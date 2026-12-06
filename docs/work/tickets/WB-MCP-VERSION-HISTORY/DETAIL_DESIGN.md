# Agent control of scene version history

Status: in_progress. Owner goal: MCP controls the whole Whiteboard app. Related: [app-wide MCP gap](../WB-MCP-APP-WIDE/DETAIL_DESIGN.md), [version history guide](../../../user/version-history.md), [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md).

## Current boundary

The signed-in app can list, inspect, compare, create, relabel/pin and restore scene checkpoints. `VersionService.List` already returns a bounded 1–50 metadata page and uses `FeatureVersionRead`; `Get` can return up to 25 MiB of historical content plus five-minute signed image URLs. `Diff` can return many element IDs. `Create` and `Restore`, plus the collab writer methods, currently require a user principal. `FeatureService.Require` permits agents only for comments. Agent keys cannot request a version scope. The MCP response cap is 256 KiB. A direct proxy of the human version routes would bypass these boundaries or fail unpredictably.

## Contract and delivery order

Use independent, scene-targetable agent scopes: `version:read` for metadata list and future content/diff; `version:manage` for capture and label/pin; `version:restore` for a full-scene restore. They are never implied by `scene:read` or `scene:write`. A key issuer must explicitly select each scope. The key creator must remain workspace owner; current scene access and `versionsEnabled` are rechecked at every operation. A revoked key, scene target mismatch or disabled history fails. A version-only key resolves to view access, never edit access. Agent-facing routes use `/api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/versions...`, not signed-in user routes. Go operation audit and MCP adapter audit record the named tool and scene; creation and restore retain agent principal in receipts/events.

First slice: `list_scene_versions({workspaceId,sceneId,cursor?,limit?})` under `version:read`. Default limit 20, maximum 50, UUID cursor. Return only existing metadata page fields; no checkpoint content, asset URLs or signed storage links. Use `VersionService.List` after agent scope/feature checks. Add one audit tool value with a guarded migration. Expose the scope in Agent keys UI and both human/agent-readable MCP guides. This read has no mutation receipt and no scene sequence change.

Next slices, retaining the same authority model: `get_scene_version` must provide bounded metadata plus a principal-bound artifact download for large content and referenced assets rather than placing 25 MiB in a 256 KiB MCP response. `diff_scene_version` needs an explicit result bound/pagination plan. `create_scene_version` and `update_scene_version` use `version:manage`, exact request IDs and revision/sequence fencing. `restore_scene_version` uses `version:restore`, exact current sequence and a pre-restore pinned recovery checkpoint; Go capability and collab writer must accept an authenticated agent principal only for this declared action and preserve agent attribution. Do not relax the user-only guard for ordinary public or guest principals. A restore may replace the entire scene and needs a separate explicit scope.

## Agent restore contract — 2026-12-06

The remaining restore control is one explicit `restore_scene_version` MCP tool
with `{sceneRef,versionId,requestId,expectedSequence}`. `version:restore` is
independent of `version:manage` and `scene:write`; the key may target selected
scenes, its issuer must still be the workspace owner, and the scene must grant
edit. A 409 sequence conflict requires a fresh request ID after the caller
reads the new scene sequence. An uncertain response is retried with the exact
same arguments. The response is the existing restore receipt, including the
pre-restore pinned recovery checkpoint ID; no historical content bytes are
returned in the MCP tool response.

Go validates a v4 UUID version/request ID and canonical decimal sequence,
rechecks `versionsEnabled`, key/scope/target/owner/edit under current access,
and mints only a `version:restore` signed mutation decision. The human API and
its user-only route stay unchanged. Node accepts an agent decision for this
action only; inside the workspace-locked write transaction, before looking up
an old receipt, it rechecks enabled version policy, active key with
`version:restore`, current owner membership and scene target. It reuses the
existing target-version/document/asset compatibility checks, pinned recovery
checkpoint, Yjs restore, receipt, workspace events and outbox. Public and
guest principals remain denied. Go and MCP audits identify the actual agent
key without storing content.

Rejected alternatives: granting restore through `version:manage` would expand
existing keys into a whole-scene destructive action; routing an agent through
the signed-in user endpoint would misattribute the mutation; reconstructing a
scene with `add_elements` would lose the recovery and version identity contract.
Affected modules are agent domain/key UI/repository/capability/service/handler
and audit migration, Node grant validation and restore writer, MCP schema/tool,
and public human/agent Markdown plus `llms.txt`. No new version-content table,
storage service or runtime variable is needed. The separate authority scope is
an extension of the existing native-MCP ADR; amend that decision only if the
boundary changes during implementation.

Verification: focused Go owner/target/scope/policy/revocation tests, Node
post-grant owner/key/policy denial and receipt replay tests, MCP strict schema
and two-key route tests, a disposable real-stack two-agent/two-browser restore
with stale sequence, exact retry, pre-restore recovery, event attribution,
JSON/PNG export and fresh reload. Run full Go, collab, MCP and frontend suites
plus builds before calling the local feature candidate verified. Production
and owner-supplied external-agent canaries remain separate.

## First-slice verification

1. Feature/service tests: owner-issued `version:read` key lists only metadata in the allowed scene, follows a 50-item cursor, and is denied without scope, after revocation, for another scene/workspace, and when versions are disabled. Check no content, image URLs or duplicate entries.
2. Real MCP→Go→PostgreSQL test with two independent keys and browser editors: one creates a checkpoint through the signed-in workflow; an agent lists it; another agent with the scope lists the same revision; scene edits do not change historical metadata. Confirm Go/adapter audit, current access recheck and no scene mutation by listing.
3. Run affected Go packages, MCP suite, frontend key UI suite/build and focused real-stack browser. Reconcile public human and AI-readable MCP docs, internal operations/architecture, backlog, matrix, context and changelog. Production release follows only the protected `prod-<semver>` tag and ops pipeline; external owner agent canary remains a release gate.

No public version API semantics or database version-content schema change in the first slice. The audit tool-name check constraint needs a migration; rollback must refuse after a `list_scene_versions` audit row exists.

## Diff control slice — 2026-12-06

Owner authorization to design and implement app-wide MCP control applies to this slice. The agent compares one immutable checkpoint with the **current durable scene at an explicitly supplied sequence**. Unlike historical version retrieval, this reads the current projection as well, so `diff_scene_version` requires both independent `version:read` and `scene:read` scopes. The former gates the checkpoint/policy; the latter mints the existing read-only collab projection grant. Reusing the human `VersionService.Diff` preserves the same semantic comparison and sequence conflict. Do not impersonate the key creator or widen `version:read` into general scene read.

The agent route and MCP tool take scene ref, version UUID, `againstSequence`, an offset cursor (default first page) and a limit up to 100. Go sorts the existing four diff categories as the human path does, flattens them in a documented category order and returns one bounded page plus category totals and `nextCursor`. The same checkpoint and `againstSequence` must be supplied on each page; a changed current scene returns a revision conflict. The page builder limits serialized IDs to 32 KiB even if the requested item count is larger; an individual oversized ID fails closed. No version content, asset bytes or signed URLs enter the response. This avoids a 256 KiB MCP response overflow while retaining complete iteration for large diffs. A direct proxy returning the human unbounded diff was rejected because it could overflow MCP and skip Go operation audit.

The implementation uses the existing room-token issuer to derive a short-lived agent principal for the collab read grant; it verifies the same agent ID and scene before minting the read grant. This is necessary because a long-lived agent key principal has no session expiry. `VersionService.Diff` rechecks both version policy and scene-read authority after the remote projection returns. The Go audit wrapper does not hold a workspace transaction across collab I/O.

Independent review found that the ordinary `projection` operation rejects 501 elements or a 256 KiB response before the diff can be paged. Add an internal-only `version-diff-projection` operation that still verifies a `scene:read` grant but permits a bounded 25 MiB current materialization, matching the existing historical checkpoint bound. Do not use `export-projection`: it requires `scene:export`, which would silently add a third scope and change the contract. Keep ordinary `get_scene` limits intact. The Go HTTP client allowlist, Node internal route and version service use the new operation; a >25 MiB current scene fails explicitly. Verify 501-element success with `limit=1`, `scene:read` only still denied by the version check, and >25 MiB rejection. This closes a real paginated-read gap, not a broader scene export grant.

Affected code: a dedicated Go page helper and `AgentService.DiffSceneVersion`, agent HTTP route, guarded audit migration and MCP schema/tool/call. No change to the human diff route, version schema, scene writer or underlying diff algorithm. Agent audit records tool, scene, scope and outcome without element IDs. Verify two independent keys, dual-scope denial, target/workspace/revocation/policy denial, multi-page completeness, stale sequence, large ID handling, Go/adapter audit, and two-browser observation of a current edit. Reconcile the human agent guide, public MCP Markdown/`llms.txt`, architecture, operations, backlog/context/validation and changelog. A production tag and owner-agent canary remain separate release gates.

## Local implementation result — 2026-12-06

The 70th MCP tool and Go agent route are implemented for metadata listing. `version:read` is a selectable scene-targeted key scope; the repository recognizes a version-only key as having current scene access without granting `scene:read`. Go checks version policy and current key authority before listing, strips content and asset fields defensively, and records an operation audit. Migration `000054` extends the tool-name constraint with a guarded down migration. The frontend key UI and human/agent MCP guides reflect this contract.

Disposable PostgreSQL proof uses two distinct version-only keys against two checkpoints, verifies cursor pagination, metadata without content/assets and three successful audit rows, then checks scene target isolation, disabled history and revocation. The full Go suite passed with a loopback test URL containing `?sslmode=disable`; the full MCP suite passed 102/102 with the same disposable database, and the frontend Agent keys suite passed 8/8 plus a successful build. A run without the PostgreSQL URL failed fixture setup; a first Go full-suite URL without query parameters broke an existing test's `&search_path` URL construction, so it was rerun with the correct URL. The disposable database was stopped after verification. Two-browser and owner-supplied external-agent acceptance remain open. Historical content/diff and create/update/restore are not in this slice.
