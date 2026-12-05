---
artifact_type: detail_design
id: WB-MCP-FORMAT-GUIDES
status: in_review
owner: shared
updated: 2026-12-06
approval: owner_authorized_app_wide_agent_control
---

# Native MCP format guides

## Need and decision

The owner wants agents to control the whole Whiteboard and use feasible Excalidraw+ workflows. The [official Plus MCP catalog comparison](../../verification/2026-12-05-excalidraw-plus-mcp-catalog.md) identifies three missing read tools: `read_diagram_format`, `read_presentation_format`, and `read_freeform_format`. The local MCP already exposes typed diagram templates, native element schemas, `add_elements`, and durable scene mutation. Add three authenticated read-only MCP tools and matching `whiteboard://formats/{diagram,presentation,freeform}` JSON resources. A single versioned source defines both tool and resource results, avoiding contradictory agent instructions. No scene or workspace data is returned and no Go route, DB migration, new scope, or release secret is needed. All calls still require a valid agent key and appear in the adapter audit journal.

Each guide returns `{version:1,format,summary,workflow,example,resources,limits}`. The diagram guide points to `list_diagram_types`, `get_diagram_template`, `validate_diagram`, `generate_diagram`, and the supported Mermaid subset. The presentation guide explains that native `frame` elements are slides, direct children carry `frameId`, `magicframe` does not enter the slide navigator, and `add_elements`/`get_scene` use independent write/read scopes and exact sequences. It must explicitly state that MCP slide order, notes, reveal effects and semantic composition are not yet implemented. The freeform guide points to complete native element schemas and atomic `add_elements`, `patch_elements`, `delete_elements`, with binding/frame constraints and the same revision/retry rules. Examples use placeholders, not live IDs or secrets. The guides describe existing capabilities and do not imply Plus parity.

## Verification and docs

Write a failing MCP transport test for the three tool results, resource equality, authenticated access, and audit names; then implement. Validate examples against current MCP schemas or structural contracts where feasible. Update the human agent guide, public machine-readable MCP docs, `llms.txt`, Plus catalog, backlog and validation matrix. No operations, architecture, ERD or deployment doc change: this is an authenticated adapter-only reference surface with no new runtime configuration or data model. Production remains behind the protected source tag and ops promotion contract; local verification is not deployment.

## Local result — 2026-12-06

The failing transport test first reported missing `read_diagram_format` discovery. The 52-tool candidate now serves all three guides through tools and exact-matching JSON resources. The test proves tool discovery, tool/resource equality, presenter limits, freeform search advice, adapter audit names, and denial after key revocation. MCP HTTP/stdio transport tests pass 18/18; the full MCP suite passes 87/87 on disposable PostgreSQL when run serially to avoid the repository fixture's concurrent extension-creation race. MCP and frontend production builds pass. These guides document existing native behavior only; they do not add slide mutations or a chart/table compiler. External-agent acceptance and protected production promotion remain open.
