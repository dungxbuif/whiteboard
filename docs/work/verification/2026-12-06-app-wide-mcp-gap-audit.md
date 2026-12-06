---
artifact_type: verification
id: WB-MCP-APP-WIDE-GAP-AUDIT-2026-12-06
status: verified
owner: ai
updated: 2026-12-06
scope: read-only capability audit; verification status applies to this audit only
---

# App-wide MCP coverage gap audit — 2026-12-06

## Scope and method

Requested branch: `feature/wb-app-wide-mcp`, checkout `/Users/dungxbuif/workspace/projects/devtool-wb-app-wide-mcp`. Inspected HEAD `7634a1817fb153fd606312d3c3388e101f932bc4` plus the working tree. This is a concurrent checkout, not a frozen release artifact. Only this new note is owned by this audit; no runtime edits, commit, deployment, or changes to others' files are authorized.

Intent recorded before composing findings: compare actual frontend routes and actions, human Go routes, agent-only routes, effective authority, and MCP discovery with [WB-MCP-APP-WIDE detail design](../tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md). Record capability-level omissions, recommended priorities, likely API/authority seams, and required proof. Proposed seams below are recommendations, not approved scopes or implemented tools. Verification plan: source tracing, actual discovery checks, exact catalog/count reconciliation, and note/link/scope review. Runtime acceptance of existing features is outside this docs-only task.

Small task exemption: yes. Reason: evidence note only. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

Context: [context](../../CONTEXT.md), [backlog](../BACKLOG.md), [standards](../../standards/README.md), [quality bar](../../standards/QUALITY_BAR.md), [validation policy](../../standards/VALIDATION.md), [enterprise phase](../phases/PHASE-ENTERPRISE.md), [architecture](../../architecture/ARCHITECTURE.md), [ADR 0011](../../decisions/0011-native-mcp.md), and the specified detail design. Follow-up evidence belongs in the existing [validation matrix](../VALIDATION_MATRIX.md) when implementation changes behavior; this audit does not edit it.

## Finding and count reconciliation

**72 unique tools are discoverable locally. This does not constitute app-wide control.** Source HTTP discovery and packaged stdio discovery both passed their focused checks. An additional SDK in-memory `tools/list` against the existing built server returned `count=72`, `unique=72`. Authentication was stubbed only for that additional in-memory enumeration; it proves catalog assembly, not Go authority or a deployed service.

| Count | Meaning and evidence |
| --- | --- |
| 14 | Historical baseline described in the design's “Current code boundary”; not the inspected implementation. |
| 69 | Stage including `screenshot_frame`; [frame proof](2026-12-06-frame-screenshot.md) explicitly calls it tool 69. The design's opening status and public MCP paragraph still use this stage. |
| 70 | Addition of `list_scene_versions` metadata; see [version history design](../tickets/WB-MCP-VERSION-HISTORY/DETAIL_DESIGN.md). |
| 71 | Addition of `get_scene_version` historical JSON; [content design](../tickets/WB-MCP-VERSION-CONTENT/DETAIL_DESIGN.md) calls it tool 71. `docs/user/agents.md` inventory heading still says 71. |
| **72** | Addition of `get_scene_version_asset`; [historical image proof](2026-12-06-historical-image-mcp.md), current source discovery expectation and stdio assertion agree. |

Do not add these stage counts together, count MCP resources/presets as tools, or equate Go route count with tools. Multiple drawing tools share `/commands`; format/compiler helpers have no dedicated Go business route. `screenshot_frame` uses the existing export authority/projection path, with Go export-read audit and separate adapter tool observation.

Stale documentation observed, reconciled here only:

- `WB-MCP-APP-WIDE/DETAIL_DESIGN.md`: opening 69; historical 14-tool/seven-scope boundary; matrix next-steps still suggest workspace rename, scene overrides, policy writes and frame screenshots need implementation. They exist. The domain and key settings now expose **20 scopes**.
- `docs/user/agents.md`: inventory heading 71 and embedded-assistant paragraph 69. `src/frontend/public/docs/mcp.md`: embedded-assistant paragraph 69.
- `docs/architecture/ARCHITECTURE.md`: says historical MCP asset delivery is unimplemented, while the ready-only tool exists. `src/frontend/public/llms.txt` includes the new image tool but still has a scene-assets sentence saying historical MCP image bytes are unavailable. The actual limitation is legacy/unverified pins, not all historical images.
- The design correctly leaves app-wide completion open. Preserve that conclusion after correcting counts; 72 is local catalog coverage, not production or owner-agent acceptance.

