---
artifact_type: detail_design
id: WB-MCP-VERSION-METADATA
status: in_review
owner: ai
updated: 2026-12-06
approval: owner_autonomous_design_2026-12-05
---

# Agent checkpoint metadata edit

## Problem and boundary

The human API can relabel and pin a saved checkpoint, but MCP can only create/read/diff it. Add `update_scene_version({sceneRef,versionId,requestId,expectedRevision,label?,pinned?})` using the existing scene-targeted `version:manage` scope. This is the metadata portion of G01 in the [app-wide gap audit](../../verification/2026-12-06-app-wide-mcp-gap-audit.md); restore remains separate. Inputs require a UUID version/request ID, canonical positive decimal metadata revision, and at least one changed field. `label` is trimmed nonempty text of at most 255 Unicode characters when supplied. No clearing label until an explicit null contract exists. Response is bounded checkpoint metadata without content/assets. A successful edit increments metadata revision only; no scene content sequence change.

## Authority and execution

Use an agent-only Go route and `AgentService` audited method to call existing `VersionService.SetMetadata`; never impersonate a user or proxy the human handler. Recheck live key, exact scene target, current owner edit access and enabled history on every call, including retries. `version:read`, `scene:write` and an unrelated scene target confer no edit. Existing `FeatureService.Mutate` provides one durable receipt for the tuple principal/action/request/payload and rechecks authority before replay. Existing `VersionRepository.SetVersionMetadata` supplies revision compare-and-swap. Attribute the feature event to `agent`, not `user`. Extend the audit tool CHECK through a guarded migration. No new version table fields and no Node writer change.

Avoid a broad generic version write scope: capture/edit share `version:manage`, while restore remains `version:restore`. Avoid a general agent-to-human HTTP proxy because it loses principal attribution and makes user session authority ambiguous. No ADR is needed because this follows the accepted native MCP boundary.

## Verification and docs

Go focused and disposable PostgreSQL tests: two keys, target/scope/owner-role/policy/revocation denial, exact retry, changed-payload reuse, stale/concurrent revision, event actor, Go audit, migration down guard. MCP schema/route and two-key real MCP→Go→PostgreSQL integration: label and pin changes, old revision conflict, independent read, adapter audit. Browser: owner/editor History shows changed label/pin after reload. Run affected full Go/MCP/frontend suites, build, and reconcile `docs/user/agents.md`, served `/docs/mcp.md` and version history, `llms.txt`, architecture, operations, backlog, context, changelog and validation matrix. Record exact commands and limits in dated proof. No production release from this feature branch.
