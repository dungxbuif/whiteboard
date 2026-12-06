# Agent Checkpoint Capture Plan

**Goal:** Let a scoped agent capture an immutable scene checkpoint with exact sequence and audit.

**Spec:** [WB-MCP-VERSION-CREATE](../../work/tickets/WB-MCP-VERSION-CREATE/DETAIL_DESIGN.md).

## Tasks

- [x] Go RED authority and migration tests; add `version:manage`, audited AgentService route, version creator migration and GREEN.
- [x] Node RED tests for agent `version:create` decision and checkpoint creation; extend only this action and run GREEN.
- [x] MCP RED discovery and real two-agent tests; add typed tool and scope audit, run GREEN.
- [x] Update key UI, human and agent docs, and run Go/collab/MCP/frontend/browser verification.
- [x] Independent review, reconcile proof, commit and push branch to both remotes. No production release.