## Exact discovered inventory

These groups partition the actual 72 names; they are not percentages of total app capabilities.

| Group | Count | Tools |
| --- | ---: | --- |
| Workspace | 5 | `list_workspaces`, `get_workspace`, `get_workspace_policy`, `rename_workspace`, `update_workspace_policy` |
| Members, invites, overrides | 8 | `list_workspace_members`, `set_member_role`, `remove_member`, `list_invites`, `create_email_invite`, `revoke_invite`, `list_scene_overrides`, `set_scene_override` |
| Folders | 8 | `list_folders`, `create_folder`, `rename_folder`, `move_folder`, `set_folder_star`, `list_trashed_folders`, `trash_folder`, `restore_folder` |
| Scene metadata/lifecycle | 11 | `list_scenes`, `search_scenes`, `list_trashed_scenes`, `get_scene`, `create_scene`, `duplicate_scene`, `move_scene`, `rename_scene`, `set_scene_star`, `trash_scene`, `restore_scene` |
| Native drawing/generated content | 6 | `add_elements`, `patch_elements`, `delete_elements`, `generate_diagram`, `create_chart`, `create_table` |
| Compiler/catalog | 4 | `compile_mermaid`, `list_diagram_types`, `get_diagram_template`, `validate_diagram` |
| Format guides | 3 | `read_diagram_format`, `read_presentation_format`, `read_freeform_format` |
| Saved presentation | 1 | `reorder_presentation` |
| Scene search/activity | 2 | `search_scene_content`, `get_scene_activity` |
| Export/layout | 3 | `export_scene`, `screenshot_frame`, `check_layout` |
| History reads | 3 | `list_scene_versions`, `get_scene_version`, `get_scene_version_asset` |
| Comments | 7 | `list_comment_threads`, `get_comment_thread`, `create_comment_thread`, `reply_comment_thread`, `edit_comment_message`, `delete_comment_message`, `set_comment_thread_resolved` |
| Shared collections | 8 | `list_collections`, `get_collection`, `create_collection`, `update_collection`, `delete_collection`, `add_scene_to_collection`, `remove_scene_from_collection`, `reorder_collection_scenes` |
| Scene share links | 3 | `list_share_links`, `create_share_link`, `revoke_share_link` |
| **Total** | **72** | All names distinct. |

Authority source: [domain scopes](../../../src/backend/internal/domain/agent.go), [agent key service](../../../src/backend/internal/usecase/agent_ucase.go), [Go audit mapping](../../../src/backend/internal/usecase/agent_audit.go), [agent handler](../../../src/backend/internal/delivery/http/handler/agent_handler.go) and its `agent_*_handler.go` registrations. MCP source: [server](../../../src/mcp/src/server.ts) and its imported scene/diagram/generated/export/version/version-asset/layout/comment/collection/format/share modules. Discovery is not filtered into an authorization allowlist for the current key; callers must satisfy each tool's live checks.

## Frontend route and action reconciliation

[App.tsx](../../../src/frontend/src/App.tsx) is the actual route switch. Route presence alone is not coverage; action handlers and their API clients were inspected too.

