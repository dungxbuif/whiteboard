# Agent feature activity feed design

Status: implementation candidate on `feature/wb-app-wide-mcp`.

## Intent and affected surfaces

The browser Activity panel reads retained workspace feature events and scene feature events. `get_scene_activity` is a separate collab sequence log, so two new MCP reads are needed: `list_workspace_activity({workspaceId,cursor?,limit?})` and `list_scene_feature_activity({sceneRef,cursor?,limit?})`. Both return `{items,nextCursor?,retainedSince?}` with the same safe event projection and opaque cursor as the human feed. `limit` defaults to 25 and is at most 50; cursor length is bounded and validated by Go. Add an independent agent key scope `activity:read` to owner key issuance and the settings UI. A scene-targeted key may call only the scene tool for one of its allowed scenes; the workspace tool needs an unrestricted key. No canvas or event mutation is implied.

## Authority and implementation

Go adds agent-only GET `/api/v1/agent/workspaces/{workspaceId}/activity` and GET `/api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/feature-activity`, both with `cursor` and `limit` query parameters. The service checks an active key with `activity:read`, exact workspace and optional scene target, current owner role, live scene read access, and the workspace `activityEnabled` policy at each call. It calls the existing ActivityService cursor/paging implementation and PostgreSQL repository for the key creator's currently visible feed, passing the creator ID only as an explicit repository visibility subject. The agent principal remains `PrincipalAgent`; it is never rewritten as a user principal. The repository already selects only `safe_metadata` and hides deleted scenes. Workspace-level events are excluded from the scene route. The owner role is rechecked before reading the feed, so demotion/revocation fails. The scope is independent from `workspace:read`, `scene:read` and collab activity.

Go operation audit and the MCP adapter journal record exact tool, scope, scene/workspace and outcome. A new guarded migration extends the audit name constraint. The adapter validates strict inputs and bounded output shape, preserving the cursor as opaque data. Public human MCP guide and `llms.txt`, internal architecture/API, operations, backlog and validation matrix are updated after implementation.

## Verification plan

- Go/PostgreSQL tests: seeded workspace and scene feature events; two independent keys, workspace versus scene target, limit/cursor, current owner demotion, revoked key, disabled policy, foreign workspace/scene, and audit rows.
- MCP tests: discovery, input rejection, route/parameter forwarding, bounded response, audit mapping and HTTP/stdio transport.
- Real stack: owner and editor browsers see the same authorized event feed as agents after a comment/collection action; pagination and no cross-workspace or workspace-wide leakage from a scene-targeted key. Two agents call in parallel and the browser remains functional.
- Full relevant build/tests, documentation reconciliation and feature-branch push. Production acceptance follows the protected owner-tag/ops pipeline.
