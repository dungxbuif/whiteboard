# Agent workspace collection discovery

Status: local implementation candidate, 2026-12-06. Parent: [app-wide MCP control](../WB-MCP-APP-WIDE/DETAIL_DESIGN.md).

## Intent and boundary

An authorized agent needs to find shared collections before it can organize scenes. Human collections have `workspace` and `private` visibility. An agent key is not the owner's browser session: never substitute the key owner's user principal to read private collections. This slice adds `list_collections` and `get_collection` for workspace-visible collections only. Private collections remain unavailable to agents until an explicit owner-approved identity and sharing model exists. Mutations require separate receipt/revision design.

## Decision

Add an independent `collection:read` scope accepted only on workspace-wide keys. Both reads require a currently active key, the key creator's current workspace owner role and an enabled collections feature policy. Use the existing workspace lock for scope, role and policy checks. Repository queries constrain `visibility='workspace'`, `workspace_id`, active scene rows and owner membership. List has UUID cursor and 50-item maximum; output contains bounded collection ID, name, revision, scene count and timestamps. Get includes up to a documented scene limit and must not leak private collections or asset URLs. Go operation audit and MCP adapter journal record both operations. A missing, private, foreign or revoked target returns no data. No user impersonation, generic API proxy or new write permission.

Alternatives considered: reuse `workspace:read` (would silently widen old keys), or call the human collection service as the owner (would expose private collections). A new explicit scope and agent-specific workspace query preserve the existing authority boundary.

## Affected surfaces and verification

Go agent domain/service/repository/handler; audit check constraint migration after `000042`; typed MCP tools, scope catalog and public human/machine-readable docs. Existing human routes and collection schema stay unchanged. Test workspace and private collections in one workspace, another workspace, targeted/no-scope/revoked keys, policy disabled, pagination and bounded get; verify Go/adapter audits and two independent agents. Run disposable PostgreSQL, full focused Go/MCP suites and a fresh-browser comparison of workspace collection visibility. Release remains under the protected source-tag and `homelab-ops` contract.

## Local result

Migration `000043` extends the audit check and refuses downgrade after collection-read audit rows. `collection:read` is independent of `workspace:read` and invalid on scene-targeted keys. Repository SQL filters workspace visibility and excludes trashed/pending scenes; the service rechecks current key, owner role and collections policy under the workspace lock. The Go/PostgreSQL fixture proves two independent keys, pagination, private exclusion, missing/foreign/revoked denial, policy disable, 101-scene projection refusal and audit/down guard. The real MCP→Go→PostgreSQL test proves two keyed agents, private denial and matching Go/adapter audit. Focused Go packages, race test, 10-file/86-test MCP suite, and existing fresh-browser collection ACL/deep-link case pass locally. Production and owner-supplied external-agent acceptance remain open.