| Browser surface | Existing MCP coverage | Remaining gap IDs below |
| --- | --- | --- |
| `/`, `/w/:workspace`; folder navigation, search, starred/trash, workspace switcher | Discovery, folder lifecycle, scene metadata/lifecycle, title/content search, rename workspace | G02–G04. Switching the active workspace, selection and breadcrumb state are browser-local navigation. |
| `/w/:workspace/scenes/:scene`; native editor and floating panels | Native element CRUD, typed diagrams/charts/tables, saved frame order, export/frame screenshot/layout; comment workflows; history reads | G01–G03, G05–G07; session actions in G13. |
| `/w/:workspace/collections/:collection`; sidebar collection controls | Shared collection CRUD, scene membership and ordering | G08: private containers/visibility. |
| `/w/:workspace/libraries`; canvas library panel | None of the library-specific operations | G05. |
| `/w/:workspace/activity`; scene Activity panel | `get_scene_activity` exposes collab committed activity, not the browser's workspace/scene feature-event API | G06. |
| `/w/:workspace/settings/members` | Member roster, editor/viewer role set/remove, email invite list/create/revoke, scene override list/set/clear | No missing displayed membership action; owner transfer is not offered here. G12 concerns invite consumption/session identity, not invite administration. |
| `/w/:workspace/settings/agents` | Existing scopes can be provisioned in UI; no MCP key management | G10. |
| `/w/:workspace/settings/identity`, `/sso`, `/scim`, `/retention` | Feature-policy booleans are readable/writable, but do not implement these administration workflows | G09. |
| `/p/:token` public scene | Owner agent can create/revoke scene-wide view/edit/comment/password/expiry links | Guest link exchange/password/session admission remain G12; browser collaboration controls G13. |
| `/present/:token` and in-canvas live host/audience UI | Frames and saved order only | G07. |
| `/invite/:token`, password login and SSO linking/redirect | No MCP authentication/account-consumption workflow | G12. |
| Dashboard notification inbox | None | G11. |

## Exact omissions, recommended priority, seams and proof

Priority is this audit's recommendation, not a backlog rank change: **P1** blocks ordinary durable app control; **P2** is an administration, personal-state or delegated-authority gap requiring a deliberate contract; **P3** is a product extension or browser/device exception decision. No P0 incident was established. Each row needs implementation or an explicitly owner-accepted exception before claiming app-wide coverage.

### G01 — P1: complete checkpoint workflow

Missing: **compare a historical checkpoint to a current sequence; restore it; label/relabel and pin/unpin it**. The human Go API also has **manual checkpoint creation**, although the inspected HistoryPanel has no Create button. Version list, historical JSON and ready image bytes already exist; do not report history as entirely missing.

Evidence: [history panel](../../../src/frontend/src/components/history/history-panel.tsx), [version client](../../../src/frontend/src/lib/version-api.ts), [version handler](../../../src/backend/internal/delivery/http/handler/version_handler.go): `GET /scenes/{id}/versions/{versionId}/diff`, `POST .../{versionId}/restore`, `PATCH .../{versionId}`, and `POST /scenes/{id}/versions`. Agent routes expose list/get/authority/assets reads only.

Seam: extend agent-specific Go methods around VersionService and feature authorization; bounded compare under version-read authority, independently granted metadata/create/restore authority. Existing `version:read` must not gain writes. Restore uses the authoritative writer's expected sequence, exact request receipt and pre-restore recovery checkpoint; metadata uses its own revision. Proposed scope split needs review rather than inventing an accepted `version:write` contract.

Proof: two independent keys; same-request replay/changed payload; stale current sequence and metadata revision; disabled history, target/tenant and revoked-key denial; concurrent editor; label/pin persistence; automatic pre-restore checkpoint; correct historical image pins; two fresh browsers see restored state and sequence. Historical JSON retrieval plus `add_elements` is not equivalent to restore.

### G02 — P1: image ingestion and native scene import

Missing: **upload new image bytes and publish their verified asset reference into a scene**, and **import a native `.excalidraw`/JSON scene including embedded images and supported app state**. `add_elements` can reference an already authorized image; neither it nor historical image download uploads files. `create_scene` accepts title only; it does not accept initial content, files or a folder (placement is separately composable with `move_scene`).

Evidence: [dashboard import](../../../src/frontend/src/components/dashboard/dashboard-header.tsx), [import parser](../../../src/frontend/src/lib/scene-import.ts), [browser upload lifecycle](../../../src/frontend/src/collab/assets.ts), [human/agent router](../../../src/backend/internal/delivery/http/router.go), [MCP creation schema](../../../src/mcp/src/server.ts). Human assets have upload capability/presign/finalize/view paths; agent routes have export/history reads and commands, not upload/finalize.

Seam: agent-specific asset grants preserving key identity, scene target, byte/MIME/digest bounds, ready-only finalization and current write authority; import normalizer plus bounded atomic publish or hidden staging transaction with exact retry. Reuse immutable-asset lifecycle rather than a raw storage URL or user-principal impersonation. Decide whether upload requires independent asset authority in addition to scene write; large file transport must not bypass MCP/body limits. Native import needs files/app-state handling unavailable in current element commands.

