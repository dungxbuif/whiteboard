---
artifact_type: detail_design
id: WB-PLUS-LAYOUT-CHECK
status: in_progress
owner: shared
updated: 2026-12-05
approval: owner_authorized_autonomous_implementation
---

# Scoped agent layout diagnostics

## Purpose and current boundary

The owner's Whiteboard goal includes agents that can inspect their work and collaborate on native frame slides. The [official CLI](https://github.com/excalidraw/cli) offers local `check`, and the [disposable v1.3.0 probe](../../verification/2026-12-05-layout-check-cli-probe.md) found `shape_overlap` and `text_overlap` with usable element IDs and a working native `--frame-id` filter. It did not flag one artificially compressed bound-text fixture. This is useful diagnostic evidence, not proof of full text-fit coverage or a paid-only feature.

Whiteboard's current MCP has `get_scene` bounded to 500 elements and 256 KiB, and `export_scene` backed by Go's `export-projection` with separate `scene:export` authority. A local `check_layout` MCP candidate is now implemented; production acceptance remains open. This design adds a public MCP contract and a browser process path, and the owner has already authorized autonomous Whiteboard/Plus integration; acceptance evidence remains separate.

## Contract

Add read-only `check_layout` with `{sceneRef, frameId?, maxIssues?}`. `sceneRef` is the current workspace/scene UUID pair; `frameId` is an exact live native frame ID; `maxIssues` defaults to 50 and caps at 100. The current local candidate supports the whole authorized scene or one nonnested frame. An unknown/deleted frame returns a bounded not-found code. Element-ID filtering is deferred until its intersection semantics with frames are specified. Use `scene:export`, because the existing Go export projection is the authoritative bounded scene read available to the MCP renderer; do not accept client-supplied `.excalidraw` content or cross-workspace references.

Return `{revision, issues, total, truncated}` as structured JSON within the existing 256 KiB MCP response cap. Each issue contains a validated stable type, severity, message and only native IDs present in the selected scope. The public response treats CLI `--strict` exit 1 with parsed findings as success, while malformed JSON, unexpected process exits, timeouts and browser failures are tool errors. The result is a diagnostic for that frozen revision and does not reserve a scene lock. It creates no mutation, sequence advance, writer receipt or downloadable artifact. The MCP call is recorded by the existing redacted adapter audit journal with `scene:export` scope, correlation ID and final outcome.

**Go audit attribution correction:** the current `export-projection` route calls `AgentBridge.Projection(..., exporting=true)`, which records `export_scene` in authoritative Go audit. Reusing it unchanged would mislabel `check_layout` as an export, and Go would report the projection read as success even if the later CLI failed. Add a dedicated agent `layout-projection` route that invokes the same `scene:export` authorization and collab projection operation but records `check_layout` for that read stage. Add `check_layout` to the Go tool allowlist/scope map and audit-table check constraint in migration `000033`, after the committed `000032` scene-move audit extension. The adapter audit remains the source for the *final* CLI outcome; Go audit is the authoritative record of credentialed projection access, not a claim that the layout checker completed. Correlate the two with the existing per-call ID. Document this two-stage meaning in operations guidance.

## Execution and authority

1. Obtain one Go-authorized projection through the dedicated `layout-projection` route using the caller's scoped key and `scene:export` action. Validate workspace ID, scene ID, sequence and the native content contract. Fail at existing projection bounds; do not silently truncate scene elements before checking. Resolve `frameId` against live elements and use the CLI's verified frame filter. Reject any result naming an element outside the selected frame scope. The exact nested-frame and cross-boundary arrow rule needs a fixture proving no false cross-frame issue.
2. Serialize only the authorized projection to a private ephemeral `.excalidraw` input. No key, browser cookie or server URL reaches the CLI. Run a pinned CLI version in an isolated, nonnetworked, resource-limited child/browser environment with unique temp directory, process-group cancellation and cleanup. Use a checked-in or approved font policy; `--fonts-url none` was only a probe convenience and is not a production accuracy guarantee. Do not enable the CLI's account-backed `mcp` command.
3. Cap input bytes, element count, wall time, concurrent jobs and output bytes. Current MCP `get_scene` limits (500 elements, 256 KiB) are the initial ceiling, subject to the authorized export projection contract; actual CLI memory/time limits require a bounded benchmark. A busy worker returns an explicit retryable error, distinct from the writer's sequence conflict. Reject malformed issue records, unknown IDs and output that exceeds the MCP response limit. Preserve CLI's total separately from returned count and mark truncation explicitly.
4. Recheck the caller's scene authority after the worker completes and before returning findings. If access was revoked, reveal no diagnostic data. Return the captured revision even if a concurrent writer has advanced the scene; the agent should reread before applying any fix. A call with no issues means only that this CLI version found none under the selected fonts and checks, not that the layout is correct.

