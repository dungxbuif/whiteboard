---
artifact_type: changelog
id: CHANGELOG
status: active
owner: shared
human_fields: [release_approval]
ai_fields: [change_entries, linked_releases]
shared_fields: [status]
---

# Changelog

## prod-0.0.3

- Whiteboard runs on VM100 Swarm. Presigned asset PUT and GET use the public
  HTTPS storage origin. The release verified clean schema 29, all five services,
  and the public route. [Release evidence](2026-11-19-whiteboard-gitops.md).

## Unreleased

- Agent feature activity candidate (2026-12-06): independent `activity:read` exposes retained workspace and scene feature feeds with opaque paging, live owner/target/policy checks and dual audit. Migration `000070` guards audit rollback. Two independent agents and owner/editor browsers passed a real-stack feed, pagination, denial and revocation check; production and owner-agent acceptance remain. [Proof](../work/verification/2026-12-06-agent-feature-activity.md).

- Agent raster upload candidate (2026-12-06): two scoped MCP tools stage and finalize verified PNG/JPEG/GIF/WebP bytes, and `add_elements.files` inserts native images with ready asset references atomically. Migration `000069` records agent upload provenance and guards audit rollback. Two-agent/two-browser real-stack upload, export, checkpoint, malformed-byte and revocation checks passed locally. Production and owner-agent acceptance remain. [Proof](../work/verification/2026-12-06-agent-image-upload.md).

- Agent checkpoint restore candidate (2026-12-06): `restore_scene_version` uses independent scene-targeted `version:restore`, exact scene sequence and durable request replay. The writer pins the pre-restore scene and attributes the new receipt and events to the agent. Migration `000068` guards audit rollback. Go, collab, MCP, UI and two-agent/two-browser real-stack checks pass locally; external owner-agent and production acceptance remain. [Proof](../work/verification/2026-12-06-agent-version-restore.md).

- Integrated library catalog candidate (2026-12-06): owners can browse and install three reviewed Network elements from the Libraries panel; editors can insert them into an edited scene. Four scoped MCP tools cover catalog/metadata/install and agent scene insertion under independent `library:read`, `library:manage` and `library:insert`. Real-stack two-key catalog and agent collaboration receipt/replay/revocation cases passed locally. Migration `000067` adds insertion audit with guarded rollback. Router JSON binding, PNG export, fresh editor reload, two-agent conflict and human/agent overlap passed. Dashboard uncertain retries keep the original request ID and sequence; a real browser response-loss test confirmed one durable insertion. Image-backed catalog acceptance and production release remain open. [Design](../work/tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md).

- Catalog MCP adapter candidate (2026-12-06): `list_catalog_library_items`,
  `install_catalog_library_item` and `list_workspace_libraries` use strict bounded
  inputs and independent library scopes. [Slice proof](../work/verification/2026-12-06-mcp-catalog-slice.md).
  This records the earlier adapter-only checkpoint; the integrated status is above.

- Agent checkpoint metadata candidate (2026-12-06): `update_scene_version` lets a scene-targeted `version:manage` agent relabel or pin a checkpoint at an exact metadata revision without changing scene content. Full Go/MCP and two-agent/two-browser tests pass locally; restore and production acceptance remain. [Proof](../work/verification/2026-12-06-agent-version-metadata.md).

- Agent checkpoint capture candidate (2026-12-06): `create_scene_version` saves an immutable manual checkpoint under independent, scene-targetable `version:manage`, exact sequence and agent attribution. Migration `000063` guards audit and agent-created rows on rollback. Local two-agent MCP→Go→Node/PostgreSQL and owner/editor History/reload pass; metadata edits, restore and production acceptance remain. [Proof](../work/verification/2026-12-06-agent-version-create.md).

- Agent checkpoint diff candidate (2026-12-06): `diff_scene_version` pages semantic checkpoint versus current-scene changes with independent `version:read` and `scene:read`, sequence fencing and migration `000059` audit. A real MCP→Go→collab/socket test passed with two agent keys; checkpoint create/metadata/restore, owner-agent and production acceptance remain. [Proof](../work/verification/2026-12-06-agent-version-diff.md).

