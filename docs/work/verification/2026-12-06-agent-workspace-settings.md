# Workspace settings agent control — local proof

Date: 2026-12-06. Branch: `feature/wb-app-wide-mcp`. Candidate only; no production promotion.

## Contract

Owner-created workspace-wide `workspace:settings:manage` keys can call `rename_workspace({workspaceId,name})` and `update_workspace_policy({workspaceId,requestId,expectedRevision,patch})`. Rename uses the existing 3–100 Unicode character workspace usecase. Policy uses the existing feature repository revision and mutation receipt, now retaining the agent principal. The patch accepts only the 11 public feature booleans; it cannot change members, invitations, other agent keys or provider secrets. Key and current owner role are checked before each write and before receipt replay. Go operation audit and MCP adapter journal omit name and patch payload.

Migration `000053_agent_workspace_settings` extends the Go audit tool constraint; its down migration rejects settings audit rows. The owner Agent keys page offers the independent scope and disables it for scene-targeted keys.

## Verification

- Focused PostgreSQL `TestAgentWorkspaceSettingsLifecycle`: two keys rename and update policy, exact retry, request-ID reuse, stale revision, agent-principal receipt, invalid name, foreign workspace, targeted key issuance denial, read-only scope denial, revoked key, deactivated owner, audit and down guard passed.
- Full backend `go test ./...` passed against a disposable loopback PostgreSQL 16 database.
- MCP HTTP/stdio and real MCP→Go→PostgreSQL tests passed 25/25 focused. The app-wide case exercised two keys, settings reads, mutation, exact retry, conflict, missing scope, targeted and foreign denial, plus Go/adapter audit correlation.
- Full MCP suite passed 12 files, 98 tests with both `ACCESS_TEST_DATABASE_URL` and `COLLAB_TEST_DATABASE_URL` set to the disposable database. MCP build passed.
- Frontend unit suite passed 53 files, 249 tests; frontend build passed.
- Real-stack Playwright: two settings agents changed name and policy; fresh owner/editor dashboard headings displayed the new name, and the owner API returned the updated policy revision/boolean (1/1). A separate owner browser issued the new scope from Agent keys UI and used it through MCP to rename (1/1). The first browser run used an incorrect combobox accessible-name locator; the inspected page already showed the new heading, and the corrected assertion passed.

Production-origin and owner-supplied external-agent acceptance remain pending. The disposable PostgreSQL container was stopped after verification.
