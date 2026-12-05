---
artifact_type: detail_design
id: WB-MCP-INVITATIONS
status: validated_local
date: 2026-12-06
---

# Agent workspace invitation lifecycle

The signed-in owner can list pending invitations, create an email-bound editor/viewer link, and revoke an unused link. MCP needs the same workflow for app-wide control. The invitation secret is disclosed only by creation and cannot be recovered from a list. No email is sent.

## Decision and contract

Add an independently grantable `workspace:invites:manage` scope for workspace-wide keys issued by the current owner. Scene-targeted keys cannot carry it; existing keys gain no invitation authority. `list_invites({workspaceId,cursor?,limit?})` pages at most 50 pending invitations by UUID and returns metadata (including the invited email, already visible to the owner) without token/hash. `create_email_invite({workspaceId,email,role})` delegates to the existing invitation usecase and returns `{invitation,inviteUrl}` once. `revoke_invite({workspaceId,inviteId})` delegates to the same usecase and returns bounded revoked metadata. Accepted, expired, revoked or foreign invitations cannot be revoked through this operation. The current owner and active key are checked for every call inside the audited workspace transaction. No invitation acceptance/registration or outbound email is added to MCP.

Creation is deliberately non-idempotent, matching the human flow: a lost response cannot recover the secret URL. The adapter must mark it non-idempotent and must not retry automatically. After uncertain completion, list pending metadata, revoke the ambiguous invitation and create a replacement deliberately. Revocation is not an automatic retry either; list state after uncertainty. Go and adapter audits record tool/scope/principal/outcome/correlation, never email, raw URL or token. MCP responses and HTTP endpoints use no-store headers; client owners remain responsible for delivering the one-time link. Extend the audit tool constraint with a guarded down migration; no invitation data schema change.

The bounded list uses a separate repository query rather than loading the human app's unbounded list. Use the existing invitation service for creation and revocation so token generation, seven-day expiry, owner lock and ACL bump remain authoritative. A foreign workspace and revoked/missing/scene-targeted scope are denied before invitation data is read or changed. Error replies do not echo email/token. Update the owner key UI, human and agent-readable MCP docs, API/runbook, backlog and validation matrix.

## Verification

Test a one-time URL, normalized email, pending page/cursor, no hash in list, two independent agent keys, exact workspace, owner loss, missing/revoked/scene-targeted scope, revoke and repeated revoke, and audit without secrets against PostgreSQL. Test real MCP through Go and two fresh browsers: owner sees invites created by agent, invited account accepts, and a revoked link fails. Run Go, MCP, frontend and build suites, then reconcile this note with actual evidence. External owner-supplied agent and protected production acceptance remain separate gates.

## Local reconciliation

Migration `000051` adds the three audit names and blocks downgrade after invitation audit rows. The Go service delegates create/revoke to the existing invitation usecase, while the agent repository pages pending invitation metadata without `token_hash`. The current owner and live workspace-wide key are rechecked inside the audited transaction. The owner key UI exposes the independent scope. Focused PostgreSQL proof covers normalized email, one-time URL, two keys, pagination, missing/foreign/revoked/scene-targeted scope, deactivated owner, invalid role/email, repeated revoke and downgrade guard. Real two-key MCP→Go→PostgreSQL and focused HTTP/stdio passed **23/23**; React key UI passed **7/7**. A fresh owner browser showed the pending invitation; a separate invitee browser accepted it; the second agent created a link and the first revoked it, and browser acceptance of that link failed (**1/1**). Go and adapter audits carried matching key/scope/call IDs and excluded the email and URL. Full Go packages passed; full frontend unit passed **249/249** and its production build passed. The first full MCP run overlapped full Go and timed out in two renderer lifecycle tests; those tests passed alone **6/6**, and the complete MCP suite then passed serially **96/96**. Protected production and owner-supplied external-agent acceptance remain open.
