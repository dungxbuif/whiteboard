---
artifact_type: backlog
id: BACKLOG
status: active
owner: shared
human_fields:
  - priority_override
  - rank
  - blocker_decisions
ai_fields:
  - risk_flags
  - lane_recommendation
  - next_artifact
  - notes
shared_fields:
  - queue_items
  - status
updated: 2026-12-05
---

# Backlog

Catalog MCP adapter slice: local implementation and contract proof in the
[slice note](verification/2026-12-06-mcp-catalog-slice.md). Integration owner retains
Go routes/scopes, served docs, scene insertion and full catalog acceptance;
this slice does not close the parent catalog work item.

## Field Ownership

- Human owns priority overrides, rank changes, and blocker decisions.
- AI may recommend lane, risk flags, next artifact, and notes.
- Shared fields include queue rows and item status.

Use this file as the runtime work queue.

The backlog decides what should be worked on next. It does not replace tickets, bugs, requirements, phases, detail designs, or verification artifacts.

## Queue Rules

- Backlog order MAY change at runtime based on priority, severity, dependency, or new information.
- Bugs MAY preempt feature tickets when severity or user impact is higher.
- New requirements MAY enter the backlog before they become requirements docs, phases, or tickets.
- Maintenance and framework work MAY appear in the same queue as product work.
- The active queue focus MUST be reflected in `docs/CONTEXT.md`.
- Do not process all tickets before bugs by default; process the highest-priority queue item that is ready and appropriately scoped.

## Intake Rules

- Keep each item short and actionable.
- Link to source context, requirement, phase, ticket, bug, or decision when available.
- Classify each item by lane: `tiny`, `normal`, `high-risk`, or `blocked`.
- Promote non-tiny backlog items into a requirement slice, phase, ticket, or bug before execution.
- Do not execute directly from backlog unless the item is clearly tiny and records a small-task exemption.
- High-risk items require detail design approval before implementation.
- Blocked items must record the missing decision, dependency, or input.

## Lane Guide

| Lane | Use When | Required Next Artifact |
| --- | --- | --- |
| tiny | Low-risk docs/copy/naming/narrow edits with no contract or runtime impact | Backlog row may be enough with small-task exemption |
| normal | Bounded story-sized work, bug fix, or maintenance task | Ticket or bug |
| high-risk | Auth, authorization, data, security, public contract, external provider, migration, major dependency, or multi-domain impact | Ticket/bug plus detail design and approval |
| blocked | Work cannot proceed because input, decision, dependency, or environment is missing | Blocker note and owner |

## Risk Flags

Mark risk flags in the `Risk Flags` column when relevant:

- Auth
- Authorization
- Data model
- Migration/data loss
- Audit/security/privacy
- External system/provider
- Public contract/API
- Existing behavior
- Weak proof
- Multi-domain
- Deployment/runtime
- Standards change

## Candidate Epics

| Epic | Title | Description | Status |
| --- | --- | --- | --- |
| **E01** | Self-hosted Dashboard | Core backend & frontend rewrite | done |
| **E02** | Presentation Mode | Slide navigation and frame tools | done |
| **E03** | Shareable Production | Access control and public link sharing | done |
| **E04** | Real-time Collaboration | Custom /collab/ Yjs sync, presence/follow, WebRTC voice signaling and MCP | in_review |
| **E05** | AI Features | OpenAI-compatible (DeepSeek default) text-to-diagram and visual reasoning | in_review |

## Items

### Homelab production GitOps adoption

Devtool GitOps adoption is verified and complete.
[Verification](verification/2026-11-19-production-gitops.md) · [Release](../releases/2026-11-19-whiteboard-gitops.md).


### Owner Whiteboard audit and Excalidraw ecosystem — 2026-12-05

