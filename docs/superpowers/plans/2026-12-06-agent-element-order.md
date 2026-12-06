# Agent Element Order Implementation Plan

**Goal:** Let a scoped MCP agent durably set complete native element draw order.

**Spec:** [WB-MCP-ELEMENT-ORDER](../../work/tickets/WB-MCP-ELEMENT-ORDER/DETAIL_DESIGN.md).

## Tasks

- [x] Add writer RED tests for exact order, preservation, unknown/duplicate/missing IDs and bound text; add `element-order` typed command and writer implementation; run GREEN.
- [x] Add Go bridge authority/audit tests RED, then tool/op binding and guarded migration `000061`; run GREEN.
- [x] Add MCP discovery/real-stack two-key tests RED, then forwarding and audit mapping; run GREEN.
- [x] Add two-browser overlap/reload acceptance and reconcile docs; run affected full suites and build.
- [x] Review diff, commit and push feature branch to both remotes. No production release without the owner-created protected source tag.
