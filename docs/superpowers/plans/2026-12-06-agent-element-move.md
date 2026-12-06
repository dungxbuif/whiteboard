# Agent Relative Element Movement Plan

**Goal:** Move a native draw block in a large scene without a complete ID permutation.

**Spec:** [WB-MCP-ELEMENT-ORDER-LARGE](../../work/tickets/WB-MCP-ELEMENT-ORDER-LARGE/DETAIL_DESIGN.md).

## Tasks

- [x] Add writer RED tests for sibling movement, bound text, frames, invalid targets and large-scene update size; implement typed `element-move` command and run GREEN.
- [x] Add Go authority/audit tests RED, then bridge binding and migration `000062`; run GREEN.
- [x] Add MCP schema/discovery and real two-key/large-scene tests RED, then forwarding/audit; run GREEN.
- [x] Add live two-browser overlap/reload proof, reconcile human and agent docs, run affected full suites/builds.
- [x] Independent review and final verification; commit and push both remotes. No protected production release without an owner-created source tag.
