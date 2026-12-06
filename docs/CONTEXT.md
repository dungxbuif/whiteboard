---
artifact_type: context
id: CONTEXT
status: active
owner: shared
updated: 2026-11-19
---

# Context

## Current Focus

- **Integrated library catalog and insertion candidate (2026-12-06):** 82 local MCP tools now include reviewed catalog list/install, workspace metadata read and scoped scene insertion. Owner/editor browser insertion, two-key MCP catalog authority and an MCP→Go→Node agent insertion receipt/replay/revocation case passed on disposable infrastructure. [Design and remaining acceptance](work/tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md). Router PNG export, fresh editor reload and a human/agent write overlap passed. The dashboard now keeps the original request ID and sequence when retrying after a lost response; a real browser response-loss probe verified one durable insertion. Image-backed catalog acceptance and production remain open.

- **MCP catalog adapter slice (2026-12-06):** three bounded tools forward catalog list/install and workspace library metadata to agent-only routes with library read/manage audit scopes. Adapter proof and integration limits are recorded in the [slice note](work/verification/2026-12-06-mcp-catalog-slice.md). This records the earlier adapter-only stage; the integrated status is above.

- **App-wide MCP and immutable image lifecycle (2026-12-06):** the current local candidate exposes 87 tools; the dated 72-tool baseline and remaining controls are in the [capability audit](work/verification/2026-12-06-app-wide-mcp-gap-audit.md). Agent image upload/import has signed PUT, verified finalize, atomic native insertion and migration `000069`; [proof](work/verification/2026-12-06-agent-image-upload.md). New `activity:read` exposes the workspace and scene feature feeds independently from canvas history, with two-agent/two-browser proof and migration `000070`; [proof](work/verification/2026-12-06-agent-feature-activity.md). The [plugin audit](work/verification/2026-12-06-plugin-integration-gap-audit.md) separates installed native tools from candidates; the [official SVG converter probe](work/verification/2026-12-06-svg-converter-compatibility-probe.md) rejects direct integration due obsolete schema and silent text loss. Migration `000058` and the maintenance loop retire abandoned image candidates and expired staging keys. Live presentation, account workflows, broader plugin adapters, owner-supplied agent and protected production acceptance remain.

- **Excalidraw ecosystem recheck (2026-12-06):** the [primary-source inventory](work/verification/2026-12-04-excalidraw-integration-inventory.md) now distinguishes published SDK/CLI/MCP/SVG and external vault/IDE integrations from a marketplace still marked Coming soon. Native library-file import is already local; broader catalog, converter and source adapters still need bounded compatibility tests. No additional plugin was installed by this research.

- **Task B share-link Unicode guard (2026-12-06):** dedicated agent DTO enforces the existing 6–72 UTF-8 byte password bounds. Focused handler, exact HTTP adapter and disposable PostgreSQL regressions pass; no usecase/hash/lock/audit or version-history changes. Local commit only; controller integration and release remain separate. [Evidence](work/bugs/WB-MCP-SHARE-UNICODE/DETAIL_DESIGN.md).

- **Workspace library role correction (2026-12-06):** Canvas and dashboard now show Import only to owners; an editor can still insert a shared item. Real browser owner/editor contexts and backend 403 proof pass locally, with scene sequence advancing on editor insertion. [Proof](work/verification/2026-12-06-library-import-role.md). Protected production canary remains.