The [goal audit](verification/2026-12-04-whiteboard-goal-audit.md), [app-wide gap audit](verification/2026-12-06-app-wide-mcp-gap-audit.md), [plugin integration audit](verification/2026-12-06-plugin-integration-gap-audit.md) and [Plus feature matrix](verification/2026-12-04-excalidraw-plus-parity.md) record the feature-by-feature evidence. The active `feature/wb-app-wide-mcp` branch contains the 83-tool local MCP candidate, including native chart/table creation, saved slide and draw ordering, scoped scene share links, workspace settings, verified historical image read and scoped library insertion. The earlier [draft GitLab MR #1](https://gitlab.dungxbuif.com/homelab/devtool/-/merge_requests/1) covers the separately reviewed `add_elements` slice. Statuses below describe each work item, not production availability.

The [functional code check](verification/2026-12-05-whiteboard-functional-code-check.md) compared the mixed writer against MR #1 with identical frame-order fixtures. Use the reviewed MR #1 writer for MCP promotion; the mixed worktree still has two stale slide-order behaviors.

| ID | Type | Lane | Status | Scope | Next artifact |
| --- | --- | --- | --- | --- | --- |
| WB-MCP-ADD-ELEMENTS | ticket | high-risk | in_review | Approved native `add_elements`, schema resources, Go/adapter audit and durable frame order are isolated in a branch on both remotes and [draft PR #1](https://github.com/dungxbuif/whiteboard/pull/1). A separate branch integrates this candidate with active GitLab `main` while retaining its release pipeline. Independent review's three P2 findings were corrected; seven-case multi-agent/browser suite, all ten supported native types across two focused two-agent/two-browser cases, Linux image smoke and two-key raw HTTP discovery pass locally. The image case reuses an existing authorized asset. Production, direct agent upload and owner-supplied agent acceptance remain. | [Design](tickets/WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md), [GitLab-main integration proof](verification/2026-12-05-mcp-main-integration.md), [local proof](verification/2026-12-05-mcp-add-elements.md), [raw HTTP proof](verification/2026-12-05-raw-http-client.md), [production agent canary](verification/2026-12-05-add-elements-external-agent-canary.md) |
| WB-MCP-DEPENDENCIES | ticket | high-risk | draft | Traced 8 production-set advisories and proved a zero-audit scratch lockfile, but it changes 277 package-version/path entries. Separate security/runtime design awaits approval; no product dependency or image changed. | [Design](tickets/WB-MCP-DEPENDENCIES/DETAIL_DESIGN.md), [dependency inventory](verification/2026-12-05-mcp-dependency-audit.md) |
| WB-MCP-COMMAND-BOUNDARY | ticket | high-risk | blocked | Source review and isolated Node check show a possible gap between MCP's 100-element cap and the public Go command route, plus caller-selected `op:add` audit labels. A five-run disposable direct-route attempt could not prove acceptance: 101 elements returned 503, one returned 400, and no mutation persisted. Debugging stop condition and owner audit/limit decision remain. | [Focused review and failed direct-route proof](verification/2026-12-05-mcp-command-boundary-review.md), [decision design](tickets/WB-MCP-COMMAND-BOUNDARY/DETAIL_DESIGN.md) |
| WB-MCP-BOUND-ELEMENT-ORDER | ticket | high-risk | validated-local | Shared writer normalizes new bound text after its container and atomically rejects binding existing earlier text to a later container. Two-agent, two-fresh-browser case reaches `Saved` after a text-first write; production and external-agent acceptance remain. | [Decision and proof](tickets/WB-MCP-BOUND-ELEMENT-ORDER/DETAIL_DESIGN.md) |
| WB-MCP-AGENTS | feature | high-risk | in_progress | Agent-control MCP contract, scoped onboarding, supplied external agent, production authority and audit canaries. | [Three-agent HTTP proof](verification/2026-12-05-three-agent-collaboration.md), [two-process stdio proof and independent Codex-agent exercise](verification/2026-12-05-two-stdio-agents.md) pass locally; [external-agent acceptance plan](verification/2026-12-05-external-agent-acceptance-plan.md) still needs owner-supplied client and production canary |
| WB-MCP-VERSION-HISTORY | feature | high-risk | in_progress | The current candidate lists checkpoint metadata, grants historical JSON and verified ready image bytes, pages `diff_scene_version`, captures a manual checkpoint and edits label/pin with independent `version:manage`. Two-key real MCP→Go→collab and browser proof pass locally. Legacy image backfill, owner-agent and production acceptance remain. | [Read/diff design](tickets/WB-MCP-VERSION-HISTORY/DETAIL_DESIGN.md), [capture design](tickets/WB-MCP-VERSION-CREATE/DETAIL_DESIGN.md), [metadata proof](verification/2026-12-06-agent-version-metadata.md), [diff proof](verification/2026-12-06-agent-version-diff.md), [image proof](verification/2026-12-06-historical-image-mcp.md) |
| WB-MCP-VERSION-RESTORE | ticket | high-risk | validated-local | `restore_scene_version` uses independent scene-targeted `version:restore`, exact sequence and request replay. Two agents and two browsers prove pinned recovery, one receipt, audit, JSON/PNG export, reload and key revocation. Owner-supplied external agent and production acceptance remain. | [Design](tickets/WB-MCP-VERSION-HISTORY/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-version-restore.md) |
| WB-MCP-VERSION-CREATE | ticket | high-risk | in_review | `create_scene_version` uses independent scene-targeted `version:manage`, exact durable sequence and immutable agent attribution. Two-key MCP→Go→Node, exact retry/audit and two-browser history/reload pass locally. Metadata edits are covered separately; owner-agent and production acceptance remain. | [Design](tickets/WB-MCP-VERSION-CREATE/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-version-create.md) |
| WB-MCP-VERSION-METADATA | ticket | high-risk | in_review | `update_scene_version` edits label/pin at an exact checkpoint metadata revision with independent scene-targeted `version:manage`. Go full/race, two-key MCP integration, 153/153 MCP suite and two-browser History/reload pass locally; restore is covered separately, while owner-agent and production acceptance remain. | [Design](tickets/WB-MCP-VERSION-METADATA/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-version-metadata.md) |
| WB-MCP-VERSION-ASSETS | feature | high-risk | in_progress | New images finalize to verified private objects and ready-only checkpoint pins. `get_scene_version_asset` returns a same-key, reauthorized historical image artifact. Migration `000058` records copy candidates before object I/O and retires abandoned/expired objects; disposable PostgreSQL crash/delete-retry proof passes. Legacy backfill, production object-store conformance, concurrency pressure, external-agent and release acceptance remain. | [Execution design](tickets/WB-MCP-VERSION-ASSETS/DETAIL_DESIGN.md), [upload proof](verification/2026-12-06-immutable-asset-upload.md), [MCP proof](verification/2026-12-06-historical-image-mcp.md); finish remaining gates |
| WB-VERSION-ASSET-MISMATCH | bug | high-risk | in_review | A human history read can resolve an old file ID to a different current asset; compare the returned asset ID and MIME with immutable checkpoint metadata and fail closed on mismatch. Version-owned immutable object bytes and MCP historical image delivery remain separate work. | [Reproduction, correction and asset design](bugs/WB-VERSION-ASSET-MISMATCH/DETAIL_DESIGN.md); red/green unit and full disposable-PostgreSQL Go suite pass; browser and production acceptance pending |
| WB-MCP-FRAME-TRANSFORM | feature | high-risk | in_progress | Manual `patch_elements` batch moves a simple nested frame and descendants atomically across two keyed agents and two browsers. Automatic descendant discovery needs a server-side tool; cross-boundary arrow geometry is a separate gap. | [Specific detail design pending review](tickets/WB-MCP-FRAME-TRANSFORM/DETAIL_DESIGN.md), [existing-path proof](verification/2026-12-05-frame-move-clipping.md) |
| WB-MCP-FRAME-BINDINGS | feature | high-risk | ready | Reflow arrows whose bindings cross a moved frame boundary, including elbow arrows, without breaking durable native geometry. | Design after frame-transform behavior and upstream geometry UAT; current proposed transform fails closed on these cases |
| WB-MCP-RENDER-CONCURRENCY | verification | normal | in_review | Local renderer test passes 12/12; a second overlapping generation returns `RENDER_BUSY` before scene append, distinct from writer `CONFLICT`. | [Backpressure proof and agent retry rule](verification/2026-12-05-mcp-render-backpressure.md); production throughput target needed before considering a bounded queue/pool |
| WB-EXCALIDRAW-INTEGRATIONS | research | normal | in_progress | The [integration gap audit](verification/2026-12-06-plugin-integration-gap-audit.md) separates installed native tools from the library catalog, editable SVG converter, external-host adapters and optional MCP Apps preview. Native library-file import exists locally; direct catalog, SVG/source adapters and MCP interop need compatibility and multi-agent proof. Marketplace plugins/themes are still marked Coming soon upstream. | [Refreshed integration inventory](verification/2026-12-04-excalidraw-integration-inventory.md), [plugin gap audit](verification/2026-12-06-plugin-integration-gap-audit.md), [frame screenshot](verification/2026-12-06-frame-screenshot.md) and [creation evidence](verification/2026-12-05-mcp-add-elements.md) |
| WB-EXCALIDRAW-CATALOG | feature | high-risk | in_progress | Pinned Network elements source/manifest support Switch, Firewall and Router; Edge and Load Balancer expose incompatibility reasons. Diagram-kit 130/130 and artifact hash check pass. Go owner metadata/install endpoint stores immutable revision, provenance, principal-bound receipt and audit in one transaction; full Go suite, vet and disposable PostgreSQL tests pass locally. Catalog UI, four scoped MCP library tools, two-key catalog proof and MCP→Go→Node agent insertion pass locally. Router JSON binding, PNG export, fresh editor reload, two-agent conflict and human/agent overlap pass. Independent review's lost-response duplicate-insert finding was fixed; browser response-loss replay leaves one receipt. Image-backed catalog acceptance and production remain open. | [Design](tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md), [implementation plan](../superpowers/plans/2026-12-06-official-library-catalog.md) |
| WB-EXCALIDRAW-SDK-NEXT | research | high-risk | blocked | Eight source packages are vendored with reproducible hashes and MIT notice. Release A cannot use the new editor while writing only old `focus/gap` bindings. Missing targets drop bindings on restore; one Whiteboard straight-arrow migration and move looked correct locally. Product dependency switch was reverted. | [Pending staged-write amendment](tickets/WB-EXCALIDRAW-SDK-NEXT/STAGED_WRITE_AMENDMENT.md); [vendor evidence](verification/2026-12-05-upstream-vendor-provenance.md); [binding probe](verification/2026-12-05-sdk-binding-migration-probe.md); [visual probe](verification/2026-12-05-sdk-arrow-visual-migration.md) |
| WB-MCP-SEMANTIC-SEARCH | feature | normal | in_review | Bounded `search_scene_content` candidate locates authorized native elements by text/type/direct frame on scenes beyond the 500-element/256 KiB whole-projection cap. Cursor, Go authority, MCP, two-agent/600-element/two-browser proof, full collab/MCP/Go suites and 30k–45k-element scan probe pass locally. A read key may page all native types; asset bytes and exports remain separate. External-agent and production acceptance remain. | [Design and local result](tickets/WB-MCP-SEMANTIC-SEARCH/DETAIL_DESIGN.md) |
| WB-MCP-INCHAT-PREVIEW | feature | normal | ready | Show an authorized, short-lived scene/dashboard preview in MCP Apps clients without exposing the bearer key or adding a second scene writer. | [Plus MCP preview comparison](verification/2026-12-05-excalidraw-plus-mcp-catalog.md), client support and view-token/security design before implementation |
| WB-PLUS-LAYOUT-CHECK | feature | normal | in_progress | Local MCP candidate runs pinned CLI v1.3.0 against an authorized scene/frame and returns revision-bound issues without scene writes. Simple overlap and Go/MCP route tests pass; image/nested-frame support, production image and owner-agent acceptance remain. | [Design](tickets/WB-PLUS-LAYOUT-CHECK/DETAIL_DESIGN.md), [verification](verification/2026-12-05-layout-check-integration.md) |
| WB-MULTI-AGENT | verification | high-risk | in_review | Two-key/two-browser local proof checks human/agent contributions, cross-agent delete, frozen/principal-bound export across another agent's write, same-key idempotent replay versus changed-payload denial, audit/receipts, revoke, reconnect and simultaneous patch conflict/retry. | Owner-supplied external agent and production-origin [acceptance sequence](verification/2026-12-05-external-agent-acceptance-plan.md) |
| WB-EXTERNAL-AGENT | verification | high-risk | ready | Connect the owner-supplied independent agent to production MCP with scoped keys and prove agent-to-agent plus browser convergence, audit, retry, revocation and reconnect. Local SDK clients are separate evidence. | [Production acceptance sequence](verification/2026-12-05-external-agent-acceptance-plan.md); owner client details and protected key provisioning remain |
| WB-FRAME-SLIDES | feature | normal | in_review | Frame children, named order, editor-only reorder, viewer sync, durable reload, native frame drag with child convergence, canvas/SVG clipping, locked live-audience camera follow and wheel/pan restoration, and 390 px touch keyboard controls pass local tests; isolated socket test rejects forged viewer slide-order writes. | Production and physical-device acceptance; [local frame proof](verification/2026-12-05-frame-move-clipping.md) |
| WB-PRESENTATION-SPACE | bug | tiny | in_review | Focused controls retain native Space activation while ArrowRight still advances after simple-button focus. Mixed-worktree browser cases passed 2/2; isolated GitLab-main red/green browser case passed 1/1 after the fix, focused unit 5/5 and build passed. | [Red/green bug proof](bugs/WB-PRESENTATION-SPACE/BUG.md), [draft code MR #3](https://gitlab.dungxbuif.com/homelab/devtool/-/merge_requests/3) and production canary |
| WB-DASHBOARD-SKETCH | feature | normal | in_progress | Sketch variant passes desktop light/dark/mobile screenshots, preference reload, loaded Virgil face, mobile scene opening and no horizontal overflow. Current CSS borders are a rough-stroke approximation. | [Rough outline spike](verification/2026-12-05-dashboard-rough-outline-spike.md) and [specific draft design](tickets/WB-DASHBOARD-SKETCH/DETAIL_DESIGN.md) need Rule 6 review, implementation and production/owner visual acceptance |
| WB-PLUS-PARITY | programme | high-risk | in_progress | Functional parity with current Excalidraw+ features, scoped by the current [feature matrix](verification/2026-12-04-excalidraw-plus-parity.md). | Finish owner goal, then presentation export/remote, AI/provider, canvas and security waves |
| WB-PLUS-PRESENTATION | feature group | high-risk | ready | Ordered frame PDF/PPTX export, slide-specific share/embed, agent single/whole-deck composition, presenter notes, templates, reveal animation and authenticated phone remote. | Separate detail designs for export, sharing, composition, notes/animation and pairing; [Plus MCP tool-group audit](verification/2026-12-05-excalidraw-plus-mcp-catalog.md) and [phone-remote intake](verification/2026-12-05-presentation-phone-remote-intake.md) |
| WB-PLUS-SLIDE-SHARE | feature | high-risk | draft | Host-independent, read-only slide link and scoped iframe embed; existing scene view/edit links and live waiting-room invite do not provide this behavior. Current public root lacks frame policy headers. | [Route and header audit](verification/2026-12-05-slide-share-embed.md), [token/projection/embed design](tickets/WB-PLUS-SLIDE-SHARE/DETAIL_DESIGN.md); Rule 6 review and cross-origin browser proof remain |
| WB-PLUS-SLIDE-EXPORT | feature | high-risk | draft | Export saved-order frame slides to PDF/PPTX through authorized asynchronous jobs, frozen scene/image bytes, private artifact storage and owner-bound download rechecks; current synchronous 10-second/20 MiB renderer cannot cover large decks. | [Builder-reviewed draft](tickets/WB-PLUS-SLIDE-EXPORT/DETAIL_DESIGN.md) records VM100/Pi5 capacity and a trivial 20-frame CLI PNG batch at 1.22 seconds; [image/text output comparison](verification/2026-12-05-slide-renderer-fidelity.md) confirms CLI exact frame crop versus current label/padding. Representative image-heavy/VM100 benchmark, backup impact and Rule 6 approval remain |
| WB-PLUS-PHONE-REMOTE | feature | high-risk | ready | Let a host pair a phone via QR to advance an admitted live presentation without granting edit, invite or host powers. | [Read-only protocol intake](verification/2026-12-05-presentation-phone-remote-intake.md); specific pairing/authority design, two-device proof and Rule 6 review remain |
| WB-PLUS-SLIDE-COMPOSE | feature | high-risk | draft | Agents create a native frame slide or whole ordered deck from semantic layouts, then edit order, notes and reveal sequence while preserving manual additions. | [Eight-tool draft detail design](tickets/WB-PLUS-SLIDE-COMPOSE/DETAIL_DESIGN.md) covers atomic writer, private notes, provenance and tests. Resolve notes capability, binding policy and capacity; specific Rule 6 review before implementation. |
| WB-PLUS-AGENT-AI | feature group | high-risk | ready | Generic MCP drawing, external-agent onboarding, editable Mermaid/semantic diagrams, charts/tables, sticky boards, BYOK/workspace AI controls and wireframe-to-code. | Finish [add-elements design](tickets/WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md), then [Plus MCP catalog](verification/2026-12-05-excalidraw-plus-mcp-catalog.md) and provider/prototype designs |
| WB-PLUS-CHART-TABLE | feature | high-risk | in_progress | Nine native chart forms and editable native tables compile locally. `create_chart`/`create_table` use one exact-sequence writer command with source/fingerprints, current frame bounds and manual-edit override. A three-key MCP→Go→collab case and nine-form SVG plus representative chart/RTL PNG export pass locally. Capacity benchmark, two fresh browsers, all-form visual fidelity and production acceptance remain. | [Design](tickets/WB-PLUS-CHART-TABLE/DETAIL_DESIGN.md), [chart proof](verification/2026-12-06-chart-compiler.md), [table proof](verification/2026-12-06-table-compiler.md), [visual proof](verification/2026-12-06-chart-table-visual.md). |
| WB-PLUS-STICKY-BOARDS | feature | normal | draft | Agents and editors create native sticky notes and clustered boards with grouping, color, text fit and binding. Installed npm editor 0.18.1 lacks `stickynote`; a separately built upstream bundle can create one. | Compare [composite proof](verification/2026-12-05-sticky-composite-browser-proof.md) with [source consumer proof](verification/2026-12-05-upstream-editor-consumer-spike.md), choose schema/editor path in [draft design](tickets/WB-PLUS-STICKY-BOARDS/DETAIL_DESIGN.md) and review under Rule 6. |
| WB-PLUS-MERMAID | feature | high-risk | draft | Match the currently advertised editable Mermaid families, including state/ER optional cardinality and CLI-only mind map/Gantt/quadrant/timeline output. The pinned converter 2.2.2 falls back to images for state/ER; raw CLI scenes fail Whiteboard's strict schema. | [Draft and seven-point builder check](tickets/WB-PLUS-MERMAID/DETAIL_DESIGN.md) plus [compatibility evidence](verification/2026-12-04-excalidraw-integration-inventory.md); identity, Go/browser paths, limits, worker isolation, ER marker/editor strategy and Rule 6 approval remain |
| WB-PLUS-CANVAS | feature group | normal | in_progress | Installed 0.18.1 SDK has no sticky type or public toggles for minimap/autoshape/bucket fill. A disposable real-browser probe confirmed the visible toolbar, More tools, menus and selected rectangle panel expose none of the four Plus canvas additions; the color swatches are element settings. | [SDK/browser proof](verification/2026-12-05-excalidraw-canvas-sdk-probe.md), then focused designs and persistence/collab/export acceptance for missing tools |
| WB-PLUS-FIDELITY | verification | normal | in_progress | Audit 4K-class images, offline tab-close recovery, frame-targeted MCP screenshots, personal library/export semantics and changelog canvas shortcuts against current paid-product behavior. | [Expanded feature register](verification/2026-12-04-excalidraw-plus-parity.md); shape tab-close and frame screenshot pass locally; 4000 px probe exposed pinned 1440 px resize. In-flight image and production recovery remain |
| WB-PLUS-FRAME-SCREENSHOT | feature | normal | in_progress | `screenshot_frame` exports a live native frame to exact-size PNG/SVG with scoped assets and a principal-bound grant. | [Design](tickets/WB-PLUS-FRAME-SCREENSHOT/DETAIL_DESIGN.md) and [local proof](verification/2026-12-06-frame-screenshot.md): nested/empty frame renderer, service and two-key MCP→Go→PostgreSQL integration pass. Image-heavy/two-browser and production canaries remain |
| WB-PLUS-PERSONAL-LIBRARY | feature | normal | draft | Plus stores a personal library on the server. Whiteboard currently has workspace-visible library items; `owner_id` controls publication, not privacy, and the native library bridge is unwired. | [Ownership audit](verification/2026-12-05-library-parity.md), [account-scoped design](tickets/WB-PLUS-PERSONAL-LIBRARY/DETAIL_DESIGN.md); Rule 6 review, retention decision and cross-device proof remain |
| WB-LIBRARY-IMPORT-ROLE | bug | normal | in_review | Canvas and dashboard now show workspace library Import only to owners; editors retain browse/export/insert. Backend owner check remains authoritative. | [Design](bugs/WB-LIBRARY-IMPORT-ROLE/DETAIL_DESIGN.md) and [local browser proof](verification/2026-12-06-library-import-role.md); protected production owner/editor canary pending |
| WB-IMAGE-TAB-CLOSE | bug | high-risk | blocked | Interrupted signed image PUT followed by tab close/reopen produced collaboration `INVALID_UPDATE`. Five diagnostic runs found missing struct or delete-set dependencies; exact real-stack origin remains open. A deterministic adapter probe reproduces one cached-map mechanism; Blob cleanup before ACK is independently confirmed. | [Five red real-stack runs](bugs/WB-IMAGE-TAB-CLOSE/BUG.md), [draft correction design](bugs/WB-IMAGE-TAB-CLOSE/DETAIL_DESIGN.md); Rule 6 review and delete-set attribution before product fix |
| WB-PLUS-4K-IMAGE | feature | high-risk | draft | Preserve up to 4000 px source images through browser ingest, durable upload/reload, collaboration and export without bypassing scoped asset validation. | [Hook-based draft design and isolated browser proof](tickets/WB-PLUS-4K-IMAGE/DETAIL_DESIGN.md) establish source byte retention inside the pinned editor; server verification would need staged, immutable object promotion because existing signed PUTs can refresh the same key. Whiteboard upload/reload, image recovery fix and specific Rule 6 approval remain |
| WB-PLUS-MINIMAP | feature | normal | ready | Local scene/viewport minimap for ordinary editors and read-only viewers, with pointer/keyboard navigation and no durable scene mutation. | [Specific design pending review](tickets/WB-PLUS-MINIMAP/DETAIL_DESIGN.md), then browser geometry/navigation/role acceptance |
| WB-PLUS-SECURITY-CONNECTORS | feature group | high-risk | ready | TOTP/backup codes, SAML/domain enforcement, Jira/Confluence and OAuth AI connectors. | Separate security and connector designs with provider UAT |
| WB-MCP-ADMIN-CATALOG | feature | high-risk | ready | Decide which existing scene/collection/workspace/user/invite/log operations are safe to expose through native MCP with independent scopes and full audit. | [Official admin-tool catalog](verification/2026-12-05-excalidraw-plus-mcp-catalog.md); route/permission inventory and per-operation Rule 6 security design before any exposure |

### Dashboard management parity — 2026-10-21

| ID | Type | Lane | Status | Scope | Next artifact |
| --- | --- | --- | --- | --- | --- |
| DASHBOARD-MANAGEMENT | release | high-risk | in_review | Local implementation, docs and automated checks complete; production image, Compose/migration and VM100 canaries remain. | [Verification](verification/dashboard-management-2026-10-21.md), [release checklist](../operations/RELEASE_CHECKLIST.md) |

### Collaboration v2 intake — 2026-10-16

| ID | Type | Lane | Status | Scope | Next artifact |
| --- | --- | --- | --- | --- | --- |
| WB-NATIVE-FIGURES | ticket | normal | in_review | Four native editable explanatory figures (`matrix-2x2`, `threshold`, `funnel`, `causal-loop`) extend the typed MCP catalog. Local compiler 49/49 and focused MCP/browser/live writer 18/18 pass; the embedded browser flow now proves both editors and a clean editor reload for all four presets 4/4. Production acceptance remains. | [Design](tickets/WB-NATIVE-FIGURES/DETAIL_DESIGN.md), [Research](research/2026-12-05-native-explanatory-figures.md), [Browser proof](verification/2026-12-06-embedded-browser-acceptance.md) |
| WB-EMBEDDED-AGENT | ticket | normal | in_review | Editor AI plans any of four native figures, previews a typed result and requires Apply; stale plans/reader access cannot apply. Disposable real-stack browser/provider-stub tests pass Plan → Apply → native canvas → second editor → reload and clean editor for all four 4/4. Live model quality, concurrent embedded/external planning and production acceptance remain. | [Design](tickets/WB-EMBEDDED-AGENT/DETAIL_DESIGN.md), [Browser proof](verification/2026-12-06-embedded-browser-acceptance.md) |
| WB-MCP-CANVAS-SETTINGS | ticket | high-risk | in_review | `set_canvas_settings` patches the five existing durable app-state keys through the signed writer under `scene:write`. Writer, Go authority, two-key MCP and live owner/editor browser proof with rendered canvas sampling pass locally. Owner-agent and production acceptance remain. | [Design](tickets/WB-MCP-CANVAS-SETTINGS/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-canvas-settings.md) |
| WB-MCP-ELEMENT-ORDER | ticket | high-risk | in_review | `reorder_elements` sets the complete canonical native draw order under `scene:write`, with exact sequence, receipt and audit. Writer, Go, real two-key MCP and live two-browser overlap/reload pass locally. Relative large-scene movement is covered by WB-MCP-ELEMENT-ORDER-LARGE; owner-agent and production acceptance remain. | [Design](tickets/WB-MCP-ELEMENT-ORDER/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-element-order.md) |
| WB-MCP-ELEMENT-ORDER-LARGE | ticket | high-risk | in_review | `move_element` moves one native draw block by ID within its parent frame. Real 30,000-element PostgreSQL mutation, exact retry, two-key MCP audit, and live two-browser overlap/reload pass locally. Owner-agent and production acceptance remain. | [Design](tickets/WB-MCP-ELEMENT-ORDER-LARGE/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-element-move.md) |
| WB-MCP-APP-WIDE | ticket | high-risk | in_progress | Owner requires MCP to control the whole app; 83-tool local candidate covers scoped checkpoint restore, durable canvas settings and native draw order, chart/table creation, saved slide ordering, scene share links, member overrides, workspace settings, bounded version JSON, paged checkpoint diff, capture, metadata edit and ready historical image bytes, plus audited scene/content, folder, collection and comment actions. Agent key UI issues all current backend scopes; two-agent image retrieval, ordering, settings, duplicate, share, invitation and scene-permission flows have local PostgreSQL/MCP/browser proof. Owner-agent and production acceptance, legacy image backfill, live presentation/notes/reveals and remaining administration remain open. | [Gap and design](tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md), [metadata proof](verification/2026-12-06-agent-version-metadata.md), [historical image proof](verification/2026-12-06-historical-image-mcp.md), [settings proof](verification/2026-12-06-agent-workspace-settings.md) |
| WB-MCP-SHARE-UNICODE | bug | normal | verified | Task B explicitly enforces existing UTF-8 byte limits in the agent DTO. Handler, exact HTTP adapter and disposable PostgreSQL regressions pass; local commit only. | [Design and proof](bugs/WB-MCP-SHARE-UNICODE/DETAIL_DESIGN.md); controller integration |
| WB-MCP-SHARE-LINKS | ticket | high-risk | in_review | Independent `scene:share` agent list/create/revoke uses Go authority, atomic create receipts and dual audit. Two MCP agents and fresh owner/guest browsers prove live revoke, read-only recovery and denied public exchange locally. Owner-supplied external agent and protected production acceptance remain. | [Design](tickets/WB-MCP-SHARE-LINKS/DETAIL_DESIGN.md), [local proof](verification/2026-12-06-agent-share-links.md) |
| WB-MCP-MEMBER-READ | ticket | normal | in_review | `list_workspace_members` pages ID/role/join time under a live owner-issued workspace-wide `workspace:read` key. Local Go/PostgreSQL and two-agent real MCP checks pass; role/removal and invitation controls have separate scopes. | [Design](tickets/WB-MCP-MEMBER-READ/DETAIL_DESIGN.md) |
| WB-MCP-MEMBER-MANAGE | ticket | high-risk | in_review | `set_member_role` and `remove_member` use a separate owner-issued workspace-wide scope and the existing member service. Two independent MCP agents, PostgreSQL owner/scope/revoke checks and fresh owner/editor browsers pass locally; scene overrides now have their own scoped tools. | [Design](tickets/WB-MCP-MEMBER-MANAGE/DETAIL_DESIGN.md) |
| WB-MCP-INVITATIONS | ticket | high-risk | in_review | `list_invites`, `create_email_invite` and `revoke_invite` use independent workspace-wide owner scope and the existing invitation service. Bounded metadata, one-time URL, no automatic create retry, two-key real MCP and fresh owner/invitee browser acceptance pass locally; external agent and production remain. | [Design and local proof](tickets/WB-MCP-INVITATIONS/DETAIL_DESIGN.md) |
| WB-MCP-SCENE-PERMISSIONS | ticket | high-risk | in_review | Owner-only read endpoint backs saved Members selector; separate scene-targetable `scene:permissions:manage` MCP tools list/set/clear overrides through the existing access service and dual audits. PostgreSQL, two real MCP keys, full Go/MCP/frontend suites and fresh owner/editor browser effective-access proof pass locally; external owner agent and protected production remain. | [Design](tickets/WB-MCP-SCENE-PERMISSIONS/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-scene-overrides.md) |
| WB-MCP-WORKSPACE-SETTINGS | ticket | high-risk | in_review | Workspace-wide `workspace:settings:manage` permits owner-scoped name and feature-policy changes. Policy uses an agent-principal receipt, UUID retry and revision fence. PostgreSQL, two-key MCP and fresh owner/editor dashboard name proof pass locally; external owner agent and protected production remain. | [Design](tickets/WB-MCP-WORKSPACE-SETTINGS/DETAIL_DESIGN.md), [proof](verification/2026-12-06-agent-workspace-settings.md) |
| WB-MCP-FORMAT-GUIDES | ticket | normal | in_review | Three authenticated read-only MCP tools and matching JSON resources explain the current native diagram, frame-slide and freeform workflows without claiming unsupported slide controls. Focused HTTP and stdio discovery pass locally; production and external-agent acceptance remain. | [Design and verification](tickets/WB-MCP-FORMAT-GUIDES/DETAIL_DESIGN.md) |
| WB-MCP-COLLECTION-READ | ticket | normal | in_review | Distinct `collection:read` scope exposes only shared collection pages and bounded detail. Two real MCP agents, PostgreSQL private/revoke/policy/limit checks, full MCP suite and fresh browser collections case pass locally; production and external-agent acceptance remain. Shared collection writes now have a separate receipt/revision contract. | [Design and local proof](tickets/WB-MCP-COLLECTION-READ/DETAIL_DESIGN.md) |
| WB-MCP-COLLECTION-MANAGE | ticket | high-risk | in_review | Six agent mutations use `collection:manage`, stable receipts, expected revision, shared-only guard, independent scene scope and agent event/audit attribution. Go/PostgreSQL, two fresh browser reloads and full MCP 88/88 pass locally. A three-key collection race preserves all writes after revision retries; revocation denies cached receipt replay while surviving agents continue. Protected production and owner-agent acceptance remain. | [Design](tickets/WB-MCP-COLLECTION-MANAGE/DETAIL_DESIGN.md), [three-agent proof](verification/2026-12-06-multi-agent-catalog.md) |
| WB-MCP-DUPLICATE | ticket | high-risk | in_progress | Agent principal, receipt fencing, Go route and MCP `duplicate_scene` pass focused PostgreSQL and two-agent real HTTP tests for no-image copies, exact retry, scope/target/revoke denial and dual audit. PostgreSQL/usecase tests also prove image-reference and byte-copy behavior through an in-memory object adapter and live-lease same-key concurrency. A separate real-stack case proves S3-compatible image bytes, two published receipts, per-key audit and two fresh browser loads; expired-pending recovery now passes focused DB/race tests; stale repair cleanup now passes focused DB/race tests; periodic orphan sweep passes disposable PostgreSQL tests; storage cancellation and owner-supplied agent acceptance remain before production. Human duplicate has no caller request ID. | [Detailed contract](tickets/WB-MCP-DUPLICATE/DETAIL_DESIGN.md) |
| COLLAB-V2 | phase | high-risk | in_review | Deployed on VM100: legacy dashboard style, ACL/invites/public edit, Yjs/custom socket, presence/voice, native MCP and diagram catalog. Final public-origin operational acceptance remains open. | [Programme plans](../superpowers/plans/2026-10-16-collaboration-v2.md), [phase](phases/PHASE-COLLAB-V2.md) |
| COLLAB-V2-RELEASE | release | high-risk | done | Backup/restore, secrets, Linux/amd64 images, migration 13, deploy, denial/log checks, Docker DNS restart/replay, authenticated TURN allocation, automatic reboot recovery, public roles/share/invite, native MCP write/export, mobile/keyboard, public two-peer browser voice/media and Homelab reconciliation pass. | [Release checklist](../operations/RELEASE_CHECKLIST.md), [release note](../releases/2026-10-19-collaboration-v2.md) |
| PROD-REBOOT-RECOVERY | bug | high-risk | done | Controlled VM reboot restored external networks, four healthy services, migration 13 and public health automatically through the recovery unit. | [Release note](../releases/2026-10-19-collaboration-v2.md) |
| RELEASE-SECURITY-REVIEW | release | high-risk | done | Whole-branch correctness/auth/deployment review passed; production audit is clean and all nine development/build findings are classified. | [Dependency review](verification/collaboration-dependencies.md) |
| PLANNING-RECONCILIATION | maintenance | normal | done | Epic/ticket/roadmap/validation/API status now distinguishes shipped local behavior, retired transports and open release gates. | [Requirements](../requirements/REQUIREMENTS.md), [validation](VALIDATION_MATRIX.md) |
| ENTERPRISE-PARITY | phase | high-risk | in_progress | Approved full-scope design and 22 execution tasks: canvas-overlay controls first, comments/guests, screen/live presentation, activity, versions, libraries/collections, domain/SSO/SCIM/retention. Wave 0/1 foundation is active. | [Phase](phases/PHASE-ENTERPRISE.md), [design](../superpowers/specs/2026-10-20-enterprise-parity-design.md), [programme](../superpowers/plans/2026-10-20-enterprise-parity.md) |
| HARNESS-MILESTONE | phase | normal | needs_tickets | Implement the ready Harness CLI hard gates, loop guard and security standard, or record an owner decision removing the milestone. | [Pause audit](verification/2026-10-19-release-pause-audit.md) |
| REQUIREMENTS-TRACE | docs | normal | done | Requirements and user stories now trace approved scope, local proof, production boundaries, enterprise parity and Harness backlog. | [Requirements](../requirements/REQUIREMENTS.md), [user stories](../requirements/USER_STORIES.md) |
| AI-PROVIDER-UAT | release | blocked | blocked | Public-origin chat, text/image-to-diagram and to-code UAT requires a user-provided OpenAI-compatible key; keep it backend-only. | [Pause audit](verification/2026-10-19-release-pause-audit.md) |
| LEGACY-OAUTH-REVOCATION | security | blocked | blocked_p0 | Git history was scrubbed and the rewritten master was pushed without the retired Google OAuth values. Revoke the retired credential in Google Cloud. | [Pause audit](verification/2026-10-19-release-pause-audit.md) |

Design and implementation are complete. Local real-stack acceptance passes17/17, including native S3 image reload/recovery, browser presence/follow, generated two-browser audio, MCP mutations/exports and650/650 durable ACKs at p9513.236ms. The pending-image movement/reopen regressions and Chromium startup endpoint race have deterministic tests and fixes. The final merged-master sequential gate passes: root npm246 tests, frontend93 unit tests and production build, and all Go packages.

Collaboration v2 is running on VM100 from `772d3ea`. The fresh cutover dump was
restored and compared, four service secrets are installed, the frozen
Linux/amd64 images are recorded, migration 13 is clean, and public
health/deep-link/S3/MCP checks pass. A Compose tmpfs parsing defect found during
create is fixed and verified. Controlled reboot, Docker DNS restart/replay and
authenticated TURN allocation, public share/invite/roles, native MCP
write/export, mobile/keyboard and public two-peer browser voice/media canaries
pass. The release evidence is reconciled; AI-provider UAT and retired OAuth
revocation remain external provider actions.
Homelab reconciliation is committed locally as `9722490`; that
repository has no remote.

User confirmed org means workspace. Actual two-network TURN audio passes using the gatewayIP; local hostname DNS still needs correction or the testedIP release setting. See [release checklist](../operations/RELEASE_CHECKLIST.md), [real-stack evidence](verification/collaboration-v2-real-stack.md) and [backup evidence](verification/collaboration-v2-backup.md). The older epic/ticket tables below preserve v1 planning history and do not represent v2 acceptance.

### Epic E01: Self-hosted Dashboard

| Rank | ID | Type | Lane | Title | Priority | Status | Links | Risk Flags | Next Artifact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | EXC-001 | ticket | normal | Go Backend Scaffold | High | done | [EXC-001](tickets/phase-01/EXC-001/EXC-001-go-backend-scaffold.md) | | Ticket | Backend build and health smoke verified. |
| 2 | EXC-002 | ticket | normal | Frontend Scaffold Vite+React | High | done | [EXC-002](tickets/phase-01/EXC-002/EXC-002-frontend-scaffold-vite-react.md) | | Ticket | Frontend build and dependency checks verified. |
| 3 | EXC-003 | ticket | high-risk | DB Migrations & Multi-tenant Schema | High | done | [EXC-003](tickets/phase-01/EXC-003/EXC-003-db-migrations-and-multi-tenant-schema.md) | Data model, Migration | Ticket + Detail Design | Tenant schema and migration checks verified. |
| 4 | EXC-004 | ticket | high-risk | Tenant Middleware & Workspace Repository | High | done | [EXC-004](tickets/phase-01/EXC-004/EXC-004-tenant-middleware-and-workspace-repository.md) | Authorization | Ticket + Detail Design | Tenant middleware and repository tests pass. |
| 5 | EXC-005 | ticket | normal | Shadcn UI & Tailwind Setup | Medium | done | [EXC-005](tickets/phase-01/EXC-005/EXC-005-shadcn-ui-and-tailwind-setup.md) | | Ticket | UI dependencies and production build verified. |
| 6 | EXC-006 | ticket | high-risk | Legacy Google OAuth Backend | High | done | [EXC-006](tickets/phase-01/EXC-006/EXC-006-google-oauth-backend.md) | Auth | Ticket + Detail Design | Historical delivery; Google OAuth is retired from the active runtime. |
| 7 | EXC-007 | ticket | normal | Frontend Auth Store | Medium | done | [EXC-007](tickets/phase-01/EXC-007/EXC-007-frontend-auth-store.md) | Auth | Ticket | Store now performs email/password token handoff and authenticated route hydration. |
| 8 | EXC-008 | ticket | normal | Workspace CRUD Full Stack | Medium | done | [EXC-008](tickets/phase-01/EXC-008/EXC-008-workspace-crud-full-stack.md) | Data model | Ticket | Workspace CRUD backend and Zustand UI verified. |
| 9 | EXC-009 | ticket | normal | Folder Backend Materialized Path | Medium | completed | [EXC-009](tickets/phase-01/EXC-009/EXC-009-folder-backend-materialized-path.md) | Data model | Ticket | |
| 10 | EXC-010 | ticket | normal | Folder Frontend Tree+Nav | Medium | completed | [EXC-010](tickets/phase-01/EXC-010/EXC-010-folder-frontend-tree-nav.md) | | Ticket | |
| 11 | EXC-011 | ticket | normal | Scene Backend | Medium | completed | [EXC-011](tickets/phase-01/EXC-011/EXC-011-scene-backend.md) | Data model | Ticket | |
| 12 | EXC-012 | ticket | normal | Excalidraw Integration | Medium | done | [EXC-012](tickets/phase-01/EXC-012/EXC-012-excalidraw-integration.md) | Upstream transitive advisories recorded in ADR-0007 | [Verified Detail Design](tickets/phase-01/EXC-012/EXC-012-design.md) | |
| 13 | EXC-013 | ticket | normal | S3 Assets | Medium | done | [EXC-013](tickets/phase-01/EXC-013/EXC-013-s3-assets.md) | External system | [Detail Design](tickets/phase-01/EXC-013/EXC-013-design.md) | |
| 14 | EXC-014 | ticket | normal | Search + Starred/Trash | Low | done | [EXC-014](tickets/phase-01/EXC-014/EXC-014-search-starred-trash.md) | | [Detail Design](tickets/phase-01/EXC-014/EXC-014-design.md) | Workspace-scoped search plus Starred and Trash dashboard views implemented. |
| 34 | EXC-034 | ticket | high-risk | Replace Temporary Admin Auth | High | done | [EXC-034](tickets/phase-01/EXC-034/EXC-034-replace-temporary-admin-auth-with-google-oauth.md) | Auth, Audit/security/privacy | [Detail Design](tickets/phase-01/EXC-034/EXC-034-design.md) | Historical OAuth work was superseded by verified email/password login, userctl, invite registration and default-workspace provisioning. Retired credential revocation remains operational. |

### Epic E02: Presentation Mode

| Rank | ID | Type | Lane | Title | Priority | Status | Links | Risk Flags | Next Artifact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | EXC-015 | ticket | normal | Frame Persistence & Scene Store Extension | Medium | done | [EXC-015](tickets/phase-01/EXC-015/EXC-015-frame-persistence-and-scene-store-extension.md) | Data model | [Detail Design](tickets/phase-01/EXC-015/EXC-015-design.md) | Frame order is persisted inside scene JSON. |
| 16 | EXC-016 | ticket | normal | Frame Tool Activation | Medium | done | [EXC-016](tickets/phase-01/EXC-016/EXC-016-frame-tool-activation.md) | | [Detail Design](tickets/phase-01/EXC-016/EXC-016-design.md) | Native frame tool changes sync automatically. |
| 17 | EXC-017 | ticket | normal | Presentation Engine & Controls | Medium | done | [EXC-017](tickets/phase-01/EXC-017/EXC-017-presentation-engine-and-controls.md) | | [Detail Design](tickets/phase-01/EXC-017/EXC-017-design.md) | Local presentation mode with animated frame navigation. |
| 18 | EXC-018 | ticket | normal | Slide Navigator & Keyboard Support | Medium | done | [EXC-018](tickets/phase-01/EXC-018/EXC-018-slide-navigator-and-keyboard-support.md) | | [Detail Design](tickets/phase-01/EXC-018/EXC-018-design.md) | Navigator reorder controls and keyboard navigation implemented. |

### Epic E03: Shareable Production

| Rank | ID | Type | Lane | Title | Priority | Status | Links | Risk Flags | Next Artifact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 19 | EXC-019 | ticket | high-risk | Sharing DB Schema & Domain | Medium | done | [EXC-019](tickets/phase-01/EXC-019/EXC-019-sharing-db-schema-and-domain.md) | Data model, Public contract | [Detail Design](tickets/phase-01/EXC-019/EXC-019-design.md) | Permission migration and domain contract implemented. |
| 20 | EXC-020 | ticket | high-risk | Sharing Backend | Medium | done | [EXC-020](tickets/phase-01/EXC-020/EXC-020-sharing-backend.md) | Public contract, Authorization | [Detail Design](tickets/phase-01/EXC-020/EXC-020-design.md) | Authenticated share/revoke and public access usecases implemented. |
| 21 | EXC-021 | ticket | normal | Public API & Share Dialog UI | Medium | done | [EXC-021](tickets/phase-01/EXC-021/EXC-021-public-api-and-share-dialog-ui.md) | Public contract | [Detail Design](tickets/phase-01/EXC-021/EXC-021-design.md) | Public API, share dialog, and read-only viewer implemented. |
| 22 | EXC-022 | ticket | high-risk | Password Protection | Medium | done | [EXC-022](tickets/phase-01/EXC-022/EXC-022-password-protection.md) | Auth, Audit/security | [Detail Design](tickets/phase-01/EXC-022/EXC-022-design.md) | bcrypt password challenge implemented. |
| 23 | EXC-023 | ticket | normal | Sharing Integration Tests | Low | done | [EXC-023](tickets/phase-01/EXC-023/EXC-023-sharing-integration-tests.md) | | [Detail Design](tickets/phase-01/EXC-023/EXC-023-design.md) | Backend and browser sharing verification implemented. |

### Epic E04: Real-time Collaboration

| Rank | ID | Type | Lane | Title | Priority | Status | Links | Risk Flags | Next Artifact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | EXC-024 | ticket | high-risk | Coturn & Docker Setup | Medium | done | [EXC-024](tickets/phase-01/EXC-024/EXC-024-coturn-and-docker-setup.md) | Deployment/runtime, External system | [Collaboration v2 release](phases/PHASE-COLLAB-V2.md) | Compose support and tested two-network TURN audio exist; production must use the proven endpoint until split DNS is fixed. |
| 25 | EXC-025 | ticket | high-risk | Historical Socket.IO Backend + Frontend Client | Medium | done | [EXC-025](tickets/phase-01/EXC-025/EXC-025-socket.io-backend---frontend-client.md) | Public contract | [ADR 0010](../decisions/0010-durable-yjs-writer.md) | Historical implementation was removed and superseded by the authenticated custom /collab/ WebSocket. |
| 26 | EXC-026 | ticket | normal | Collaborative Cursors & Presence | Medium | done | [EXC-026](tickets/phase-01/EXC-026/EXC-026-collaborative-cursors-and-presence.md) | | [Runtime plan](../superpowers/plans/2026-10-16-collaboration-runtime.md) | Native cursors, roster, selections and follow mode pass real-stack browser proof. |
| 27 | EXC-027 | ticket | high-risk | Historical WebRTC DataChannel Scene Sync | Medium | done | [EXC-027](tickets/phase-01/EXC-027/EXC-027-webrtc-datachannel---scene-sync.md) | Existing behavior | [ADR 0010](../decisions/0010-durable-yjs-writer.md) | Superseded by durable Yjs sync over /collab/; WebRTC remains only for voice media. |
| 28 | EXC-028 | ticket | normal | Voice Calling | Medium | done | [EXC-028](tickets/phase-01/EXC-028/EXC-028-voice-calling.md) | External system | [Runtime plan](../superpowers/plans/2026-10-16-collaboration-runtime.md) | Generated two-browser audio, TURN, mute/leave, denial and continued editing pass locally. |

### Epic E05: AI Features

| Rank | ID | Type | Lane | Title | Priority | Status | Links | Risk Flags | Next Artifact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 29 | EXC-029 | ticket | normal | AI Domain & OpenAI-Compatible Repository | Medium | done | [EXC-029](tickets/phase-01/EXC-029/EXC-029-ai-domain-and-gemini-repository.md) | External system | [ADR 0008](../decisions/0008-openai-compatible-ai-provider.md) | Repository and provider-neutral contracts are tested. |
| 30 | EXC-030 | ticket | normal | AI Proxy Endpoint & FE Client | Medium | done | [EXC-030](tickets/phase-01/EXC-030/EXC-030-ai-proxy-endpoint-and-fe-client.md) | Public contract | [Phase 5](phases/PHASE-5.md) | Authenticated backend proxy and frontend client are implemented; live provider UAT remains blocked on a key. |
| 31 | EXC-031 | ticket | normal | Text-to-Diagram & Diagram-to-Code (Backend) | Medium | done | [EXC-031](tickets/phase-01/EXC-031/EXC-031-text-to-diagram-and-diagram-to-code-backend.md) | External system | [Phase 5](phases/PHASE-5.md) | Output cleaning and scene validation tests pass. |
| 32 | EXC-032 | ticket | normal | AI Command Panel & Code Preview (Frontend) | Medium | done | [EXC-032](tickets/phase-01/EXC-032/EXC-032-ai-command-panel-and-code-preview-frontend.md) | | [Phase 5](phases/PHASE-5.md) | In-canvas command panel and code preview build and test successfully. |
| 33 | EXC-033 | ticket | normal | Multimodal: Image-to-Diagram & Visual Chat | Medium | done | [EXC-033](tickets/phase-01/EXC-033/EXC-033-multimodal-image-to-diagram-and-visual-chat.md) | External system | [Phase 5](phases/PHASE-5.md) | Image validation and attachment UI are implemented; live provider UAT remains blocked on a key. |

### Harness Framework

| Rank | ID | Type | Lane | Title | Priority | Status | Links | Risk Flags | Next Artifact | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| - | BL-001 | framework | normal | Finalize first project-specific standards | Medium | done | [Standards](../standards/README.md) | Standards change | [Quality bar](../standards/QUALITY_BAR.md) | Project standards now cover quality, validation, debugging, security, docs and lifecycle rules. Harness enforcement remains a separate milestone. |