- Historical version image identity guard (2026-12-06): the human history read now refuses an image URL when its asset ID or MIME differs from the checkpoint's file reference, avoiding a wrong image after file ID reuse. Local red/green service proof passed; immutable historical image bytes and MCP asset delivery remain open. [Design](../work/bugs/WB-VERSION-ASSET-MISMATCH/DETAIL_DESIGN.md).

- Historical scene JSON MCP candidate (2026-12-06): `get_scene_version` returns a five-minute same-key artifact under independent `version:read`, with Go authority/hash recheck and migration `000055`. Go, MCP grant/key isolation, live MCP→Go→PostgreSQL artifact and full suites pass locally. Historical image bytes, diff/create/restore and production acceptance remain. [Design](../work/tickets/WB-MCP-VERSION-CONTENT/DETAIL_DESIGN.md).

- Agent share-link Unicode validation (Task B, 2026-12-06): a dedicated Go DTO explicitly validates the established 6–72 UTF-8 byte password limits. Focused tests cover Unicode boundaries, exact HTTP method/body and real public-session password exchange. No production release. [Evidence](../work/bugs/WB-MCP-SHARE-UNICODE/DETAIL_DESIGN.md).

- Workspace library Import role correction (2026-12-06): only owners see Import in the canvas and dashboard. Editors retain browsing, exporting and insertion. Local two-role browser/API checks pass; production acceptance remains. [Proof](../work/verification/2026-12-06-library-import-role.md).

- Frame screenshot MCP candidate (2026-12-06): `screenshot_frame` exports one live native frame as exact-size SVG or PNG under `scene:export`, with a five-minute principal-bound download and captured revision. Local renderer/service and focused MCP→Go→PostgreSQL checks pass. Nested/image-heavy, two-browser and production acceptance remain. [Proof](../work/verification/2026-12-06-frame-screenshot.md).

- Native chart/table MCP candidate (2026-12-06): `create_chart` draws nine editable chart forms and `create_table` draws native bound cells. Both use one scoped durable command, preserve source/fingerprints through Yjs, and refuse to overwrite a manually edited mark without explicit override. Go audit migration `000046` and authenticated JSON schema resources accompany the tools. Local diagram-kit 120/120 and MCP→Go→collab three-key tests pass; browser visual/export, capacity and production acceptance remain. [Design](../work/tickets/WB-PLUS-CHART-TABLE/DETAIL_DESIGN.md).
- Agent canvas-settings candidate (2026-12-06): `set_canvas_settings` patches the five existing durable app-state keys through the signed scene writer under `scene:write`, exact sequence and replay receipt. Two keyed agents and live owner/editor browsers with canvas sampling pass locally; production and external-agent acceptance remain pending. [Design](../work/tickets/WB-MCP-CANVAS-SETTINGS/DETAIL_DESIGN.md).
- Agent element-order candidate (2026-12-06): `reorder_elements` sets the complete canonical native draw order through the signed scene writer under `scene:write`, exact sequence and replay receipt. Migration `000061` guards existing audit rows on rollback. Two keyed agents and live owner/editor browsers prove visual overlap and reload locally; broad suite and production acceptance are tracked in [proof](../work/verification/2026-12-06-agent-element-order.md).
- Large-scene relative draw-order candidate (2026-12-06): `move_element` moves a native element or container block with one target and optional anchor ID. Migration `000062` guards audit rollback. Local tests cover a 30,000-element durable scene and two independent MCP keys; bounded candidate validation and a 15-second signed decision lifetime support the larger scene. Two-browser overlap/reload passed; production acceptance remains tracked in the [design](../work/tickets/WB-MCP-ELEMENT-ORDER-LARGE/DETAIL_DESIGN.md).
- Agent saved slide order candidate (2026-12-06): `reorder_presentation` stores a complete live-frame permutation through one scene-write command and exact-sequence receipt. Go audit migration `000047` guards rollback after use; version-2 presentation format guidance documents the tool. Local Go/collab/MCP suites and a two-agent/two-fresh-browser Present flow pass. Live presentation controls, notes/reveals, owner-agent acceptance and production promotion remain. [Proof](../work/verification/2026-12-06-agent-presentation-order.md).
- Agent key page parity candidate (2026-12-06): owner UI now offers the existing collection, folder and duplicate scopes, enforces workspace-wide versus scene-targeted selection, and requires export alongside duplicate. A UI-issued key completed collection, folder and scene-copy MCP calls in a disposable real-stack browser test. No backend scope or schema changed. [Proof](../work/verification/2026-12-06-agent-key-ui-scope-parity.md).

