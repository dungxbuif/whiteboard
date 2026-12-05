---
artifact_type: detail_design
id: WB-MCP-MEMBER-READ
status: validated_local
date: 2026-12-06
---

# Agent workspace member roster

The human workspace settings page lists members; app-wide MCP does not. Add `list_workspace_members({workspaceId,cursor?,limit?})` as a bounded read under the existing `workspace:read` scope. A key must be workspace-wide, active, issued by the current owner and for the requested workspace. Scene-targeted keys cannot read the roster. Return only workspace ID, user ID, role and join time, sorted by user UUID, with a maximum of 50 rows; do not expose email, account details or identity provider data. A read has no receipt. The Go operation audit and MCP adapter journal record success and denial without member payloads.

Use a direct paged metadata query through an agent-only repository interface, rather than loading the full human roster and slicing in memory. Run it inside the existing audited workspace transaction so current key/owner authority and the page agree. Add a guarded audit-tool migration; leave the existing key scope set unchanged. Verify pagination, current-role change, scene-target/foreign/revoked/missing-scope denials, two independent MCP clients, HTTP/stdio tool discovery, and no payload in audit logs. Update owner-facing and agent-readable MCP catalogs, operations, backlog and validation. No browser UI change is required for this read-only tool; a browser roster parity check can be done against the same fixture. Member mutation, invitations and workspace settings require separate owner admin contracts.

## Local reconciliation

Migration `000049` extends the audit constraint and blocks downgrade after roster audits. The agent-only route delegates to the audited service, which rechecks the active key, workspace-wide target and current owner role inside the workspace transaction; the repository pages metadata in UUID order. The MCP catalog has 59 tools. Focused PostgreSQL tests cover pagination, bound, scene-target, foreign, missing-scope and revoked-key denial; full backend Go packages passed. Two independent MCP clients invoked the tool through real Go/PostgreSQL and produced matching Go/adapter audit records, with no email in the response. HTTP/stdio discovery and adapter route tests passed; the full MCP suite passed **94/94**. Owner-supplied external agent and production-origin acceptance remain open.
