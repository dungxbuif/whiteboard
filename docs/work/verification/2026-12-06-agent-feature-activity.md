# Agent feature activity: local verification

Status: feature-branch candidate. Owner-supplied external agent and protected production acceptance remain open.

## Contract

The two feature-feed tools are `list_workspace_activity({workspaceId,cursor?,limit?})` and `list_scene_feature_activity({sceneRef,cursor?,limit?})`. Both require the independent `activity:read` scope, current owner role and enabled Activity policy. A scene-targeted key can use only the scene tool for an allowed live scene. Pages default to 25 and permit at most 50 safe feature events. The opaque cursor is separate from `get_scene_activity`'s numeric canvas sequence. Go and MCP limit its length to 512 characters. Migration `000070` extends the Go operation-audit name constraint with a guarded down path.

## Evidence

- Backend worker: full `go test ./...`, `go vet ./...` and diff check passed. New PostgreSQL/HTTP tests cover both routes, paging, invalid cursors, scene target and foreign workspace denial, owner demotion, policy disable, key revocation, audit and migration rollback.
- MCP/UI worker: focused MCP, HTTP/stdio and audit tests **75/75**, owner Agent settings UI tests **12/12**, scene integration rerun **5/5**, and both MCP/frontend builds passed. Strict tool schemas and bounded response validation are covered.
- Integrated MCP build passed after cherry-pick. Real-stack Playwright `agent-feature-activity.spec.ts` passed **1/1** with disposable PostgreSQL, object store and live Go/MCP/frontend runtimes. Two independent keys requested workspace and scene pages; two browser principals saw the corresponding Activity UI. The test compared agent event IDs to human API pages, followed an opaque cursor, rejected workspace reading by the scene key and foreign scene/workspace reading, verified Go and adapter audit, then denied reads after policy disable, owner demotion and key revocation.
- After aligning MCP's cursor bound with Go at 512 characters, integrated focused MCP tests passed **34/34** and the full MCP suite passed **330/330 across 23 files**. The first full-suite attempts failed because the required disposable database URL was unset and then because `pg_trgm` was not installed in a stable `public` schema for parallel test schemas. Setting both `ACCESS_TEST_DATABASE_URL` and `COLLAB_TEST_DATABASE_URL` to the disposable loopback database and installing `pg_trgm`/`pgcrypto` in `public` resolved the fixture setup; the code suite passed unchanged.
- Official `svg-to-excalidraw@0.0.2` was evaluated independently during this work. Its output does not match the current native schema and a text fixture silently produces zero elements; [probe](2026-12-06-svg-converter-compatibility-probe.md). No plugin dependency was added.

## Limits

This proves the activity slice locally, not all app-wide controls. Live presentation host/audience operation, some library/admin workflows and other plugin adapters remain in the backlog. The owner's external agent and production release have not been run.