Proof: two keys; cross-key/scene/workspace file substitution; expired/revoked grant; wrong hash/MIME, oversized/invalid bytes; duplicate finalize and crash/retry cleanup; no visible half-import; fresh browser and clean editor show native elements/images; checkpoint/export bytes match. Concurrent candidate-lifecycle work is being edited by another worker and is not certified here.

### G03 — P1: durable canvas settings and element stacking order

Missing: **set canvas background/grid/theme state** and **change the existing element draw order** (bring forward/back/front/back). Current `ElementCommand` has only add/patch/delete/generated/presentation-order. `patch_elements.fields` changes element fields, not scene appState or the Yjs `order` array; saved slide order is a different array.

Evidence: [canonical canvas app keys](../../../src/frontend/src/components/whiteboard/excalidraw-wrapper.tsx), [browser scene diff](../../../src/frontend/src/collab/scene-diff.ts), [contracts](../../../src/packages/collab-contracts/src/index.ts), [command writer](../../../src/collab/src/commands.ts). Five supported durable app keys are `viewBackgroundColor`, `gridSize`, `gridStep`, `gridModeEnabled`, `theme`. This is a command/schema capability gap; individual native menu affordances were not browser-tested in this audit.

Seam: typed, allowlisted settings and order commands through the same scene-write bridge, expected sequence and receipt. Reordering must retain container-before-bound-text and frame invariants. Decide whether theme is intentionally persisted/shared or should remain personal; do not promise remote viewport control.

Proof: atomic rejection of unknown app keys, duplicate/missing/foreign order IDs and invalid binding order; exact retry/conflict; targeted/revoked/scope denial; independent browser reload preserves background/grid and visual overlap order. Patching `index` alone is not proof that authoritative Yjs order changed.

### G04 — P2: create a workspace

Missing: **create workspace**, offered by [workspace switcher](../../../src/frontend/src/components/workspace-switcher.tsx) / [workspace store](../../../src/frontend/src/store/workspace-store.ts) via `POST /workspaces`. List/get/rename/policy are implemented. No human workspace delete or transfer action was found in this router; do not invent one as a parity gap.

Seam: existing keys are bound to one existing workspace. Provisioning another workspace crosses that root boundary; it needs a separate account/provisioning grant or a deliberate human-only exception, not expanded `workspace:settings:manage` on an old key.

Proof: exact creation retry, owner assignment, no cross-workspace authority inheritance, quotas/name validation and revocation; fresh workspace picker. Workspace switching itself needs no server mutation tool.

### G05 — P1: workspace library workflow

Missing: **list/search libraries, read a revision, import a native library, export it, insert an item into a scene**. **Publish a new library revision** also exists in the client/Go API, but the current LibraryPanel does not expose a publish button. Shared collections are scene-link containers and do not cover libraries.

Evidence: [LibraryPanel](../../../src/frontend/src/components/library/library-panel.tsx), [library client](../../../src/frontend/src/lib/library-api.ts), [library routes](../../../src/backend/internal/delivery/http/handler/library_handler.go): `GET /workspaces/{id}/libraries`, `POST .../import`, `PUT .../{libraryId}`, `GET .../{libraryId}/revisions/{revision}`, `GET .../{revision}/export`, `POST /workspaces/{id}/scenes/{sceneId}/library-insertions`.

Seam: LibraryService currently requires a user principal (`libraryUser`). Add explicit agent library read/manage/insert authorization; preserve owner-only import/publish and editor-capable scene insertion, enabled-library policy, immutable revision selection, asset ownership, and writer sequence/receipt. Do not set an agent's UserID to the key creator.

Proof: two-key import/read/export/insert; missing scopes, disabled policy, cross-workspace library/assets and target denial; exact mutation retry and stale library revision/scene sequence; native image/binding remap, current-role loss/revocation, two fresh browsers. Native local library-file handling is not workspace-library parity.

### G06 — P1: browser activity feed coverage