## Alternatives and risks

Running `npx` and downloading a package/browser on each MCP request is unbounded and introduces a network dependency; package and browser artifacts must be pinned and reviewed at build time. Giving the CLI a direct Plus account key would bypass Whiteboard scene authority. Reusing `get_scene` alone would use `scene:read` but its 256 KiB response path cannot cover larger authorized export projections; the separate export scope is a deliberate contract choice. Writing automatic fixes inside `check_layout` would conflate diagnostics with the durable writer and two-agent conflict behavior; agents should use existing reviewed mutation tools for any fix.

Impacted code boundaries: `src/mcp/src/server.ts`, `go-client.ts`, `audit.ts` and a dedicated bounded worker; `src/backend/internal/delivery/http/handler/agent_handler.go`, `usecase/agent_bridge.go`, `usecase/agent_audit.go`, the audit constraint migration and focused tests. The collab scene schema/writer and user asset store stay unchanged. Public MCP docs gain the tool, scope, bounded issue format and diagnostic accuracy limits only after verified implementation.

Known risks are false negatives for text fit, font mismatch, false positives on intentionally overlapping design elements, frame descendants that cross boundaries, process/browser resource load and leaking another frame's IDs in diagnostics. The current probe establishes overlap and simple frame behavior only. These risks must be tested or described to users before claiming accuracy.

## Verification and docs

1. Contract tests: schema bounds; unknown/deleted frame; invalid IDs; missing `scene:export`; revoked key before and after execution; no secret or out-of-frame ID in response/audit; 256 KiB cap; no durable sequence/receipt change. Assert Go audit records `check_layout` for the authorized projection stage and the adapter audit records the final CLI outcome under the same correlation ID, including a CLI failure after a successful projection.
2. Worker tests: empty and known-overlap scenes; native frame with neighbor; nested frames; intentional overlap; bound text and arrow crossing; image element; fonts; malformed JSON; nonzero finding exit; timeout, cancellation, busy worker and temp cleanup. Compare CLI issue IDs with native editor output after save/reload. Document false negatives rather than rewriting CLI results to imply certainty.
3. Real-stack acceptance: two independent scoped agents and two browser principals edit a frame, check the same committed revision, one agent fixes an issue through the durable writer, the other observes the new revision and a changed diagnostic. Verify stale write conflict/retry and authority revocation. Repeat with the owner-supplied external agent and current production origin before a release claim.
4. After implementation, reconcile internal architecture/operations and the human [agent guide](../../../user/agents.md) plus agent-readable [MCP reference](../../../../src/frontend/public/docs/mcp.md); update the tool catalog, [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), context and release record. No public feature claim before integration and production proof.

## Outstanding acceptance

The local candidate uses `scene:export`, a separately attributed Go projection read, pinned CLI 1.3.0 and revision-bound issues. Simple whole-scene/frame behavior and scope denial pass locally. It intentionally rejects image scenes and nested-frame selection. Its process has a private temporary home, stripped environment, bundled local fonts, bounded output and a deadline; OS-level network isolation and representative fonts/assets on VM100 remain unverified. Do not promote this candidate as full Plus layout parity until those gaps and the owner-supplied external-agent scenario are tested. Element-ID selection remains deferred.
