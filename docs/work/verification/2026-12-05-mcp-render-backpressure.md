# MCP render backpressure verification — 2026-12-05

Related: [backlog](../BACKLOG.md), [agent guide](../../user/agents.md), [goal audit](2026-12-04-whiteboard-goal-audit.md).

`RenderWorker` deliberately admits one job per instance and has no in-memory queue. A second overlapping `generate_diagram` or `compile_mermaid` call can return `RENDER_BUSY` before diagram output or a scene mutation is submitted. `diagram-tools.ts` maps that error to `AccessError(429, 'RENDER_BUSY')`; the MCP tool result carries the code as an error. The writer's exact-sequence `CONFLICT` is a distinct outcome reached only after compilation. The local two-agent test observed one generation and one busy result, then used simultaneous patches to prove writer conflict/retry separately.

Verification: `cd src/mcp && npx vitest run tests/render.integration.test.ts` — **pass, 12/12** on 2026-12-05. Its overlapping-job case asserts `RENDER_BUSY`, terminates a hung worker on timeout and checks that the process exits. Source inspection confirms `generate_diagram` calls `submitMutation` only after `compileDiagram` returns; therefore a busy error from this instance does not itself append to the scene. Audit start/failure observations may still be recorded by the MCP adapter.

Agent behavior: after `RENDER_BUSY`, wait briefly and retry the **same request ID and exact arguments**. If another actor changed the scene while waiting, the subsequent submission can return `CONFLICT`; then read the current sequence and deliberately create a new request. Do not treat `RENDER_BUSY` as a successful write or immediately change the request body. A render timeout or cleanup failure is a different case and may require operator attention.

Throughput decision: keep the single-job bound for now because the current proof shows predictable backpressure rather than lost writes. A bounded queue/pool would change resource limits and runtime behavior and needs a separate design and load target under repository Rule 6. This verification does not prove production latency or concurrent capacity.