Missing: **workspace feature-event feed and the corresponding scene feature-event feed**, including opaque paging and retained boundary. Existing `get_scene_activity` uses numeric collab sequence cursors and redacted committed scene activity through AgentBridge; it is not a wrapper around ActivityService's browser feed.

Evidence: [ActivityPanel](../../../src/frontend/src/components/activity/activity-panel.tsx), [activity client](../../../src/frontend/src/lib/activity-api.ts), [activity routes](../../../src/backend/internal/delivery/http/handler/activity_handler.go): `GET /workspaces/{id}/activity`, `GET /scenes/{id}/activity`; [agent bridge](../../../src/backend/internal/usecase/agent_bridge.go).

Seam: bounded agent projection of ActivityService with independent policy/current-access filtering and a documented privacy scope. Do not turn workspace discovery into permission to read all actors or private event payloads. Preserve distinction between collab activity and feature events.

Proof: comment/collection/library events visible only when authorized; hidden scenes/private collections excluded; pagination and retention boundary; role loss/revocation; workspace-wide versus scene-target key; two-key audit attribution. Do not translate opaque event cursors into scene sequence numbers.

### G07 — P1: live presentation host and audience control

Missing: **start/end live session, read live state/participants, issue/revoke presentation invite, join/wait/admit/deny/remove, navigate current live frame, transfer host, spotlight/unspotlight, lock/unlock audience view, send reactions, leave**. `reorder_presentation` changes saved deck order only; frame add/patch/delete already cover basic slide content.

Evidence: [host controls](../../../src/frontend/src/components/presentation/host-controls.tsx), [audience view](../../../src/frontend/src/components/presentation/audience-view.tsx), [live controller](../../../src/frontend/src/collab/live-presentation.ts), [presentation client](../../../src/frontend/src/lib/presentation-api.ts), [Go handler](../../../src/backend/internal/delivery/http/handler/presentation_handler.go). Go supports create/link/revoke/admit; most runtime controls are revisioned `presentation_*` socket messages, not REST methods.

Seam: explicit short-lived agent session/connection identity and host/audience grants across Go and collab runtime; optional agent-specific control endpoint validated by the same state machine. Scene-write authority alone must not grant host control or bypass waiting-room admission. Audience joins and device/browser presentation mode may warrant separately accepted exceptions. Notes/reveals are classified separately below.

Proof: two agents plus host/audience browsers; revision conflict, host transfer invalidating old host, admission isolation, wrong connection/session, disconnection/end/revocation, enabled-policy checks; audience follows correct frame/lock/spotlight and receives reactions. Saved order tests cannot prove any of this.

### G08 — P2: private collections and visibility changes

Missing: **create/list/read/update/delete a private collection, manage its scene set/order, change private/workspace visibility**. Agent create/update schemas accept name only and enforce workspace-visible containers. Human [collection dialog](../../../src/frontend/src/components/collections/collection-dialog.tsx) and [client](../../../src/frontend/src/lib/collection-api.ts) accept `visibility`.

Seam: private ownership currently derives from a human user in CollectionService. Decide whether agents own their own private collections or receive a specific user delegation; workspace owner is not blanket private-container access. Keep current shared collection scopes from silently acquiring personal-data access. Reuse feature revisions/receipts and per-scene admission.

Proof: private isolation between two users and two keys, visibility change/replay/conflict, access loss, tenant filtering, scene links grant no scene access, fresh sidebar/detail reload.

### G09 — P2: enterprise administration (four distinct contracts)

Feature-policy toggles such as `enterpriseIdentityEnabled` or `retentionEnabled` are already covered by `update_workspace_policy`; they do not implement these actions:

| Missing actions | Existing human API / frontend evidence | Likely authority seam and required verification |
| --- | --- | --- |
| Domain list, begin DNS challenge, verify, capture, revoke | [domain client](../../../src/frontend/src/lib/domain-api.ts), [domain settings](../../../src/frontend/src/components/enterprise/domain-settings.tsx); `/workspaces/{id}/domains` and `/{domainId}/{verify,capture,revoke}` | Separate owner-delegated domain authority; one-time challenge handling, exact retries, DNS recheck at capture, foreign claim/role loss/revocation. Never infer domain control from email. |
| Read/configure OIDC issuer/client/mode/public-link policy | [SSO client](../../../src/frontend/src/lib/sso-api.ts), [SSO settings](../../../src/frontend/src/components/enterprise/sso-settings.tsx); `GET/PUT /workspaces/{id}/sso` | Separate secret-write/admin boundary; sanitized reads, no secret export. Enforced mode requires existing recent-owner-auth and tested break-glass safeguards; an ordinary agent key cannot synthesize recent user assurance. Test provider failure, replay/revision, recovery and no credential leakage. Personal identity linking is G12. |
| SCIM credential status, create/rotate/revoke | [SCIM client](../../../src/frontend/src/lib/scim-api.ts), [SCIM settings](../../../src/frontend/src/components/enterprise/scim-settings.tsx); `GET/POST/DELETE /workspaces/{id}/scim/credential` | Explicit credential-management delegation or accepted human-only issuance. One-time token must never enter generic logs/audit or discovery. Test revoked old credential, owner protection, two-key/tenant denial, uncertain rotation. SCIM `/scim/v2` user/group APIs have their own IdP bearer and are not browser app actions or implicit agent authority. |
| Retention policy read, effects preview, schedule preview, place/release holds | [retention client](../../../src/frontend/src/lib/retention-api.ts), [retention settings](../../../src/frontend/src/components/enterprise/retention-settings.tsx); `/workspaces/{id}/retention/{policy,previews,schedule,holds}` | Separate retention authority; preserve preview-bound expected revision, exact receipt, seven-day delay and holds winning. Prove expiry/stale preview, pinned versions, legal holds, scope/revocation/tenant denial and fresh UI. Do not add hard purge: human UI/API contract disables it. |

### G10 — P2: agent credential lifecycle

Missing: **list key metadata, issue a scoped/scene-target key, revoke a key** through MCP. These are real actions in [AgentSettings](../../../src/frontend/src/components/collaboration/agent-settings.tsx) and signed-in `GET/POST /workspaces/{id}/agent-keys`, `DELETE .../{keyId}`. The scope-selection UI now includes all 20 domain scopes; this is not a missing checkbox finding.

Seam: credential delegation is a separate authority root. If implemented, require a reviewed delegation grant with scope/target attenuation and explicit descendant/revocation rules; never let `workspace:settings:manage` mint arbitrary keys. An owner-accepted human-only bootstrap/issuance exception is reasonable but has not been accepted by this audit.

Proof: no self-escalation, target widening or resurrection after revocation; secret shown once and absent from metadata/logs; independent-key revocation; owner-role loss; browser metadata refresh. Self-revocation versus revocation of another key must be specified.

### G11 — P2: notifications and owner comment moderation

Missing notifications: **list/page inbox, inspect unread state and mark a notification read** (`GET /notifications`, `POST /notifications/{id}/read`), as used by [NotificationInbox](../../../src/frontend/src/components/comments/notification-inbox.tsx) and [comment client](../../../src/frontend/src/lib/comment-api.ts). NotificationService accepts a user ID and creates notifications for users; an agent key is not the owner's inbox identity. Decide between agent-owned subscriptions/inbox and explicit personal delegation. Prove two-principal isolation, current comment authority, revoked/disabled policy, exact mark-read retry, deep-link safety and retention paging.

Missing moderation: **redact another author's message as workspace owner**. [CommentPanel](../../../src/frontend/src/components/comments/comment-panel.tsx) displays Redact for `message.mine || principal.owner`; Agent principals have no owner identity and existing delete/edit tools operate on their own authored messages. Keep ordinary `comment:write` unchanged; add reviewed moderation authority or an accepted human-only exception. Prove two-key authorship, ordinary-key denial, dedicated moderator allow/deny, expected revision, tombstone/event attribution, and fresh browser rendering. Resolve/reopen, create/reply and own-message edit/delete are already covered.

### G12 — P2 decision: user/guest identity consumption

No agent path exists for **password sign-in/logout session handling, invitation accept/register, guest password challenge/session exchange, OIDC begin/exchange or “Link my identity.”** Evidence: [App](../../../src/frontend/src/App.tsx), [collaboration client](../../../src/frontend/src/lib/collaboration-api.ts), [SSO client](../../../src/frontend/src/lib/sso-api.ts), [router](../../../src/backend/internal/delivery/http/router.go). Listing members/creating invites does not implement accepting an invitation.