- App-wide MCP candidate (2026-12-05): `list_folders` and `move_scene` expose audited folder navigation/scene placement; pinned Excalidraw CLI 1.3.0 adds `check_layout` for revision-bound diagnostics under `scene:export`. Local Go/MCP and multi-agent tests pass; broader dashboard control and production acceptance remain open. [Verification](../work/verification/2026-12-05-layout-check-integration.md).

- Embedded figure assistant candidate (2026-12-05): editors can ask the AI panel for a matrix, threshold, funnel or causal loop, review the typed plan and apply native elements to the board. Stale previews disable Apply. Server-side AI configuration remains required. Local tests/build pass; no production release or live provider acceptance yet. [Guide](../user/diagram-catalog.md) · [proof](../work/verification/2026-12-05-embedded-figure-agent.md).

- Native explanatory figure candidate (2026-12-05): MCP's existing diagram tools now discover and generate editable matrix 2×2, threshold, funnel and causal-loop figures from bounded typed data. A dry run previews native elements; a scoped write uses the durable scene command. Local compiler, pinned browser and live Go/Node/PostgreSQL tests pass. [Catalog](../user/diagram-catalog.md) · [verification](../work/verification/2026-12-05-native-explanatory-figures.md). Production release remains pending.

- Whiteboard MCP release candidate (2026-12-05): `add_elements` adds complete native shapes and frames through the scoped durable writer. Authenticated per-type JSON schemas and a frame-child example guide agents. Agent-created `frame` slides preserve older implicit order and append atomically; Go audit migration `000030` retains the new operation history, and both Go and adapter audit classify the tool. Local MCP/Go/Node/browser tests pass; production deployment remains pending.

- Dashboard management VM100 release (2026-10-21): migration `000029` is clean
  at version `29`; five services, public health, root, and scene deep-link
  shells passed after preserving and restoring one ambiguous legacy hidden
  scene. Credentialed role/provider/media canaries remain operator follow-up.
  [Release note](2026-10-21-dashboard-management-vm100.md).

- Dashboard management release candidate (2026-10-21): owners can rename
  workspaces; owners/editors can rename and move folders and move or duplicate
  scenes with current durable content. Collections now explains disabled
  workspace policy and offers Retry for transient failures. An authenticated
  scene projection route supports current v2 copies with `Cache-Control:
  no-store` on all responses. Local Go, frontend, build and dashboard browser
  checks pass. Production deployment evidence is recorded in the release note;
  credentialed disposable-user UAT remains pending.
  [User guide](../user/dashboard.md), [local evidence](../work/verification/dashboard-management-2026-10-21.md).

- Planning only (2026-10-20): [enterprise programme](../superpowers/plans/2026-10-20-enterprise-parity.md)
  covers comments/guests, screen/live presentation, activity, versions,
  libraries/collections, domain/SSO/SCIM/retention and full-canvas floating
  controls in 22 draft tasks. No enterprise runtime feature has shipped.

- Collaboration v2 is deployed on VM100 from `772d3ea`: the custom authenticated `/collab/` WebSocket is the only realtime path; legacy Socket.IO is removed. Backup/restore, secrets, frozen Linux/amd64 images, migration13, public deep-link/S3/MCP/denial/log, Docker DNS restart/replay, authenticated TURN allocation, controlled reboot recovery and Compose tmpfs correction are recorded in the [release note](2026-10-19-collaboration-v2.md). Public share/invite/roles, native MCP write/export, browser voice/media and mobile/keyboard canaries remain before sign-off.

- Access UI C2 (merged and reviewed): invitations, independent public links, membership/override controls, scoped agent keys, role-aware controls and stable scene/settings routes. Workspace, folder, Starred, Trash and search navigation work from Settings; original dashboard styling and native scene styling remain.

- Durable runtime B2 (deployed): custom authenticated WebSocket service, transactional Yjs updates/receipts, permission invalidation, bounded sync, lossless promotion checkpoints and HTTP writer fencing. Browser integration passes local real-stack acceptance and authenticated production save/reload. [Protocol](../architecture/collaboration-protocol.md).

