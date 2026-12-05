---
artifact_type: detail_design
id: WB-MCP-MEMBER-MANAGE
status: validated_local
date: 2026-12-06
---

# Agent workspace member role and removal

## Local reconciliation

Migration `000050` adds both tool names to the operation-audit constraint and prevents downgrade after either has an audit row. The owner key UI exposes the separate workspace-wide scope. The Go agent service rechecks current key/owner authority and calls `AccessService.SetMember` inside the audited workspace transaction. The two typed MCP tools are included in the 61-tool local catalog. Focused PostgreSQL checks cover role set/repeat, owner protection, invalid role, foreign workspace, scene-target rejection, missing scope, revoked key, removal/repeat and migration-down guard. Two real MCP agents changed one member in sequence and removed them with correlated Go/adapter audits; the full MCP suite passed **95/95**. The owner Members page and a fresh editor browser reflected the role changes, then the removed editor lost scene access in a real-stack browser case **1/1**. The existing human service remains responsible for SCIM provenance; an agent-specific SCIM membership fixture, owner-supplied external agent and protected production canary remain open.

The human Members screen can set an existing editor/viewer role or remove an existing member. MCP can read a bounded roster but cannot perform either mutation. Add a separate `workspace:members:manage` scope, available only on workspace-wide keys created by the current workspace owner. Existing keys gain no new scope, and a scene-targeted key cannot carry this scope. The owner key settings page must expose **Manage members** and disable it when scene targets are selected.

`set_member_role({workspaceId,userId,role})` accepts exactly `editor` or `viewer` and sets that member's absolute role. `remove_member({workspaceId,userId})` removes an existing member. The agent service revalidates active key, exact workspace, workspace-wide target and current owner in the audited workspace transaction, then calls the existing `AccessService.SetMember` with the owner as actor. That service already protects the owner/self and handles SCIM membership provenance; do not write directly to `workspace_members`. A successful response is bounded `{workspaceId,userId,role}` for set or `{workspaceId,userId,removed:true}` for remove. Repeating the same role converges. Repeating remove after the member is gone returns the existing not-found result; the caller can use `list_workspace_members` to confirm absence after an uncertain response. The key ID, emails and account details never appear in responses.

The Go operation audit and MCP adapter journal record tool, scope, principal, outcome and correlation ID, without role payload. Add a guarded migration for the new audit values; no member data schema change. Tests must cover two independent keys, current owner and target restrictions, missing/revoked scope, owner/self protection, role change and removal visible through the human roster, SCIM-owned membership behavior, Go/adapter audit and a fresh browser reload. Update internal API/operations, owner-facing and agent-readable MCP docs, backlog and validation. Invitations, scene overrides and workspace policy/settings remain separate work.