These bind a person, public bearer or provider subject rather than the issuing owner's agent principal. Recommend documenting user-controlled identity/consent exceptions, not passing passwords or arbitrary user sessions through existing MCP tools. If delegated consumption is required, design a separate identity flow and prove credential redaction, subject/email binding, single-use/expiry, no owner escalation, current revocation and session isolation. No such owner exception is established by this audit.

### G13 — P3 decision: browser session, media and local recovery

Missing as MCP actions: **people/presence observation, follow/unfollow, cursor/viewport control; join/mute/unmute/leave voice and resume blocked audio; start/stop/view screen share; local presentation enter/exit/next/previous; undo/redo my edit; export unsent recovery; retry browser connection/uploads**. Evidence: [collaboration toolbar](../../../src/frontend/src/components/whiteboard/collaboration-toolbar.tsx), [screen-share panel](../../../src/frontend/src/components/whiteboard/screen-share-panel.tsx), [scene controls](../../../src/frontend/src/components/whiteboard/scene-controls.tsx), [presentation store](../../../src/frontend/src/store/presentation-store.ts), and `collab/{presence,follow,voice,screen-share,undo,offline-store}.ts`.

These are not all server business operations: microphone/display capture requires device/user permission, undo has a local origin stack, and recovery contains unsent browser state. Ordinary export cannot recover another browser's pending queue. Recommend an explicit exception per class, with optional read-only room status or agent-session follow/control under its own grant. A compensating patch is not “undo my edit.” Any implemented control needs session identity, admission/capacity/current authority, two-client disconnect/revocation and device-consent proof; never operate an arbitrary user's browser session.

## Product extensions and existing limits, not absent-tool findings

- **Speaker notes, reveals/animations, semantic slide composition, slide-only links/embed**: the design mentions these as future work, but no corresponding persisted schema/working frontend action was found; the presentation format guide explicitly says notes, reveals and semantic composition are unimplemented. Treat as product-plus-MCP design work (P3 until separately prioritized), not five existing human APIs waiting for wrappers. Current scene public links and presentation invite links are distinct and real.
- **Binding-aware transforms**: coordinates, dimensions, angle, groups, bindings, frame membership, links, lock and styles are already patchable native fields. No dedicated high-level transform tool exists; atomic bound-text/arrow reflow, frame move and layout-preservation proof remain a semantic/ergonomic gap. Do not list basic move/resize/style/group as completely unavailable merely because their UI verb lacks a tool name.
- **Web embeds**: import explicitly rejects `embeddable`; native schema excludes it. This is a product limitation, not an omitted MCP frontend action.
- **Legacy folder restore**: `restore_folder` exists but refuses unproven legacy cascade provenance. Record an intentional safety limit/human handling, not a missing restore tool. Legacy history images likewise remain unavailable unless their bytes have verified immutable ready pins.
- **Scale and rendering**: `get_scene` caps 500 elements/256 KiB; bounded content search provides locators beyond that limit. Frame screenshots and `check_layout` exist. Image-heavy/nested-frame/text overflow quality, large-scene completeness, external-agent cards and production canaries still need specific evidence; they are not additional discovered names. No in-chat card UI was established as an existing frontend route here.
- **Provider AI actions**: [AI panel](../../../src/frontend/src/components/whiteboard/ai-command-panel.tsx) and [AI store](../../../src/frontend/src/store/ai-store.ts) call `/ai/chat`, `/ai/generate-diagram`, `/ai/to-code`, `/ai/plan-figure`. MCP `generate_diagram` is a typed native compiler, not that provider endpoint. Exact provider invocation parity is absent (P2 decision); agents can already author native figures through tools, which is different from invoking the configured in-app provider. If required, add explicit provider budget/data scope, no secret return, bounded image/prompt handling, and separate plan from confirmed sequence-fenced apply. Prove provider failure, costs/limits, no mutation from plan and no stale apply; otherwise obtain an exception for using the agent's own reasoning.

## Implementation and acceptance gates

For each selected gap, first approve the authority/identity decision and record a bounded contract in its existing or new detail design. Extend Go agent service/routes and audit constraints before MCP schema/adapter wiring; reuse the existing usecase/writer where it represents agents correctly. No generic HTTP proxy, SQL, user impersonation, browser shortcut or service-wide bearer.

