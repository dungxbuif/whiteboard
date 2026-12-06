---
artifact_type: detail_design
id: WB-MCP-VERSION-CREATE
status: in_review
owner: ai
updated: 2026-12-06
approval: owner_autonomous_design_2026-12-05
---

# Agent checkpoint capture

## Behavior and authority

Add `create_scene_version({sceneRef,requestId,expectedSequence,label?,pinned?})` as a native MCP tool. It creates one immutable manual checkpoint from the current durable scene. `requestId` is a UUID; `expectedSequence` is a canonical decimal sequence; `label` is optional trimmed nonempty text of at most 255 Unicode characters; `pinned` defaults to `false`. Return bounded checkpoint metadata, no content or asset URLs. Exact same-key retry returns the same checkpoint, changed payload with the same request ID fails, and a stale sequence fails. A new checkpoint does not advance the scene content sequence. Agents can list it through the existing `version:read` tool only if their key also has that independent scope.

Introduce scene-targetable `version:manage`, never implied by `version:read` or `scene:write`. Key issuance remains owner-only; each call rechecks the live key, target, current owner scene edit access, `versionsEnabled`, and the exact signed `version:create` action. The Go operation audit and MCP adapter journal record tool, principal, scope and outcome. The version row stores `creator_kind='agent'` and the canonical agent ID. The same migration extends only the version creator constraint and audit tool constraint; its down path refuses after an agent-created version or this tool's audit row exists. Do not impersonate a user or route an agent through signed-in version HTTP handlers.

The existing Go `VersionService.Create` and Node `captureVersion` already bind request/payload/sequence, snapshot bytes, file references, checkpoint assets and event insertion. Extend their principal guards only for the declared agent create action. `FeatureService.Require` and `CapabilityService.AuthorizeCommand` map that action to `version:manage`. Node accepts agent decisions only for `version:create` in addition to its existing three scene actions; ordinary room/WebSocket access remains denied. The Go agent route uses the existing version service through an audited AgentService method. MCP schema/forwarder and agent key UI advertise the new scope. No human route or non-agent API contract changes.

Cross-language payload hashing uses Go `encoding/json` bytes. Node's canonical encoder escapes U+2028 and U+2029 in labels to match Go, even though `JSON.stringify` normally emits those separators literally. A real MCP→Go→Node test covers both separators.

## Verification and docs

First add red Go/Node/MCP tests for scope, target, owner-role loss, policy off, revocation, exact retry, changed payload, stale sequence, creator identity, dual audit and migration down guard. Run two independent keys through the real MCP→Go→Node→PostgreSQL path and observe the checkpoint from a fresh browser. Run affected full Go, collab and MCP suites, frontend key UI/build and browser targeted suite. Update `docs/user/agents.md`, public `/docs/mcp.md` and `llms.txt`, architecture, operations, changelog, backlog, context and validation matrix. Capture evidence in a dated verification note. Production promotion remains the protected owner source-tag and `homelab-ops` path; no deployment from this feature branch.

`update_scene_version` label/pin and `restore_scene_version` remain separate tasks. Restore requires `version:restore`, a pre-restore pinned recovery checkpoint, and its own destructive acceptance; it is not silently granted by `version:manage`.