- **Durable canvas settings through MCP (2026-12-06):** the 74th local tool, `set_canvas_settings`, patches five existing shared app-state keys through the signed collaboration writer. Two independent agent keys and live owner/editor browsers with rendered canvas sampling and reload pass locally; external owner-agent and production acceptance remain. [Design](work/tickets/WB-MCP-CANVAS-SETTINGS/DETAIL_DESIGN.md) and [proof](work/verification/2026-12-06-agent-canvas-settings.md).
- **Native element draw order through MCP (2026-12-06):** tool 75, `reorder_elements`, sets every canonical element ID exactly once under the signed scene writer. Two agents and live owner/editor browsers prove actual overlap order and reload locally. The complete-list interface is complemented by `move_element` for larger scenes; owner-agent and production acceptance remain. [Design](work/tickets/WB-MCP-ELEMENT-ORDER/DETAIL_DESIGN.md) and [proof](work/verification/2026-12-06-agent-element-order.md).
- **Large-scene relative draw order (2026-12-06):** tool 76, `move_element`, moves one block with a bounded ID and optional sibling anchor. A disposable 30,000-element PostgreSQL scene, two MCP keys and live two-browser overlap/reload pass locally. Candidate validation uses a fixed 512 MiB worker heap and six-second deadline; signed mutation decisions last at most 15 seconds. Large-scene lock contention, owner-agent and production acceptance remain. [Design](work/tickets/WB-MCP-ELEMENT-ORDER-LARGE/DETAIL_DESIGN.md) and [proof](work/verification/2026-12-06-agent-element-move.md).
- **Agent checkpoint capture (2026-12-06):** tool 77, `create_scene_version`, captures an immutable checkpoint under scene-targeted `version:manage` without advancing scene sequence. Local Node, two-key MCP→Go→Node/PostgreSQL and two-browser History/reload proof pass; later metadata edit is tool 78. Agent restore now has a separate local candidate; external owner agent and production acceptance remain. [Design](work/tickets/WB-MCP-VERSION-CREATE/DETAIL_DESIGN.md) and [proof](work/verification/2026-12-06-agent-version-create.md).
- **Agent checkpoint metadata edit (2026-12-06):** tool 78, `update_scene_version`, changes label or pin at an exact metadata revision using `version:manage`; it does not alter checkpoint content or scene sequence. Full Go/MCP suites, two-key real-stack revision/retry/audit and two-browser History/reload pass locally. [Design](work/tickets/WB-MCP-VERSION-METADATA/DETAIL_DESIGN.md) and [proof](work/verification/2026-12-06-agent-version-metadata.md). Agent restore now has a separate local candidate; external owner agent and production acceptance remain.
- **Agent checkpoint restore (2026-12-06):** tool 83, `restore_scene_version`, uses independent scene-targeted `version:restore`, exact sequence and durable request replay. Two agents, two live browsers, pinned recovery, JSON/PNG export, audit, revocation and reload pass locally; owner-supplied external agent and production acceptance remain. [Proof](work/verification/2026-12-06-agent-version-restore.md).
- **Version history MCP candidate (2026-12-06):** `feature/wb-app-wide-mcp` reached 73 tools at the version-history slice, 74 after canvas settings, 75 after native element order and 78 after capture/metadata edit. `list_scene_versions` pages metadata, `get_scene_version` grants five-minute same-key historical JSON, and `get_scene_version_asset` grants verified ready checkpoint image bytes under independent, scene-targetable `version:read`. `diff_scene_version` adds current-sequence comparison with a separate `scene:read` scope. Go two-key and real MCP→Go→collab/socket proof pass; full suites run locally. Legacy image backfill, owner-agent and production acceptance remain. [Read/diff design](work/tickets/WB-MCP-VERSION-HISTORY/DETAIL_DESIGN.md), [diff proof](work/verification/2026-12-06-agent-version-diff.md), [image proof](work/verification/2026-12-06-historical-image-mcp.md).
- **Historical image identity correction (2026-12-06):** `VersionService.Get` verifies that a freshly signed image URL still belongs to the checkpoint's asset ID and MIME; a reused file ID fails closed. A legacy `version_assets` pin preserves only the row, so old historical bytes remain unverified. The new ready-only upload boundary and MCP asset tool serve verified pins created after promotion. [Design and evidence](work/bugs/WB-VERSION-ASSET-MISMATCH/DETAIL_DESIGN.md), [new candidate proof](work/verification/2026-12-06-historical-image-mcp.md).
- **Historical image delivery candidate (2026-12-06):** new member/guest uploads use unique staging PUTs, verified server-only final keys, transactional ready receipts and ready-only writer/checkpoint pins. Library/duplicate copies also publish verified ready rows. `get_scene_version_asset` adds a 72nd local MCP tool with exact pinned-row Go lookup, bounded raster read and five-minute same-key artifact; download rechecks authority and bytes. Disposable SeaweedFS, full Go/frontend/MCP suites, focused Node integration, Go two-key route and browser upload/checkpoint/two-agent download pass locally. [ADR 0015](decisions/0015-immutable-scene-asset-ownership.md), [upload acceptance](work/verification/2026-12-06-immutable-asset-upload.md) and [historical MCP proof](work/verification/2026-12-06-historical-image-mcp.md) record the boundary. Legacy freeze/backfill, production store conformance, concurrent crash/finalizer pressure and release remain open in the [execution design](work/tickets/WB-MCP-VERSION-ASSETS/DETAIL_DESIGN.md). No legacy historical image byte parity or production release is claimed.
- **Frame screenshot MCP candidate (2026-12-06):** The earlier 69-tool stage added `screenshot_frame` with exact native-frame SVG/PNG crop, `scene:export`, scoped assets and a principal-bound artifact. Local nested/empty-frame renderer, service and two-key MCP→Go→PostgreSQL integration pass; image-heavy, two-browser, external-agent and protected production acceptance remain. [Proof](work/verification/2026-12-06-frame-screenshot.md).

