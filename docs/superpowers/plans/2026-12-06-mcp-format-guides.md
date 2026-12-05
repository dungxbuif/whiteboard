# MCP format guides plan

Scope: add the three documented Plus-style format guides as truthful native Whiteboard MCP references. The owner previously authorized autonomous design and implementation.

1. Add an MCP HTTP test in `src/mcp/src/server.test.ts` for authenticated tool discovery, tool output, resource output equality and audit attribution for `read_diagram_format`, `read_presentation_format`, `read_freeform_format`. Run it red against the current server.
2. Add `src/mcp/src/format-guides.ts` as the single versioned source of guide content and read-only tool/resource definitions. Keep all examples aligned with `sceneSchemas` and current diagram tools. Wire it through `src/mcp/src/server.ts` and the no-scope entries in `src/mcp/src/audit.ts`. Build and run the focused test green.
3. Reconcile `docs/user/agents.md`, `src/frontend/public/docs/mcp.md`, `src/frontend/public/llms.txt`, the Plus capability catalog, backlog and validation matrix. Run the full MCP suite and frontend build, inspect `git diff --check`, then commit and push the feature branch to GitLab and GitHub. Do not deploy production.

Review focus: no guide may claim an unimplemented slide mutation or diagram family; all tool/resource calls remain authenticated and audited. No Go migration or schema change is necessary.
