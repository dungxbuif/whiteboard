---
artifact_type: detail_design
id: WB-MCP-SHARE-LINKS
status: validated_local
date: 2026-12-06
---

# Agent scene share-link lifecycle

Browser acceptance found a status presentation defect: after live ACL invalidation the guest receives `resync_required`, the socket closes, and renewal returns HTTP 404. The transport enters `revoked`, but the canvas status label chose its generic error text before the explicit revoked label. The revoked label now remains visible while recovery messaging is retained; a live guest revocation passed with two MCP agents and two browsers.

The owner wants MCP to control the whole Whiteboard app. The human app already creates, lists and revokes scene share links; the 55-tool baseline had no link operations. This slice adds those three actions through the existing Go authority and operation audit, without granting a scene-write key sharing powers. The implementation candidate has 58 tools.

## Contract and authority

- Introduce independent scene:share scope. An owner may issue a scene-targeted key with this scope. Every call revalidates the active key, exact scene target, creator's current workspace owner role, live scene and requested workspace before reading any receipt or link row. No agent can share a foreign, trashed or hidden pending scene. Existing keys gain no new scope.
- list_share_links takes sceneRef, cursor and limit (1–50); return ID, access, allowComments, active and expiresAt only, in stable UUID order. Never return token hash, password hash or raw token.
- create_share_link takes sceneRef, UUID requestId, access=view|edit, allowComments, optional password (6–72 UTF-8 bytes) and optional future expiresAt. Return bounded link metadata and the raw token only on create or exact retry while active. Human sharing behavior for access, password and expiry remains unchanged. MCP may construct a public URL from the token; the Go response does not guess deployment origin.
- revoke_share_link takes sceneRef and link ID, sets active=false; exact repeated calls converge. A link from another scene is inaccessible. Revocation invalidates public access and existing guest sessions through the current link revision/active checks.
- The Go operation audit and MCP adapter journal record success and denial under scene:share, never raw token/password. The agent key UI exposes the scope with an explicit Sharing label.

## Exact retry without stored plaintext

The authenticated Go handler derives a 32-byte share secret as HMAC-SHA256 keyed by the already-verified raw agent bearer key over a versioned, domain-separated encoding of workspace ID, scene ID and UUID request ID. Base64url yields the same 43-character token on every exact retry, including after API process restart. Knowledge of a link token does not reveal the agent key. Different keys, scenes or request IDs produce distinct tokens. The token is never logged and only its SHA-256 hash enters share_links, matching existing human links.

Migration 000048 adds agent_share_link_create_receipts keyed by workspace, key and request ID with a keyed HMAC of the canonical input, link ID and bounded metadata response, but no raw token or password. The link, receipt and Go operation audit commit under the same workspace transaction. On an authorized exact retry while the link is active, return its current metadata and re-derived token without creating another link. Changed input under the same key/request ID returns REQUEST_ID_REUSED. Once revoked, that create ID returns NOT_FOUND instead of reissuing a dead token. A revoked key or lost owner/scene authority cannot replay. The down migration refuses existing receipts or share-tool audit rows. Preserve this schema during rollback after use.

## Limits and proof

Request bodies are bounded, strict JSON. Password hashing may occur only after initial authority validation; recheck under the workspace transaction before insertion. List queries select only public metadata with a 50-row maximum. Reject malformed UUIDs, repeated request IDs with different payloads, invalid access/password/expiry and unsafe large output. Test two independent keys, separate scopes/scene targets, owner role loss, key revocation, exact and changed retries, concurrent same-key calls, link token entropy and no plaintext persistence, public view/edit/password/expiry behavior, revoke of an already-used guest session, two fresh browser principals and Go/MCP dual audit. Run full Go, MCP and frontend suites before documenting local validation.

This slice covers scene-wide share links. Slide-only share/embed, invitations, member management, domain policy and live-presentation links remain separate parts of the app-wide goal. Production promotion follows the protected source tag and homelab-ops pipeline only.

## Implementation reconciliation

Task B makes the previous Unicode correction explicit in a dedicated agent DTO
and adds byte-boundary, exact HTTP method/body and public-session exchange
regressions. The bounded change leaves usecase/hash/lock/audit behavior with the
controller. [Task B design and evidence](../../bugs/WB-MCP-SHARE-UNICODE/DETAIL_DESIGN.md).

The Go service, HTTP routes, migration `000048`, owner key UI and three MCP tools are implemented on the feature branch. `scene:share` is independent of scene read/write/export. Bcrypt happens after an initial authority/receipt check and before the audited workspace transaction; authority and receipt are checked again inside it. A focused six-byte Unicode password regression failed before the agent HTTP DTO stopped applying the human validator and passes under the agent's documented byte contract. [Local verification](../../verification/2026-12-06-agent-share-links.md) records Go, MCP, frontend and real two-agent/two-browser results. Owner-supplied agent and protected production acceptance remain open.
