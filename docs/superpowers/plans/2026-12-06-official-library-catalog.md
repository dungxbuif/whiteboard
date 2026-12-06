# Official Library Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the official catalog slice: let owners and scoped agents install reviewed Excalidraw library items into a workspace and insert them durably into a scene. Native agent revision reads, arbitrary native import, export and publication remain in the app-wide MCP gap audit.

**Architecture:** Pin upstream catalog/source bytes, normalize selected legacy version-2 items to the strict native library contract, and persist provenance plus a durable install receipt through Go. UI and MCP share the catalog manifest and Go authority; scene insertion remains the signed collaboration writer.

**Tech Stack:** TypeScript diagram-kit, Go/GORM, PostgreSQL, React, MCP SDK, Yjs collaboration writer, Vitest, Playwright.

**Spec:** [WB-EXCALIDRAW-CATALOG](../../work/tickets/WB-EXCALIDRAW-CATALOG/DETAIL_DESIGN.md).

## Global constraints

- Pinned upstream revision: `297a349eaff859e678f78d4dbc8e68df5fce42e5`; Network elements source SHA-256: `281841505e2701957644385e04b481668b2c82a87e882dfb6645ce359a09d22f`.
- Only reviewed item IDs enter the install manifest. `Edge` and `Load Balancer` remain visible as unsupported; no silent dropping or binding focus clamping.
- A new `library:manage` scope is workspace-wide and owner-scoped. `library:read` and `library:insert` are independent. Agent insertion needs current scene edit/target authority.
- Existing Go library store and signed collab writer remain authoritative. No arbitrary URL fetch or generic human API proxy.
- Tests use disposable loopback PostgreSQL/S3; feature branch is not a production deploy path.

## Review focus

- A dangling `boundElementIds` reference must reject the selected item before install.
- The same request ID with changed catalog item/hash must fail even if the original install exists.
- A revoked key must fail an exact replay before the receipt is read.
- An image-backed item must not create a library revision or a scene asset.
- A successful insert must preserve group/binding semantics after a fresh editor reload and JSON/PNG export.

## File map and tasks

### 1. Pinned compatibility adapter

Files: `src/packages/diagram-kit/src/official-library.ts` and `official-library.test.ts`; source fixture and MIT notice under `src/packages/diagram-kit/fixtures/official-catalog/`; `scripts/generate-official-network.mjs`; generated normalized JSON and metadata manifest under `fixtures/official-catalog/generated/`; package export.

- [x] Add failing tests for pinned source hash, `Router`/`Switch`/`Firewall` normalization, `Edge`/`Load Balancer` denial, image and malformed item denial. Assert group/binding identity and strict `validateLibrary` output.
- [x] Run focused Vitest and confirm failure (missing adapter module).
- [x] Implement `normalizeOfficialLibraryItem(source: unknown, nativeItemId: string): NativeLibrary` with typed errors, exact legacy field mapping and strict post-validation. Catalog metadata and hashes are exported constants.
- [x] Run diagram-kit full suite (129/129 after independent review) and `catalog:check` against generated normalized bytes and manifest. Shared scene validator unchanged.
- [x] Record adapter results and unsupported reasons in the ticket; commit the adapter with its fixture attribution.

### 2. Catalog provenance and install core

Files: new Go catalog service/repository/handler, `internal/domain/library.go`, `internal/usecase/library_ucase.go`, `internal/repository/postgres/library_repo.go`, next numbered migrations, focused tests.

- [x] Write Go/PostgreSQL tests for owner install, exact retry, changed request, same-name conflict, concurrent install, audit rollback, provenance hash, missing/disabled/foreign authority and guarded down migration.
- [x] Implement the pinned manifest read endpoint and transactional user install core with revision, receipt, provenance and real principal attribution. Agent authority/routes/scopes remain Task 3.
- [x] Run focused and full Go suites plus vet against disposable PostgreSQL. Unsupported items create no library/revision/provenance/receipt row.
- [x] Update backend operations/API docs and public library reference; independent read-only review found no P1/P2 issue. Cherry-pick backend commit after tests.

### 3. MCP catalog and agent import

MCP-only adapter checkpoint: `library-tools.ts` implements the three specified
agent routes, strict schemas and scope audit labels. Discovery/request/build
evidence and remaining integration gates: [slice note](../../work/verification/2026-12-06-mcp-catalog-slice.md).
The combined catalog list/install task now passes Go authority tests and a
two-key real-stack MCP→Go→PostgreSQL install/read/replay/revocation/audit case.
Agent scene insertion remains Task 4; full export and browser acceptance remain
Task 5.

Files: `src/mcp/src/library-api.ts`, `server.ts`, `server.test.ts`, `audit.ts`; Go agent routes and key-scope UI/docs.

- [x] Add RED discovery/schema tests for `list_catalog_library_items`, `install_catalog_library_item` and `list_workspace_libraries`; assert bounded response, required scopes and no content/asset bytes in list.
- [x] Add Go agent authority and operation-audit tests for workspace-wide `library:manage`/`library:read`, current owner, policy, target, revocation and receipt replay.
- [x] Implement MCP forwarding to agent-only Go endpoints; run HTTP and stdio discovery plus real two-key MCP→Go→PostgreSQL install/audit tests.
- [x] Reconcile human and agent docs, including manifest revision and unsupported items; commit after review.

### 4. Agent scene insertion

Files: `internal/usecase/library_ucase.go`, `capability_ucase.go`, agent handler/service, `src/collab/src/auth.ts` and `persistence.ts`, MCP library tool and tests.

- [x] Add strict MCP and real-stack tests for independent `library:insert`, exact sequence, durable replay, revocation and agent receipt attribution. Image pin authority and broader two-agent concurrency proof remain in Task 5.
- [x] Open only `library:insert` for an agent-signed decision; keep the existing staging and collab receipt. Add `insert_workspace_library_item` MCP with workspace/scene/library/item/revision, request ID and expected sequence. The existing insertion writer uses saved source coordinates and has no placement override.
- [x] Run full Go, collab and MCP suites, including two independent keys. A library-specific two-agent concurrent insert case passed with one sequence conflict and explicit refresh. An earlier owner/editor browser case covers a human edit before insertion; a simultaneous human-versus-agent edit remains in Task 5.

### 5. Browser catalog and end-to-end acceptance

Files: `library-panel.tsx`, `library-api.ts`, catalog UI tests and real-stack browser spec; public Markdown and `llms.txt`.

- [x] Add owner catalog browse/install UI showing author, source revision and compatibility reason; editors retain insertion only. Use the existing managed panel and selected native item ID.
- [x] Fix dashboard insertion to acquire and pass the current scene sequence; run insertion after an existing edit and assert a concurrent edit produces an explicit conflict. Human/agent overlap, two-agent conflict, fresh reload and JSON/PNG Router export pass locally. A lost dashboard response replays the original request ID and sequence with one receipt.
- [ ] Finish the project-authored image-backed and malformed negative fixture acceptance at every applicable catalog boundary, including zero partial writes. Image/malformed adapter rejection and unsupported catalog ID Go atomicity pass; no installable image-backed catalog item exists in the pinned manifest.
- [ ] Run full frontend build/tests, Go/collab/MCP suites and browser case. Reconcile validation matrix, backlog, context, changelog and proof note; perform whole-branch review.
- [ ] Push the reviewed feature branch to GitLab and GitHub. Production release remains separate under the frozen owner-tag/ops contract.
