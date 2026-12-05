---
artifact_type: detail_design
id: WB-MCP-SCENE-PERMISSIONS
status: in_review
date: 2026-12-06
---

# Scene member override read and agent control

The owner can set or clear an editor/viewer override for an existing member on one scene. The Members screen currently offers that write but cannot read the saved override, so it resets its selector to “Choose override…” after reload. MCP cannot perform this scene-level administration. The goal is one authoritative state visible to owner UI and agents, while workspace membership and agent-key permissions remain separate.

## Decision

Add `scene:permissions:manage` to owner-created keys; a key may target particular scenes. It grants no canvas read/write and no workspace membership mutation. `list_scene_overrides({sceneRef,cursor?,limit?})` pages at most 50 explicit override rows by user UUID, returning `userId`, `role`, `workspaceId`, `sceneId`. It never returns implicit inherited roles or account email. `set_scene_override({sceneRef,userId,role})` accepts `editor`, `viewer`, or `null`; `null` means inherit the workspace role. This is an absolute-state write through the existing `AccessService.SetOverride`, which checks current owner, live scene and target's current membership and protects the owner. Repeating a set or clear converges, though ACL version and audit may advance. A scene-targeted key can act only on its selected scenes. Old keys gain no scope.

Add the human owner GET `/api/v1/scenes/{sceneId}/members` with a bounded cursor/limit contract. The Members screen loads all pages for the selected scene and displays each member's saved override or **Inherit workspace role**. It reloads after a write. Read/write both use the current access service and PostgreSQL authority lock; no independent permission cache or direct frontend DB access. Removed/deactivated members are excluded from the read projection. The agent-only Go routes and typed MCP tools use separate bearer authorization, the same service, Go operation audit and adapter journal. Migration `000052` expands only the audit tool-name constraint with a guarded down migration.

## Verification and documentation

Use disposable PostgreSQL to test list pagination, set/editor/viewer/clear, owner protection, absent member, deleted scene, foreign workspace, scene-targeted/missing/revoked key, ACL version and downgrade guard. Exercise two independent MCP keys and fresh owner/editor/viewer browsers: saved selector state after reload and effective edit/view access changes. Test no scope leakage or email in agent list/audit. Run Go/MCP/frontend suites and build; update internal API/ops/backlog/validation and human/agent-readable MCP docs. The existing member invite/role flow remains unchanged. Production-origin and owner-supplied external-agent acceptance remain open.
