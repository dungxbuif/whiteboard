# Frame screenshot local proof — 2026-12-06

The `feature/wb-app-wide-mcp` candidate adds `screenshot_frame({sceneRef,frameId,format:"png"|"svg"})` as the 69th MCP tool. It does not change `export_scene`. It uses the existing `scene:export` projection and principal-bound, five-minute artifact download. The adapter audit records the tool and bounded frame ID; Go records the authorized projection read under `export_scene`. No database schema change is needed.

Before rendering, `ExportService` validates the authoritative projection, selects the live native frame and recursive descendants, and fetches only referenced image assets. The isolated renderer uses Excalidraw 0.18.1 `exportingFrame` for an exact SVG crop and rasterizes that SVG for PNG. It preserves the existing process, size, deadline and access-recheck bounds.

Evidence:

- The renderer test was red against whole-scene export: a 360×240 frame returned an 880×280.5 SVG containing the neighboring frame. After the change, SVG and PNG are both 360×240; SVG excludes both frame names and the neighbor's blue content. Browser pixel sampling confirms red inside the cropped child and white background elsewhere. A separate case passes a nested 120×90 frame, empty 80×60 frame, deleted-frame denial and 4097-pixel rejection.
- The service test verifies descendant-only asset retrieval, frame metadata, two authority checks, missing-frame denial and cross-principal artifact denial.
- The focused real MCP→Go→PostgreSQL test creates a 400×300 native frame, downloads a 400×300 PNG, checks a second export-scoped agent's SVG grant and cross-principal 404, exercises the stdio remote-export route, denies a read-only key, returns `FRAME_NOT_FOUND` for an unknown ID, and checks the adapter frame audit plus Go projection audit. It passed 1/1 with disposable loopback PostgreSQL 16.
- MCP build and TypeScript check passed. The complete MCP suite passed 101/101 after the two-key integration, renderer dimension guard and browser pixel assertion. Go usecase and HTTP handler tests passed before the final adapter-only audit adjustment.

Remaining acceptance: image-heavy frames, the exact 4096-pixel edge, two fresh browser editors making concurrent changes, render-time revocation/expiry/timeout specifically for this tool, and owner-supplied external agent against a protected production release. The service-wide export/renderer tests cover general revocation, capacity and timeout but do not replace the specific frame cases. No production release was made.

Docs reconciliation: [design](../tickets/WB-PLUS-FRAME-SCREENSHOT/DETAIL_DESIGN.md), [backlog](../BACKLOG.md), [validation matrix](../VALIDATION_MATRIX.md), [architecture](../../architecture/ARCHITECTURE.md), [operations](../../operations/mcp.md), [human guide](../../user/agents.md), [agent-readable reference](../../../src/frontend/public/docs/mcp.md), [llms.txt](../../../src/frontend/public/llms.txt), [context](../../CONTEXT.md), and [changelog](../../releases/CHANGELOG.md).
