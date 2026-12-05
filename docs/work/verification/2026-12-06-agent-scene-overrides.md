# Scene permission agent control — local proof

Date: 2026-12-06. Branch: `feature/wb-app-wide-mcp`. Candidate, not deployed.

## Shipped contract

The owner Members screen reads explicit overrides for a selected scene and displays the saved editor/viewer role or Inherit. It reloads after a successful change. Human GET `/api/v1/scenes/{sceneId}/members?cursor&limit` and the agent list tool return only UUID/role rows, up to 50 per page. MCP `list_scene_overrides({workspaceId,sceneId,cursor?,limit?})` and `set_scene_override({workspaceId,sceneId,userId,role})` use a separate `scene:permissions:manage` scope. `role:null` clears the override. Current owner, scene target, live scene and current member checks run on each operation. The existing ACL version and effective scene access change through `AccessService`.

Migration `000052_agent_scene_permissions` adds two allowed Go audit tool names, with a guarded down migration. Go operation audit and MCP adapter journal record tool, scope, outcome and call ID without member email or role payload. No key gains the new scope automatically.

## Verification

- Focused PostgreSQL `TestAgentSceneOverrideLifecycle`: two keys set/list/clear, pagination, effective editor→viewer access, owner and absent-member denial, scene target, missing scope, revoked key, audit and down guard passed.
- `ACCESS_TEST_DATABASE_URL=... go test ./...` passed all backend packages against disposable loopback PostgreSQL 16.
- `ACCESS_TEST_DATABASE_URL=... COLLAB_TEST_DATABASE_URL=... npx vitest run --maxWorkers=1` in `src/mcp`: 12 files, 97 tests passed. The first run omitted `COLLAB_TEST_DATABASE_URL` and one unrelated activity test attempted default role `test`; rerun with both fixture URLs passed.
- MCP HTTP/stdio focused tests: 23/23 passed; real MCP→Go→PostgreSQL app-wide multi-agent test passed 1/1, including two-key override transfer and targeted-key denial.
- Frontend unit suite: 53 files, 249 tests passed; frontend and MCP builds passed.
- Real-stack Playwright `multi-agent.spec.ts --grep "scene permission agents"`: 1/1 passed. Agent A lowered an editor to viewer, agent B read the override, fresh owner Members and editor canvas reflected view-only access; agent B restored editor, both browsers reflected edit; owner cleared to Inherit and agent list became empty.

Protected production and owner-supplied external-agent acceptance remain pending. Disposable PostgreSQL container was stopped after verification.
