# Embedded figure agent: local verification

Ticket: [WB-EMBEDDED-AGENT](../tickets/WB-EMBEDDED-AGENT/DETAIL_DESIGN.md). Stacked branch: `feature/wb-embedded-agent`, on native figures. No production deployment.

| Command | Result | Scope |
| --- | --- | --- |
| `rtk npm ci` in `src` | pass | Root lockfile with existing workspace diagram-kit linked into frontend |
| `rtk npm run build --workspace @collab/contracts`, then `@collab/diagram-kit` | pass | Shared native compiler |
| `rtk go test ./internal/usecase ./internal/delivery/http/handler` | pass, 309 tests | AI plan parsing/allowlist and existing handlers |
| `rtk npm exec -- vitest run src/store/ai-store.test.ts src/components/whiteboard/ai-command-panel.test.tsx` in frontend | pass, 4/4 before four-preset follow-up | Typed compile, invalid data rejection, explicit Apply, stale scene disable |
| `rtk npm run test:unit --workspace devtool-dashboard` | pass, 242/242 | Full frontend unit regression including all four presets |
| `rtk npm run build --workspace devtool-dashboard` | pass | TypeScript and production bundle; diagram-kit loads on demand |

Human and AI-readable diagram/MCP guides, `llms.txt`, [figure planning API](../../../src/frontend/public/docs/ai-figure-plan.md), architecture, requirements, backlog, validation matrix, context and changelog were updated. No DB or deployment config changes. The tests mock the model response; no configured live provider or fresh authenticated editor browser was used. No claim of production acceptance or complete app-wide MCP control. Related MCP gap: [WB-MCP-APP-WIDE](../tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md).
