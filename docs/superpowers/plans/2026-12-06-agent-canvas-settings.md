# Agent Canvas Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a scoped MCP agent durably change the five supported canvas settings through the existing collaboration writer.

**Architecture:** The typed MCP tool sends one signed `canvas-settings` command through the existing Go agent bridge. The Node writer validates and patches the Yjs app-state map; existing sequence, receipt, and audit contracts apply.

**Tech Stack:** TypeScript, Yjs, Zod, Go, PostgreSQL, MCP SDK, Vitest, Go test.

**Spec:** [WB-MCP-CANVAS-SETTINGS detail design](../../work/tickets/WB-MCP-CANVAS-SETTINGS/DETAIL_DESIGN.md).

## Global Constraints

- Only the five existing durable app-state keys are writable.
- Require `scene:write`, exact scene target, request ID and sequence; no new key scope.
- Preserve exact replay, changed-payload denial and current candidate validation.
- Use migration `000060` for Go audit tool constraint.
- Release only through the protected `prod-<semver>` / `homelab-ops` pipeline.

## Review Focus

- Empty or unknown settings must fail before storage: Task 1 writer test.
- A patch must preserve omitted settings and native elements: Task 1 writer test.
- Tool/op mismatch and read-only key must fail: Task 2 Go test.
- Same request reused with changed values must fail: Task 3 real MCP test.
- A fresh browser must display persisted background/grid/theme: Task 3 browser test.

---

### Task 1: Typed writer command

**Files:** `src/packages/collab-contracts/src/index.ts`, `src/collab/src/commands.ts`, `src/collab/src/commands.test.ts`.

**Interfaces:** `ElementCommand` adds `{op:'canvas-settings';settings:SceneAppState}`; `commandUpdate` applies it.

- [x] Add a writer test for patch preservation and invalid settings; run it and observe RED.
- [x] Add the command type and strict writer validation; run focused tests GREEN.

### Task 2: Go authority and audit

**Files:** `src/backend/internal/usecase/agent_bridge.go`, `src/backend/internal/usecase/agent_audit.go`, `src/backend/internal/repository/postgres/agent_bridge_authority_test.go`, `src/backend/migrations/000060_agent_canvas_settings.{up,down}.sql`.

**Interfaces:** Bridge tool `set_canvas_settings` maps only to `canvas-settings` and existing signed `scene:write` grant.

- [x] Add a Go test for mismatched operation and restricted key; observe RED.
- [x] Extend the bridge allowlist and audit constraint; run focused Go test GREEN.

### Task 3: MCP, collaboration and docs

**Files:** `src/mcp/src/scene-tools.ts`, `src/mcp/src/audit.ts`, `src/mcp/src/server.test.ts`, `src/mcp/tests/scene-tools.integration.test.ts`, relevant docs listed in the spec.

**Interfaces:** `set_canvas_settings({sceneRef,requestId,expectedSequence,settings})` returns normal mutation result.

- [x] Add tool discovery and real MCP two-key behavior tests; observe RED.
- [x] Add typed MCP forwarding and audit mapping; run focused tests GREEN.
- [x] Run affected full suites and browser reload acceptance, reconcile docs with evidence, then commit and push the feature branch.
