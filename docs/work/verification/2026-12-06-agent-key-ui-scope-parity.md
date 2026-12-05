# Agent key UI scope parity — local verification, 2026-12-06

The owner-only Agent keys page now exposes all 14 scopes accepted by the Go key service. Previously the page omitted collection:read, collection:manage, folder:manage and scene:duplicate even though the corresponding MCP tools existed.

Scene selection removes and disables the four workspace-wide scopes: collection:read, collection:manage, folder:manage and scene:create. Copy scenes requires scene:export on the same key; the page explains this and disables key creation until both are selected. Existing one-time secret display and owner-only access remain.

Evidence:

- Focused React tests: 4/4 pass, including posted scopes, scene-target constraints and duplicate/export prerequisite.
- Full frontend unit suite: 246/246 passed after the new scopes were added. Frontend production build passed.
- Disposable real-stack Playwright: 1/1 passed. An owner selected the new scopes in the actual page, created a key and used it over MCP to list and create a shared collection, create a folder and duplicate a scene. The key was used only inside the test and the disposable database/container are removed afterward.

No backend scope, database schema or tool contract changed. This is a candidate branch; production and owner-supplied external-agent acceptance remain open.
