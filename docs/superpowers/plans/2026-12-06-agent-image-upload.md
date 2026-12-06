# Agent Image Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a scoped agent publish a verified raster image and add it as a native scene element.

**Architecture:** Reuse the Go immutable asset capability, staging and finalization services with an agent principal; expose two agent-only Go routes and two strict MCP tools. Extend `add_elements` so one signed scene mutation registers verified file references alongside native image elements. The agent client PUTs bytes to a short-lived constrained URL.

**Tech Stack:** Go, PostgreSQL, S3-compatible object store, TypeScript MCP SDK, Playwright, Vitest.

**Spec:** [Agent image upload design](../specs/2026-12-06-agent-image-upload-design.md).

## Global Constraints

- Reuse current `scene:write` authority, exact agent identity, scene targets and existing 10 MiB raster limit.
- Go audit and MCP journal record tool/scope/outcome without signed URL, bytes, hash or bearer key.
- Use owner-created `prod-<semver>` from main and the protected ops pipeline for production; no feature-branch deployment.

## Review Focus

- A PUT can succeed after key revocation; finalize must still deny publication.
- A ready asset under the same file ID must match digest and scene.
- Wrong MIME or decoded dimensions must fail with no ready publication.
- A second agent must not finalize the first agent's attempt.
- Signed upload URL expiry and retries must not silently replace an immutable object.

---

### Task 1: Go immutable upload authority and routes

**Files:** `src/backend/internal/usecase/asset_ucase.go`, `src/backend/internal/usecase/capability_ucase.go`, `src/backend/internal/usecase/agent_audit.go`, `src/backend/internal/usecase/agent_ucase.go`, `src/backend/internal/delivery/http/handler/agent_handler.go`, new `agent_image_handler.go`, `src/backend/cmd/server/main.go`, new migration `000069_agent_image_upload.*.sql`, focused Go tests.

**Interfaces:** Agent-only POST `.../image-uploads` with `{fileId,mimeType,byteSize,sha256,width?,height?}` and POST `.../image-uploads/finalize` with `{fileId,assetId,attemptId}`. Both use current `scene:write`. Grant output excludes `storageKey`; finalize output is `{assetId,sha256}`.

- [ ] Write failing Go unit/PostgreSQL/HTTP tests for grant, PUT/finalize, replay, wrong key/target/scope, revocation and invalid bytes.
- [ ] Run focused tests and confirm red.
- [ ] Allow an authenticated agent principal in the existing asset lifecycle with current authority checks; add agent service wrappers, routes, audit and guarded migration.
- [ ] Run focused and full Go tests and vet; commit this task.

### Task 2: MCP client contract

**Files:** new `src/mcp/src/image-upload-api.ts`, `src/mcp/src/server.ts`, `src/mcp/src/audit.ts`, `src/mcp/src/scene-tools.ts`, focused MCP tests.

**Interfaces:** `request_image_upload` and `finalize_image_upload` with exact spec fields; call Task 1 paths, validate bounded responses, expose no storage key. `add_elements` accepts optional `files` map and carries it on `op:'add'`; tool discovery count rises by two.

- [ ] Write failing schema, routing, bounded response, discovery and journal tests.
- [ ] Run focused tests and confirm red.
- [ ] Implement strict tools and call handlers.
- [ ] Run MCP build/full suite; commit this task.

### Task 2a: Atomic native image reference writer

**Files:** `src/packages/collab-contracts/src/index.ts`, `src/collab/src/commands.ts`, `src/collab/src/commands.test.ts` or the existing integration tests.

**Interfaces:** `ElementCommand` add variant accepts optional `files: Record<string,AssetReference>` with up to 10 entries. `commandUpdate` registers the files before new image elements in the same Yjs transaction. Existing persistence ready-asset verification remains authoritative.

- [ ] Write failing writer/integration tests for native image plus file registration, unknown/unready/wrong-scene asset, wrong MIME, existing file ID and unused file entry; assert atomic rejection and exact replay.
- [ ] Run focused tests and confirm red.
- [ ] Add strict command validation and atomic file map write; preserve calls without files.
- [ ] Run collab build/full suite; commit this task.

### Task 3: Real-stack multi-agent acceptance and docs

**Files:** new `src/frontend/e2e/real-stack/agent-image-upload.spec.ts`; docs named in the spec, backlog, validation matrix and changelog.

- [ ] Run two independent agent keys and two browsers against disposable PostgreSQL/object store; upload/PUT/finalize/add native image, check sync, JSON/PNG, reload and checkpoint.
- [ ] Exercise wrong key/scene/scope, revocation, conflicting digest and malformed bytes; check no partial scene write and both audits.
- [ ] Reconcile human/agent/operations/architecture docs and record precise local proof.
- [ ] Review diff, run relevant suites, commit and push the feature branch; keep production and owner-supplied external-agent gates open.