- **App-wide MCP and CLI layout diagnostics (2026-12-05):** `feature/wb-app-wide-mcp` now includes audited folder listing, scene move and a pinned Excalidraw CLI `check_layout` candidate; a real-stack multi-agent regression covers folder moves. Go and MCP tests pass locally. Images/nested frames, production image startup, owner-supplied external agent and remaining dashboard controls stay open. [Evidence](work/verification/2026-12-05-layout-check-integration.md).
- **Embedded figure assistant (2026-12-06):** The AI side panel plans four typed figures and applies only after explicit confirmation through the scene writer. Disposable real-stack tests pass Plan → Apply → native canvas → second editor → reload and clean editor for all four presets 4/4 using a deterministic provider stub. Live-model quality and production acceptance remain pending. The owner also requires app-wide MCP control; the current 83-tool local candidate includes scoped checkpoint restore but still lacks several administration/presentation actions, tracked in [WB-MCP-APP-WIDE](work/tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md) and [browser evidence](work/verification/2026-12-06-embedded-browser-acceptance.md).
- **Native explanatory figures (2026-12-05):** Owner-authorized `feature/wb-native-figures` extends the existing MCP diagram catalog to 23 with matrix 2×2, threshold, funnel and causal-loop figures inspired by an independent MIT skill. Compiler 49/49 and focused MCP/browser/live-writer 18/18 pass locally with a disposable PostgreSQL 16 database. Research, typed schemas, human/agent guides and [proof](work/verification/2026-12-05-native-explanatory-figures.md) are in the isolated branch. Fresh editor reload and production release acceptance remain; no tag/deploy has been made.
- **MCP release candidate (2026-12-05):** `feature/wb-mcp-add-elements` isolates the approved `add_elements` tool, audit migration and atomic frame order from the mixed source tree. Three independent-review P2 findings were reproduced, corrected and re-reviewed; local MCP 45/45, collab 215/215 across two required test databases, Go, frontend build, two-stdio-agent/browser and full six-case multi-agent checks pass. Focused two-agent/two-browser reload tests now cover all ten supported native types across two cases; the image case reuses an existing authorized asset and does not add MCP upload. The bound-text case passes only with valid container-before-text order; the reverse is accepted but breaks Excalidraw on reload, so [its shared-writer design](work/tickets/WB-MCP-BOUND-ELEMENT-ORDER/DETAIL_DESIGN.md) awaits approval. Baseline Linux/amd64 MCP/collab images build; packaged MCP discovery includes `add_elements`. The branch is pushed to GitLab and GitHub and has [draft PR #1](https://github.com/dungxbuif/whiteboard/pull/1). The eight production-set npm findings were traced; a disposable lockfile experiment reached zero advisories and passed plain `npm ci` but changed 277 package-version/path entries. The separate [dependency design](work/tickets/WB-MCP-DEPENDENCIES/DETAIL_DESIGN.md) requires Rule 6 approval, then rebuilt Linux images and full regression proof. A [focused command-boundary review](work/verification/2026-12-05-mcp-command-boundary-review.md) found that direct Go agent commands can claim either add-tool label and lack MCP's 100-element count limit; an isolated Node check accepted 101 elements. A five-run direct-route attempt returned 503 for 101 elements and 400 for one, with no durable mutation, so full HTTP behavior remains unverified; the ticket is blocked for diagnostic review and owner audit/limit decision. Authority still enforces key scope and scene. Production-origin and owner-supplied external-agent acceptance remain pending under the [14-tool canary plan](work/verification/2026-12-05-add-elements-external-agent-canary.md). The pinned SDK staged-write amendment is another separate pending decision.
- **MCP GitLab main integration:** `feature/wb-mcp-main-integration` combines the approved MCP candidate with the protected-tag pipeline on active GitLab `main`. Local Go, MCP, collab, builds and seven-case multi-agent browser plus image checks pass; [integration proof](work/verification/2026-12-05-mcp-main-integration.md). No production release has been made from this branch.
- **Excalidraw ecosystem audit:** the separate `feature/wb-ecosystem-audit-docs` branch preserves the [plugin inventory](work/verification/2026-12-04-excalidraw-integration-inventory.md), [Plus capability matrix](work/verification/2026-12-04-excalidraw-plus-parity.md), linked local probes and draft designs. Its [promotion record](work/verification/2026-12-05-ecosystem-docs-promotion.md) distinguishes research evidence from shipped product behavior; no runtime change is included.
- **Active Phase:** Dashboard management release candidate after enterprise parity rollout.
- **Active Work:** Workspace/folder/scene management and durable projection passed local checks and are deployed on VM100. Credentialed role-by-role UAT and external provider checks remain operator follow-up.
- **Next Work:** Complete the remaining [management release gate](operations/RELEASE_CHECKLIST.md) canaries without treating public HTTP or container health as proof of role/provider behavior.
- **Released baseline:** Whiteboard `prod-0.0.3` runs on VM100 Swarm.
  [Production release evidence](releases/2026-11-19-whiteboard-gitops.md).

## Project

Excalidraw Ecosystem Rewrite — self-hosted whiteboard with Go Clean Architecture backend and React Vite frontend.

## Key State

- Planning covers all 5 phases (34 tickets total).
- Phase 1 has 15 tickets (EXC-001 to EXC-014 plus EXC-034).
- EXC-001 through EXC-034 are implemented; external credential rotation remains a release operation.
- Architecture, requirements, user stories and ADR documentation are traced in
  harness format. Enterprise parity and dashboard management are deployed with
  remaining acceptance gates; migration `000029` is clean at version `29`.

## Active Decisions

- Materialized Path for folder hierarchy (D-01).
- UUIDs for primary keys (D-02).
- Single active workspace per session (D-03).
- Context-based tenancy via middleware (D-04).
- Legacy v1 uses last-write-wins scene persistence (D-06); promoted v2 scenes use the durable Yjs writer and reject legacy content PATCH.
- Email/password is the active interactive login path; JWT middleware and authenticated API contracts remain stable. Google OAuth is not required by the runtime.
- Production uses the custom authenticated `/collab/` WebSocket runtime; promoted scenes reject HTTP content PATCH. Legacy Socket.IO is retired.
- Shared Coturn runs on the gateway. The configured hostname currently resolves incorrectly on the local network; two-network relay/audio passed with `turn:103.82.21.202:5349`. Release configuration will use that verified endpoint until split DNS is corrected and tested. Credentials remain short-lived and API-issued.
- OpenAI-compatible AI calls are backend-proxied and optional locally when `AI_API_KEY` is absent; DeepSeek is the default target.

## Blockers

- Retired Google OAuth history was scrubbed before the remote push; provider-side credential revocation is still required.
- VM100's FPT provider cutover passed a provider-side model and bounded
  completion probe; authenticated Whiteboard AI UAT remains unverified.
- Enterprise parity and dashboard management are deployed, but authenticated
  browser role canaries and external provider UAT still require production
  sessions/provider configuration.

## Recent Changes

- 2026-10-21: Enterprise parity reached VM100 from `325f9fd`; Compose,
  migrations, five service health checks and public health passed. Authenticated
  browser/provider UAT remains open. See the [rollout record](releases/2026-10-21-enterprise-parity-vm100.md).

- 2026-10-21: Dashboard management parity (workspace rename, folder rename/move,
  scene move/duplicate, Collections policy state, durable scene projection) was
  deployed to VM100. Migration `000029` is clean at version `29`; five services,
  public health, root shell, and scene deep-link shell passed. See the
  [release note](releases/2026-10-21-dashboard-management-vm100.md) and
  [verification](work/verification/dashboard-management-2026-10-21.md).

- 2026-10-20: User approved the enterprise detail design and complete 22-task
  programme for implementation. Work moved to an isolated
  `codex/enterprise-parity` worktree; foundation execution starts with Wave 0/1.

- 2026-10-20: Foundation UI1–UI2/F1–F3 passed fresh review after fixes for
  feature-route composition, policy enforcement, projection cursor safety,
  authorized browser refetch, worker lease/drain races and recovery ordering.
  Local gates reached 178 Go tests and 155 collaboration tests; Wave 2 began.

- 2026-10-20: Prepared enterprise proposed detail design plus six implementation
  plan documents / 22 tasks, legacy comparison, requirements coverage and
  integration/rollout gates. Canvas controls must overlay the full viewport.
  This is planning only; no new migrations/dependencies/deployments.

- 2026-10-19: Deployed Collaboration v2 on VM100 and advanced production to
  `772d3ea`. Four services recover automatically after a controlled reboot;
  Docker DNS restart/replay and authenticated TURN allocation pass. Migration
  13 remains clean and public health/deep-link/S3/MCP/denial canaries pass.

- 2026-10-19: Homelab commit `9722490` reconciles the VM100 template,
  Compose semantic regression, recovery tests, architecture, runbook,
  deployment evidence and infrastructure release note. Homelab has no remote.

- 2026-10-19: Reconciled master requirements, user stories, roadmap, backlog,
  validation, phase summaries and API docs with merged source and local
  acceptance. Historical Google OAuth and Socket.IO/WebRTC-data-channel
  contracts are marked retired/superseded; production, enterprise, Harness,
  AI-provider UAT and OAuth-revocation work stays open.

- 2026-10-19: Collaboration v2 local acceptance passed 17/17, including 650/650 durable ACKs at p95 13.236 ms, native S3 image reload/recovery, MCP writes/exports, presence/follow and generated two-browser audio. Legacy Socket.IO code and dependencies were removed. VM100 rollout remains.

- 2026-10-17: B3 revision-conflict review closed (`3a20bb5`); recovery slice reviewed (`93d57a1`); architecture/backup reconciliation (`e342ea1`); bounded worker/fanout performance repair (`fe4bb5b`) reviewed. [Database restore evidence](work/verification/collaboration-v2-backup.md).

- 2026-10-16: A1 authority/aliases/migration committed and reviewed, including a real stalled-request regression protecting owner revocation. B1 workspace/protocol and D2 catalog are implemented under review; frontend33 unit tests/build and14 browser tests pass after dependency migration. [Evidence](work/verification/collaboration-v2.md). Homelab commit42cdf59 records actual topology and recovery of the existing v1 frontend; no v2 deployment.

- 2026-10-16: Implementation started in codex/collaboration-v2. User removed the monochrome override; preserve the old dashboard's complete style, including colored accents. Baseline: 59 Go tests and 19 frontend unit tests passed.

- 2026-10-16: Recorded approved v2 design and five implementation slices (17 tasks), with tests, dependencies, documentation targets, canary and rollback; user confirmed org means workspace. No v2 runtime code shipped.

- 2026-07-15: Completed EXC-013 S3 assets backend, caching logic, frontend hook, and tests.
- 2026-07-15: Approved EXC-013 S3 assets detail design and moved to in_progress.
- 2026-06-11: Migrated all documentation from old devtool/docs format to harness framework structure.
- 2026-06-12: Completed EXC-010 nested folder tree, breadcrumbs, folder listing, and creation UI.
- 2026-06-12: Completed EXC-011 workspace-scoped scene JSONB persistence and lifecycle APIs.
- 2026-06-12: Completed EXC-012 embedded Excalidraw, debounced scene sync, and scene actions UI.
- 2026-06-05: Implemented optimized Materialized Path folder backend (EXC-009).
- 2026-06-04: Implemented Workspace CRUD (EXC-008) and auth/tenant (EXC-006, EXC-004).
- 2026-10-15: Completed EXC-014 workspace-scoped search, Starred/Trash views, and restore actions; backend and frontend unit/build checks pass.
- 2026-10-15: Added authenticated scene deep links and runtime workspace-owner authorization for workspace-scoped routes.
- 2026-10-15: Required JWTs for realtime handshakes, enforced workspace-owner checks on room joins, and upgraded the frontend toolchain to TypeScript 7.0.2.
- 2026-10-15: Replaced the interactive Google OAuth runtime path with email/password login, `userctl` provisioning, and default-workspace creation; legacy identity columns remain migration-compatible and deployment credential rotation remains operational follow-up.
- 2026-10-15: Completed EXC-015 through EXC-018 frame persistence, presentation mode, slide navigator, and keyboard navigation; frontend and Playwright checks pass.
- 2026-10-15: Completed EXC-019 through EXC-023 public sharing, revoke, password challenge, share dialog, and read-only viewer; backend and Playwright checks pass.
- 2026-10-15: Completed EXC-024 through EXC-028 realtime rooms, presence/cursors, scene sync, WebRTC voice signaling, and coturn compose configuration.
- 2026-10-15: Completed EXC-029 through EXC-033 with an OpenAI-compatible DeepSeek proxy, diagram/code generation, image input validation, visual chat, and in-canvas AI controls.
- 2026-10-15: Fixed public viewer hydration for JSON-persisted collaborator state; unit, browser, build, health, and live public-share checks pass on VM100.
