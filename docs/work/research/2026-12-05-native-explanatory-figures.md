# Native explanatory figures: source research

Status: research for [WB-NATIVE-FIGURES](../tickets/WB-NATIVE-FIGURES/DETAIL_DESIGN.md). Source checked 2026-12-05.

## Primary sources

- [drawing-excalidraw-figures README](https://github.com/nv-minh/drawing-excalidraw-figures): an MIT-licensed Codex/Claude skill and Python CLI that takes a short JSON figure spec and emits editable `.excalidraw`, token-colored SVG, and light/dark PNG. It is a separate project, not Excalidraw+.
- [Spec reference](https://github.com/nv-minh/drawing-excalidraw-figures/blob/main/references/spec.md): primitives include box, arrow, line, text, frame, cells, axis, span, plot, table, and other metaphoric components. Its examples include matrix 2×2, funnel, causal loop, timeline, sequence, swimlane, and thresholds. The spec emphasizes numbers and relationships that carry meaning, rather than generic boxes.
- [MIT license](https://github.com/nv-minh/drawing-excalidraw-figures/blob/main/LICENSE): permits reuse with notice. This implementation draws from the concepts; it does not copy source code or bundle the Python renderer.
- [Excalidraw+ feature comparison](https://plus.excalidraw.com/plus): current Plus features include cloud workspace, presentations, real-time collaboration, comments, text-to-diagram, wireframe-to-code, MCP, API, and exports. It is an independent commercial product. This ticket adds explanatory figures to Whiteboard's own native MCP compiler, not the Plus service or brand.

## Fit with this repository

Whiteboard already has 19 editable native diagram presets via `@collab/diagram-kit`, plus `list_diagram_types`, `get_diagram_template`, `validate_diagram`, and `generate_diagram` MCP tools. The browser renderer normalizes compiled elements with the pinned Excalidraw 0.18.1 runtime. MCP `generate_diagram` writes through the durable Go/Node scene command path and accepts `dryRun`. `export_scene` already provides editable JSON and SVG/PNG output; a second export pipeline would duplicate it.

The linked project's local Python/Playwright renderer, CSS token SVG, language extraction, and human review workflow should remain reference ideas. Its JSON spec is broader than the current Whiteboard scene contract and cannot be passed unmodified as a native scene. Start with bounded typed figure presets that compile to existing native elements. Do not import its Python runtime into the MCP image.

## Figure choices and open boundaries

| Figure | Visual claim | Native contract | Boundary |
| --- | --- | --- | --- |
| Matrix 2×2 | Two axes classify four quadrants | Four titled editable cells and axis labels | Fixed four cells |
| Threshold | Values cross or stay below a real limit | Bars proportional to explicit maximum, labeled limit line | Nonnegative finite values |
| Funnel | Counts narrow across successive stages | Width proportional to stage value with connecting arrows | Nonincreasing stage values |
| Causal loop | Variables reinforce or balance one another | Positioned nodes and signed directed arrows | Explicit directed cycle, 3–8 variables |

The linked skill's editorial checks (source-number check, label overflow, crossing arrows, stranger review) are valuable guidance but not equivalent to automated proof of comprehension. Record them as agent guidance; compiler tests should verify truthful geometry, editability, deterministic IDs and no raster fallback. Future work can consider cells, tables, spans, metaphoric components, bilingual extraction, and light/dark SVG token parity after concrete demand and visual acceptance.