Every implemented write needs exact-request receipts or a documented absolute-state rule, live key/scope/target/role rechecks even on replay, conflict behavior, and correlated Go plus adapter metadata-only audit. Read paths need response/paging bounds, secret minimization and current access. A Go route alone, a discovery name, or a passing mock does not prove behavior.

Minimum closure proof: two independent keys and users with owner/editor/viewer access; least-scope and scope independence; scene/tenant denial; disabled policy; owner-role loss/revocation; changed-payload/stale-revision/concurrent-writer cases; both audit layers; fresh independent browsers for durable writes. Add provider/object-store/socket/device-specific checks from the gap rows. Record implemented, locally verified, production-verified and explicitly excepted separately. No app-wide percentage or “done” claim is justified until the denominator and exceptions are owner-accepted.

Production acceptance remains the frozen source `prod-<semver>` → immutable digest → `homelab-ops` contract, including protected runner/token/tag/rule checks. This audit performs no release action and requests no second delivery tag.

## Verification performed and limits

**PASS — focused transport discovery**, run from `<checkout>/src`:

```sh
rtk proxy ./node_modules/.bin/vitest run mcp/src/server.test.ts -t 'initializes, discovers tools|initializes and discovers tools in a subprocess'
```

Result: 1 test file passed; **2 passed, 26 skipped**, exit 0. The HTTP test imports source `server.ts`, checks the exact 72-name set, calls a fixture-backed route and rejects revoked discovery. The stdio test launches existing `mcp/dist/stdio.js` and asserts 72. No rebuild was performed; this does not certify every existing dist module against source.

**PASS — supplementary built-server discovery**: from `<checkout>/src`, `rtk proxy node --input-type=module` imported `createMcpServer` from `./mcp/dist/server.js`, SDK `Client` and `InMemoryTransport`, connected a linked transport pair, supplied a fixture `authenticate`, called `client.listTools()`, and closed client/server. Returned **72 tools, 72 unique**, matching the inventory above. No real credential, production API or mutation used.

**PASS — source cross-check**: traced the browser route switch/action clients, human router and registered handlers, agent route registrations, domain scopes, key/current-authority methods, Go audit map, MCP schemas/dispatch and writer command union. Missing capability means no intentional path in these inspected surfaces; it does not establish a live exploit or failed runtime invocation.

**PASS — note validation**: `rtk proxy python3 -` checked each inventory row's declared count, the 72 unique names against the exact source discovery-test set, all **70 relative links**, final newline and trailing whitespace. `rtk proxy sh -c 'git diff --check; wc -l docs/work/verification/2026-12-06-app-wide-mcp-gap-audit.md'` reported no diff whitespace errors. The explicit Python whitespace check also covered this untracked note. Read-only `git branch --show-current`, `git rev-parse HEAD` and `git status --short` confirmed the requested branch/HEAD and this note alongside ongoing changes from other workers. Only this note was written by this task.

**SKIPPED — broad Go/frontend/MCP/real-stack/UAT suites and production/owner-supplied external-agent canaries**: this task changes documentation only. The focused discovery checks prove the count; acceptance tests for each proposed capability remain work listed above. Existing evidence links are prior reports, not tests rerun by this audit.

## Documentation and ownership review

Internal documentation change: this note only, per explicit user ownership. Design/context/backlog/architecture/audit evidence inconsistencies are recorded rather than edited. Public human and AI-agent surfaces need future coordinated reconciliation (`docs/user/agents.md`, public `docs/mcp.md`, `llms.txt`, architecture); they were intentionally not edited because this audit neither changes runtime behavior nor owns those files. No ADR is created: proposed authority seams are not adopted decisions. Release notes and public API/schema need no changes for an audit-only artifact.

Review checklist: exact branch/HEAD and concurrency boundary recorded; 69/71/72 stages reconciled; all discovered tools partitioned; existing actions distinguished from product proposals/session state; priorities marked recommendations; every omission includes authority and proof; no runtime or release success inferred from discovery; no commit. Concurrent files observed included version-asset design/domain/migration work and a separate plugin gap audit; none was reverted or modified by this task.
