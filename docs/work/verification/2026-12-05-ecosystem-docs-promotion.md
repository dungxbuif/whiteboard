# Excalidraw ecosystem audit documentation promotion

Status: in_review. Source: the owner's request to audit Whiteboard, clean the backlog, inventory Excalidraw plugins/Plus capabilities and integrate supported agent workflows. This branch starts from the reviewed MCP integration branch and publishes research and draft designs that currently exist only in the mixed local `devtool` worktree.

Small task exemption: yes. Reason: documentation-only promotion and link/backlog reconciliation; no product API, schema, security, runtime, dependency, deployment or standards behavior changes. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. Design documents remain explicitly draft unless separately approved.

## Intended result

- Preserve the full plugin/Plus capability inventory and its direct evidence links in a reviewable branch.
- Reconcile backlog rows against the actual integrated MCP branch: implemented locally, research proof, design draft, blocked and production pending must remain distinguishable.
- Include only documentation/evidence artifacts needed to make the inventory's local links resolvable. Do not copy product code, experimental vendor packages or credentials from the mixed worktree.

## Verification

1. Copy the three top-level inventory/catalog/parity reports plus their necessary local document/image dependencies.
2. Scan local Markdown links in the promoted set, inspect new files and sizes, and check `git diff --check`.
3. Confirm the branch has no source, lockfile, CI or runtime changes, then push a draft MR targeting `feature/wb-mcp-main-integration` for review. The draft is documentation evidence, not an approval to implement the listed feature designs.

No new ADR, public product docs or migration is needed for a research-only documentation branch.

## Reconciliation and checks

The inventory, Plus feature matrix and MCP catalog were copied from the mixed local worktree with their linked probe records, draft designs and images. Three Playwright source files pulled in by document links were removed from this documentation branch; the relevant notes now name them as mixed-worktree evidence rather than linking to absent source. The branch adds 73 files under `docs/` and modifies only `docs/CONTEXT.md`, `docs/work/BACKLOG.md` and `docs/work/VALIDATION_MATRIX.md`. It includes no product source, vendored SDK, lockfile, CI or deployment file.

The backlog now has a distinct owner-audit section with 38 `WB-*` items. The proof register has the same 38 IDs and preserves `draft`, `planned`, `failing`, `blocked`, local proof and production-pending distinctions. The [read-only backlog audit](whiteboard_backlog_audit.py) reports **backlog=38, validation=38, docs=60, errors=0**. A relative-link scan over the 45 new and three changed Markdown documents reports **zero missing targets**. `git diff --check` passed. A targeted secret-pattern scan found no private-key blocks or typical GitLab/GitHub/API token shapes in the promoted docs; this is not a comprehensive secret audit.

The official [Excalidraw+ self-hosting page](https://plus.excalidraw.com/docs/self-hosting/excalidraw-plus-self-hosting) still marks Plus self-hosting in development under a future Enterprise license. The official [MCP tool catalog](https://plus.excalidraw.com/docs/mcp/tools) still distinguishes public-API and adapter tools; the local catalog now refers accurately to Whiteboard's 14-tool release candidate and complete-native-element `add_elements` contract. This spot-check does not establish a logged-in Plus workspace or live tool schemas.

This branch is a research and backlog review artifact. It does not authorize implementing any draft API, editor, auth, storage or runtime design. Public Whiteboard user/agent guides need no change because this branch introduces no product behavior; their updates are in the parent MCP integration branch.