- Agent access D1 (merged and reviewed): workspace-bound scoped keys, HTTP/stdio MCP discovery and scene tools, plus an owner settings component. Native mutation/export pass local real-stack acceptance. Calls receive correlated metadata-only audit, including malformed HTTP/stdio tool requests. [Agent guide](../user/agents.md).
- Scoped assets A4 (merged and reviewed): current scene authority, private signed mutation decisions, guest asset audit and bounded TURN credentials. Asset URL deadlines survive database/signing delays, compatible uploads can renew without duplicate metadata, and native S3 paste/reload/recovery passes locally; conflicting metadata returns 409. [Assets guide](../user/scene-assets.md).

- Dependency patch subset (merged): verified Axios, NanoID, lodash-es, PostCSS and Vitest updates with unchanged dashboard goldens. Remaining frozen-artifact reachability checks are documented in [triage](../work/verification/collaboration-dependencies.md).
- Public links A3 (deployed): independent view/edit links, scoped guest sessions, separate room credentials, current permission checks and renewal. Browser/runtime integration passes locally; the public share UI renders in production and full guest mutation/revocation proof remains.

- Diagram catalog D2 (merged and reviewed): 19 native editable diagram presets, deterministic layout and explicit supported Mermaid subset. Forty-one compiler/validation tests and local renderer/export integration pass. [Catalog](../user/diagram-catalog.md).
- Protocol B1 (merged and reviewed): strict binary framing and native scene schemas, isolated Yjs candidate validation with bounded resources, malformed/history checks. Durable server/browser integration passes locally. [Evidence](../work/verification/collaboration-v2.md).
- Invitations A2 (merged and reviewed): owner-created single-use seven-day links, email-bound acceptance and atomic account/default workspace provisioning. Existing account passwords are preserved. [Guide](../user/collaboration.md).

- Access A1 (merged and reviewed): current workspace/scene role enforcement, short public aliases retaining UUID links, owner-only membership controls, scene asset isolation and transactional ACL invalidation. Bounded request reads prevent a stalled client from holding authority and blocking revocation. [Evidence](../work/verification/collaboration-v2.md).

- Dashboard C1 (deployed): ported original dashboard colors and layout; responsive navigation, scoped light/dark portals, native previews and validated scene import. Public desktop/deep-link/settings checks pass. [Guide](../user/dashboard.md), [verification](../work/verification/collaboration-v2.md).

- Historical planning entry (2026-10-16): approved collaboration-v2/legacy-dashboard design and prepared [five implementation plans](../superpowers/plans/2026-10-16-collaboration-v2.md), covering ACL, durable Yjs, scoped MCP and editable diagrams. Current implementation state is recorded above.

- Release candidate: [Whiteboard VM100 — 2026-10-15](2026-10-15-whiteboard-vm100.md). Automated checks and live public-share verification passed; human secret-rotation, backup/restore, rollback, voice, and AI gates remain documented in the release checklist.
- Temporarily switched interactive authentication to email/password login and added the backend `userctl` CLI for user creation and password rotation. Google OAuth is no longer wired into the runtime routes or required environment.
- Added authenticated scene deep links at `/w/{workspaceId}/scenes/{sceneId}` and enforced workspace-owner authorization for every workspace-scoped API route; public shares remain under `/p/{token}`.
- Reauthenticated Socket.IO handshakes with the session JWT and restricted realtime room joins to the owning workspace.
- Upgraded the frontend compiler to TypeScript 7.0.2.
- Fixed public share rendering for persisted scenes whose Excalidraw collaborator state was JSON-serialized; the viewer now normalizes it before hydration.

## Field Ownership

- Human owns release approval.
- AI maintains change entries and links to release notes.

All notable changes should be recorded here.

## [Unreleased]

### Added

- Embedded Excalidraw editor with workspace-scoped scene creation, opening, rename, star, trash, and responsive canvas UI.
- Debounced last-write-wins scene persistence with visible save status and stale-response protection.
- Workspace-scoped search across folders and scenes, plus Starred and Trash dashboard views with restore actions.
- Email/password login with backend-issued JWT sessions, default workspace creation, and the `userctl` provisioning/password-rotation CLI; legacy Google identity columns remain only for migration compatibility.
- Frame-based presentation mode with persisted slide order, slide navigator,
  reorder controls, animated navigation, and keyboard shortcuts.
