---
artifact_type: detail_design
id: WB-PLUS-CHART-TABLE
status: draft
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Editable native charts and tables for agents

## Goal and evidence

The owner requested functional equivalents of current Excalidraw+ paid features and useful Excalidraw integrations in Whiteboard. The [official MCP catalog](https://plus.excalidraw.com/docs/mcp/tools) documents `create_chart` (column, bar, line, area, pie, donut, scatter, waterfall, funnel) and `create_table`, both producing editable canvas elements, frame placement and replace-in-place identity. It also documents grouped/stacked/100% series, axes/labels/legend, highlighting, annotations and content-sized, RTL tables. The [parity matrix](../../verification/2026-12-04-excalidraw-plus-parity.md), [integration inventory](../../verification/2026-12-04-excalidraw-integration-inventory.md), [backlog](../../BACKLOG.md), [validation row](../../VALIDATION_MATRIX.md), [agent creation prerequisite](../WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md) and [slide compose design](../WB-PLUS-SLIDE-COMPOSE/DETAIL_DESIGN.md) record the local need. There is no named chart/table compiler in inspected `diagram-kit` or MCP tools today; current `generate_diagram` creates preset shapes without data-backed replacement.

## Public contract and behavior

Add `create_chart` and `create_table` MCP tools with `sceneRef`, `requestId`, `expectedSequence`, optional `frameId`, bounds/style, and optional `replaceChartId`/`replaceTableId`. Both require `scene:write`, return generated object ID, native element IDs, bounds, warnings and one durable receipt, and never return a full scene. Keep input schemas as stable MCP resources and human/agent-readable Markdown examples. `get_scene` exposes element geometry and safe, non-secret generated-source metadata within its existing size cap; a separately reviewed bounded read is needed for large generated objects.

`create_chart` uses a discriminated union for the nine documented forms. Cartesian forms take finite numeric series and categories or `(x,y)` scatter points; pie/donut and funnel take labeled nonnegative values; waterfall takes ordered signed deltas with optional totals. Shared options include orientation, grouped/stacked/percent mode where meaningful, palette, `highlight`, axis and value labels, prefix/suffix/decimals, legend and annotations. Reject nonfinite values, incompatible combinations, duplicate category/series IDs, unsafe label lengths, division by zero for percent stacks and all-zero pie/donut/funnel input. Zero values in stacks occupy no visible sliver. Axis ticks use rounded "nice" steps and retain unit suffixes. Funnel conversion is computed from the preceding nonzero stage and explicitly marks undefined rates rather than inventing a percentage.

`create_table` takes a nonempty column list and rows with exactly that many string/number cells; options include `maxWidth`, column alignment, header/background color, zebra rows, highlighted rows/column and direction (`auto`, LTR, RTL). Measure with pinned editor fonts and fallback glyphs; wrap at word boundaries, preserve explicit line breaks, align numeric cells by schema or explicit column rule, and fit inside a frame's safe area without clipping. Return each cell's shape and text IDs. Do not treat a rasterized table/image as editable parity.

Both compilers produce native rectangles, text, lines/arrows and other already validated primitive types. Every visual mark remains individually editable in the browser and survives Yjs sync, reload, version restore and export. Placement inside a frame assigns the correct `frameId` to each generated element; rendering and layout checks must include labels, axes, legends and annotations. Source data is ordinary scene content and must never be assumed private; callers must not put secrets in it.

## Generated identity and replacement

Add a versioned `generatedObjects` root to the durable Yjs document keyed by generated object ID. Each record stores kind (`chart`/`table`), validated source/options, current native element IDs, frame ID, compiler version and a canonical per-element fingerprint excluding volatile editor fields. The shared `SceneContent` contract validates records and reference integrity; browser adapter, recovery, versioning and export preserve them. Generated IDs are stable across redraw; native IDs for unchanged semantic marks should remain stable where possible, and removed marks tombstone under the normal writer. A copied object must receive a fresh generated ID and remapped element IDs.

On replace, read the current source and elements under the same collab transaction and exact `expectedSequence` fence. If a generated element was manually edited or deleted since its fingerprint, fail with `GENERATED_CONTENT_MODIFIED` and list affected IDs; the agent may deliberately request `replaceModified: true` after inspecting the scene. Do not silently discard manual changes. Elements that a person added nearby or inside the same frame but outside the generated ID set remain untouched. The replacement writes source metadata plus native add/patch/tombstone changes as one durable mutation; it cannot be implemented as several uncoordinated MCP calls. For oversized tables/charts, return a typed limit error before committing anything. Preserve `presentationOrder` when adding chart/table content to slides.

## Authority, limits and implementation seams

MCP validates typed input and uses a bounded compiler worker; Go audits the tool and mints the existing `scene:write` signed decision; collab verifies current ACL and commits one fenced operation. Add the two names to the Go audit tool allowlist and the next additive check-constraint migration, coordinated with `WB-MCP-ADD-ELEMENTS`; do not edit migration `000013`. The command/writer must validate compiled native output again, not trust worker JSON. Measure compiler CPU, memory, element count, serialized scene size and lock duration before setting public row/point/label limits. Preserve existing 1 MiB command and 64 MiB snapshot boundaries unless separately reviewed. No network fetch or external chart API is needed.

Likely touched areas: `src/packages/diagram-kit` or a sibling typed compiler, `src/packages/collab-contracts`, collab document/commands/persistence, MCP tools/resources, Go bridge/audit/handler/migration, frontend Yjs adapter and visual tests. The chart/table compiler should not be placed inside the Go auth layer. A typed compiler plus native writer avoids hidden raster output and uses existing permissions; directly passing Plus account credentials would create a second scene authority and is outside this design.

## Verification and documentation

Small task exemption for an isolated feasibility fixture: yes. Reason: a test-only probe will clone already valid native rectangle/text templates into a small chart and table, run `validateSceneContent`, render PNG/SVG and inspect the result. It changes no product behavior or public contract. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. This can establish primitive compatibility, not the nine-form compiler or production parity.

The [completed primitive probe](../../verification/2026-12-05-chart-table-native-probe.md) passed strict validation and sequential PNG/SVG rendering for 14 native elements; the inspected PNG shows legible Vietnamese text. A concurrent render attempt returned expected `RENDER_BUSY`. This does not remove the compiler, metadata, multi-agent or capacity gates below.

1. Unit: schema matrices for all nine chart forms and table variants; finite/zero/negative edge cases; grouped/stacked/100% sums; tick/label precision; RTL, fallback font and multiline wrapping; stable IDs, modified-fingerprint conflict and explicit override; generated native elements pass `validateSceneContent`.
2. Disposable PostgreSQL integration: create/replace each kind through MCP with exact retry, changed-body rejection, stale sequence conflict, current ACL, revoked key, wrong scene/frame, audit-to-key and durable receipt attribution. One malformed cell/series must leave both elements and metadata unchanged. Migration up/down must preserve existing audits.
3. Real-stack: three agents, two browser principals and a mixed manual/agent scene; create charts/tables on frames, edit one generated shape by hand, prove default replacement fails without loss, explicit replacement succeeds, manual additions survive, and all views converge after reload and version restore. Use actual image/font assets and compare scene export to browser output.
4. Visual: each of the nine chart types plus wide/RTL/multilingual/large tables at desktop and phone widths, with slide placement, legible labels and no clipping. Run `check_scene_layout` when implemented; do not treat a clean CLI result alone as acceptance.
5. Reconcile requirements, architecture/Yjs schema, MCP ADR and operation audit, human [agent guide](../../../user/agents.md), agent-readable schema resources, release notes, backlog, validation and context. No public guide change until the tools ship. ERD update only if the audit enum/schema is documented there.

## Rule 6 decisions

Review the generated-source metadata root, manual-edit override behavior, exact public input/limit tables, compiler/writer boundary, and additive audit migration before implementation. These change public MCP, durable scene schema and database constraints, so repository `AGENTS.md` Rule 6 requires specific design approval even though the owner has authorized the overall parity goal.
