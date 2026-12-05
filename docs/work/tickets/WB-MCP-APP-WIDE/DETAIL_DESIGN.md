# App-wide MCP control: capability gap

Status: draft. Owner requirement (2026-12-05): “MCP là control toàn app”. Related: [embedded agent](../WB-EMBEDDED-AGENT/DETAIL_DESIGN.md), [native MCP](../../../decisions/0011-native-mcp.md).

Current MCP has 14 tools centered on workspace/scene listing, scene creation, native drawing, activity and export. The browser app also manages workspace membership, folders, scene moves/trash, collections, sharing, comments, versions, presentation and settings. These actions do not all have agent MCP tools today. Do not describe the current catalog as full-app control.

Proposed design: extend the Go agent API and MCP adapter in bounded capability groups, reusing existing Go authorization and mutation/audit paths. Discovery and read actions first; lifecycle changes second; collaboration and workspace administration last. Each mutation needs explicit scope, target, idempotency/receipt behavior, and live denial tests. Protect the frozen release contract and maintain human and machine-readable tool catalogs. No direct browser control or raw SQL tool. The owner has authorized autonomous design and execution in this conversation; detailed API mapping and validation are the next implementation step.
