---
artifact_type: detail_design
id: WB-MCP-WORKSPACE-SETTINGS
status: in_review
date: 2026-12-06
---

# Agent control of workspace name and feature policy

The owner dashboard can rename a workspace, and the authenticated owner API can change its feature policy. MCP can read both, but cannot set them. The goal is bounded agent control of these same settings with current owner authority and an independent workspace-wide scope, without granting member, invitation or key administration. The current dashboard has no feature-policy editor; browser acceptance therefore reads the owner API response and checks the renamed dashboard.

## Contract

Add `workspace:settings:manage` to owner-created keys. It cannot be combined with scene targets. `rename_workspace({workspaceId,name})` trims and accepts 3–100 Unicode characters, sets an absolute name and returns only `{id,name}`. Repeats converge; a failed response can be followed by `get_workspace`. It calls the existing workspace usecase under the agent operation transaction.

`update_workspace_policy({workspaceId,requestId,expectedRevision,patch})` accepts a UUID request ID, positive decimal revision string and a nonempty object containing only the existing 11 policy booleans. It returns the same public policy shape as `get_workspace_policy`. The existing feature repository receipt records agent principal ID and payload hash; exact retry returns the original result, changed input with the same ID fails, stale revision conflicts, and current key/owner authority is checked before receipt replay. The patch cannot change workspace name, membership, agent keys, identity provider secrets or retention policy values. Policy changes may disable features for all members, so tool discovery describes this effect and the agent guide instructs reading the current policy and using a deliberately chosen patch.

Add agent-only Go routes and typed MCP tools. Go operation audit and MCP adapter journal record tool/scope/outcome/correlation only, without name or patch. Migration 000053 extends the audit tool constraint with a guarded down migration. The owner key UI exposes the scope and excludes it for scene-targeted keys. Existing user routes and auth remain the authority for browser owners.

## Verification and documentation

Disposable PostgreSQL: two keys, rename, policy update/read, exact receipt replay, request-ID reuse, stale revision, missing/revoked/targeted/foreign keys, current owner removal/deactivation, audit and down guard. Real MCP→Go→PostgreSQL checks both tools and dual audit. Fresh owner/editor browsers see the changed name/policy and the affected feature behavior. Run Go/MCP/frontend suites and build. Reconcile internal API, operations, backlog/matrix and human plus agent-readable MCP docs. No production release until protected tag promotion and owner-supplied external-agent acceptance.
