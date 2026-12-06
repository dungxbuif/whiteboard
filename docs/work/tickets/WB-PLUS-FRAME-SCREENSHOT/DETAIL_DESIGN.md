---
artifact_type: detail_design
id: WB-PLUS-FRAME-SCREENSHOT
status: in_progress
owner: shared
updated: 2026-12-06
approval: pending_specific_design_review
---

# Agent screenshot of one presentation frame

## Source and purpose

The owner's goal is for agents to control Whiteboard and reach the current Excalidraw+ functional set. The [official Plus changelog](https://plus.excalidraw.com/changelog) advertises MCP screenshots of scenes and frames; the [official frame renderer reference](https://plus.excalidraw.com/docs/cli/commands/render) says a single frame render is clipped to its bounds. The [paid-feature register](../../verification/2026-12-04-excalidraw-plus-parity.md), [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), [MCP operations guide](../../../operations/mcp.md), [human agent guide](../../../user/agents.md), and [agent-readable MCP reference](../../../../src/frontend/public/docs/mcp.md) distinguish this from the existing full-scene `export_scene` PNG/SVG/JSON.

Baseline proof: `exportSchema` rejected `frameId`, and `ExportService` passed the full authorized projection to `RenderWorker`. A native 360×240 frame with an overflowing child produced a 380×280 whole-scene PNG, including label/padding. The owner previously authorized autonomous design and implementation of Plus and app-wide MCP features. The specific design review field remains pending for final acceptance; [local implementation proof](../../verification/2026-12-06-frame-screenshot.md) records what is now verified and what remains.

## Contract decision

The local candidate adds a read-only `screenshot_frame` MCP tool with `{sceneRef, frameId, format: "png" | "svg"}`. Keep `export_scene` unchanged for whole-scene JSON/SVG/PNG. Return the existing principal-bound artifact grant shape (`id`, MIME, expiry, URL, scene revision), plus `frameId`, output width and height. Require `scene:export`; the MCP adapter audit records the tool and bounded frame ID, while Go audits its authorized projection read as `export_scene`. An arbitrary element ID, deleted frame or frame from another scene returns a bounded `FRAME_NOT_FOUND` error. There is no write, sequence advance or receipt.

## Rendering boundary

Implementation probe (2026-12-06): the pinned Excalidraw 0.18.1 export API exposes `exportingFrame` for both SVG and canvas exports. First verify this native path against exact bounds, labels, overflowing children and neighboring frames. If it preserves those semantics, use it to generate the cropped SVG, then rasterize that same SVG for PNG. The agent still supplies only an authorized frame ID; no raw crop rectangle crosses the MCP boundary.

- Fetch one authorized durable projection and validate its scene. Resolve the live frame by exact ID and `type=frame`. Collect only that frame and recursive descendants through `frameId` ownership; do not include neighboring frames or free-floating scene elements. Preserve original element coordinates, nested frame relationships and native styling. Resolve raster assets only for included live image elements.
- Render inside the existing isolated worker. Add an explicit frame crop rectangle to the render job; crop the exported SVG to the frame's exact inner rectangle in scene coordinates, with no scene padding or frame label. Rasterize **that cropped SVG** for PNG so both formats have matching content and dimensions. The crop must retain the frame's background and handle children crossing its edge. Reject invalid geometry, non-finite dimensions and output beyond current 4096-pixel/20-MiB/10-second limits. A larger deck belongs to the separately designed asynchronous slide exporter.
- Keep the existing worker CSP, process kill, asset MIME/dimension validation, one-active-job backpressure, five-minute artifact TTL and per-download access recheck. Recheck scene authority after rendering before issuing a grant. If access is revoked during rendering, return no artifact. Do not forward an owner key to the sandbox or fetch assets for other frames.
- The result is a screenshot of the authoritative revision captured for this request, not a live browser viewport. Include the revision in the response so agents can compare it with `get_scene` or retry after concurrent edits. Do not accept client-supplied scene JSON or arbitrary crop coordinates.

## Alternatives

Adding optional `frameId` to `export_scene` mixes whole-scene JSON semantics with frame screenshots and changes an established strict schema. Running the Excalidraw CLI per request adds a second browser/process and an unproven production compatibility surface. The dedicated tool reuses current authentication, artifact and sandbox boundaries while making frame semantics explicit. The existing `exportToBlob` path uses whole-content bounds; PNG should be produced from the cropped SVG to avoid divergent framing.

## Verification and documentation

1. Test a 360×240 frame with an overflowing red child and a separate colored neighboring frame: PNG dimensions exactly 360×240; SVG viewBox and rasterized pixels exclude the neighbor, label and overflow. Test nested frames, image bytes, deleted frame, missing ID, empty frame, malformed coordinates and 4096 px boundary. Compare SVG and PNG content, not just MIME.
2. Exercise MCP with two scoped keys and two browser editors: frame screenshot at one revision, concurrent edit, fresh screenshot revision, revoked-key denial, five-minute expiry and cross-principal artifact denial. Confirm no mutation audit/receipt or scene sequence advance. Test `RENDER_BUSY` and timeout cleanup.
3. Run MCP schema/unit/integration, renderer security and frontend frame-slide suites. Visually inspect a disposable artifact against the real canvas frame. Production-origin canary with the owner-supplied external agent remains a release gate.
4. After verified implementation, update human agent/export guidance, agent-readable MCP reference and tool catalog, backlog, validation matrix, architecture, context and changelog. No public docs claim this tool until the frame crop is proven. If requested resolution exceeds the current sync limits, return a clear capacity error and direct users to the reviewed slide-export path once available.

## Local decision and remaining review

The owner authorized autonomous design and implementation of app-wide MCP and feasible Plus behavior. The local candidate uses a dedicated tool with `scene:export` and principal-bound download. The renderer probe confirms that Excalidraw's native frame export excludes the visible canvas label and padding. Specific design sign-off, full edge-case verification and production release acceptance remain open; see [proof](../../verification/2026-12-06-frame-screenshot.md).