- Public read-only scene links with revoke controls, optional bcrypt password
  protection, share dialog, and `/p/:token` viewer.
- Authenticated Socket.IO scene rooms with presence, cursor, scene sync, and
  WebRTC voice signaling; production TURN uses short-lived credentials from an
  external Coturn relay on the Homelab gateway.
- Production Docker Compose bundle with migration gating, backend/frontend
  images, nginx API/WebSocket proxy, and external TURN configuration.
- OpenAI-compatible AI proxy endpoints for chat, text/image-to-diagram, and
  diagram-to-code, defaulting to DeepSeek, plus the in-canvas AI command panel
  and code preview.

## [1.1.1] - 2026-06-07

### Changed
- **Debugging Standards Enhancements**: Upgraded `docs/standards/DEBUGGING.md` to include 5 major proactive bug-fixing practices for AI agents. The detailed rationale for these changes is as follows:
  - **Assess Impact (Blast Radius Analysis)**:
    - *Problem:* Fixing a local bug in a shared library or core utility can cause a chain reaction, breaking multiple other features.
    - *Solution:* Added a mandatory `Assess Impact` phase before implementing fixes, requiring agents to find references and verify that the proposed change will not break dependent features.
  - **Horizontal Fix & Proactive Search**:
    - *Problem:* Fixing a single instance of a bug (e.g., a missing null check) often leaves similar undiscovered vulnerabilities elsewhere in the codebase.
    - *Solution:* Added a `Proactive Search` phase. After fixing the local bug, agents must scan the entire codebase for the same problematic pattern and address it proactively.
  - **Telemetry First for Opaque Bugs**:
    - *Problem:* The previous standard mandated blocking a bug if it could not be reproduced locally, which could stall progress on environment-specific production issues.
    - *Solution:* If a bug lacks local reproduction steps but occurs in higher environments, the agent must create a PR/Ticket to add Telemetry/Logs/Tracing to gather data before marking it as blocked.
  - **Strict Red-Green Testing**:
    - *Problem:* Writing regression proofs after the fix or without explicit validation can lead to tests that always pass, providing a false sense of security.
    - *Solution:* Enforced strict Red-Green testing. The regression test MUST be written and fail (Red) with recorded output *before* any fix code is written, ensuring the test is actually catching the bug.
  - **Anti-Patterns Documentation (Post-mortem)**:
    - *Problem:* Valuable knowledge gained from complex architectural bugs is often lost after the fix is merged.
    - *Solution:* Required documenting root causes and gotchas as *Anti-Patterns* during the Reconcile phase so future agents avoid repeating the same mistakes.

## [1.1.0] - 2026-06-05

### Added
- **Feedback Intake Flow**: Added `PHASE 0: FEEDBACK INTAKE & TRIAGE` to the Agent Lifecycle.
- **Feedback Funnel**: Created `docs/work/FEEDBACK_LOG.md` to serve as the raw intake funnel for all user feedback before entering the backlog.
- **Feedback Template**: Created `docs/templates/FEEDBACK.md` for deep-dive analysis of complex user feedback.
- **SDD Template**: Added `docs/templates/SDD.md` (Software Design Document) to track high-level system architecture and required its synchronization upon detail design changes in `DOCS.md`.

### Changed
- **Triage Types**: Allowed triage types for user feedback in `WORKFLOW.md` now explicitly include `Enhancement`.
- **Detail Design Revamp**: Revamped `docs/templates/DETAIL_DESIGN.md` structure. It now integrates visual components (Architecture Overview, Execution Flow, API & Data Model Design, Security) while retaining strict Harness lifecycle metadata and reconciliation rules.
- **Agent Rules**: Updated `AGENTS.md` (Rule 9: Completion Rules) to strictly enforce writing framework and user-facing changes to `CHANGELOG.md`.
- **Docs Guide**: Updated `docs/README.md` to include the new templates and feedback intake funnel.

## [1.0.0] - 2026-06-05

### Added
- Initial SDLC agent framework scaffold.
