# Native chart/table primitive probe — 2026-12-05

Question: can Whiteboard's current strict native schema and bounded renderer accept editable rectangles plus bound text arranged as chart bars and a small table? This is a test fixture, not a chart/table compiler or shipped MCP feature. [Draft design](../tickets/WB-PLUS-CHART-TABLE/DETAIL_DESIGN.md) records the future contract and Rule 6 gate.

Small task exemption: yes. Reason: a standalone verification script and outputs use existing compiled native templates, schema validation and renderer without changing product code/API/database/security/runtime. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

Run `rtk proxy node docs/work/verification/chart-table-native-probe/probe.mjs` from the repo root. Result: **pass**; 14 individually editable native elements (seven rectangles and seven bound texts), `validateSceneContent` accepted the scene, PNG was 17,546 bytes with a valid signature, SVG was 8,615 bytes and included the table label. [PNG](chart-table-native-probe/probe.png) and [SVG](chart-table-native-probe/probe.svg) are saved beside the [reproducible script](chart-table-native-probe/probe.mjs). Visual inspection of the PNG found the three bars and 2×2 table legible, including “Quý” and “12,5 triệu”; no clipping was observed in this small fixture.

The first probe run called PNG and SVG rendering concurrently on one `RenderWorker` and received `RENDER_BUSY` before producing an artifact. The script now renders them sequentially, matching current worker admission. This is expected backpressure, not a schema failure.

Limit: this uses cloned native rectangle/text templates and manual coordinates. It does **not** prove axes, legend, correct value scaling, the other eight chart forms, content measurement, source identity, manual-edit-safe replacement, frame placement, browser collaboration, export authorization or production capacity. Those remain in the design's validation plan.
