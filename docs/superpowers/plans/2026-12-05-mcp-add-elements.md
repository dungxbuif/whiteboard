# MCP native element creation implementation plan

**Goal:** Deliver the owner-approved `add_elements` MCP contract and durable frame slide ordering.

**Architecture:** Reuse the shared native scene validator and one-command mutation bridge. Extend the Go audit allowlists and database check. Append new frame IDs in the Yjs command transaction.

**Tech Stack:** TypeScript, Zod, Yjs, Go, PostgreSQL, Vitest, Playwright.

**Spec:** [WB-MCP-ADD-ELEMENTS detail design](../../work/tickets/WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md), approved 2026-12-05.

**Global Constraints:** Preserve existing dirty checkout changes; no production deployment; keep one writer, strict schema, exact request replay and Go authority. Reconcile human and agent-readable docs.

**Review Focus:** Scope and tool/op pairing, atomic frame ordering, invalid element rejection, retry semantics and audit history.

## Task 1: Writer and frame order

Files: `src/collab/src/commands.ts`, `src/collab/src/commands.test.ts`.

1. Change the focused test to expect `presentationOrder` for a frame and to verify existing order plus multi-frame batch order; watch it fail.
2. In the `add` transaction append only newly inserted `frame` IDs to the Yjs presentation order. Preserve all existing entries; `magicframe` is a native element but not a slide.
3. Run focused collab tests and build.

## Task 2: MCP contract and resource

Files: `src/mcp/src/scene-tools.ts`, `src/mcp/src/server.ts`, MCP tests.

1. Add a failing test for tool discovery, the schema resource, valid mutation and invalid input.
2. Parse 1–100 strict native elements with the shared contract; submit exactly one `add` command and return created IDs.
3. Publish authenticated stable JSON schema resources, including frame-child example; run MCP tests/build.

## Task 3: Go audit and migration

Files: `src/backend/internal/usecase/{agent_bridge,agent_audit}.go`, backend tests, `src/backend/migrations/000030_agent_add_elements.{up,down}.sql`.

1. Test `add_elements` tool/op pairing and scope; watch failure.
2. Extend allowlists and write additive check migration. Down migration must fail if an `add_elements` audit row exists.
3. Run targeted and full Go tests; rehearse migration against disposable PostgreSQL if available.

## Task 4: End-to-end and docs

Files: focused real-stack spec; `docs/user/agents.md`, `docs/operations/mcp.md`, public MCP Markdown and `llms.txt`, API/ADR, changelog, backlog, validation matrix, context.

1. Prove two agents/two browsers, conflict/replay, no-browser-open frame ordering and revoked-key denial where infrastructure permits.
2. Update documentation to match shipped behavior and record exact verification and any unproven gates.
3. Run relevant tests, builds, documentation audit and `git diff --check`.
