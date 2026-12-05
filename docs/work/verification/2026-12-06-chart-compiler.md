---
artifact_type: verification
id: WB-PLUS-CHART-TABLE-COMPILER-2026-12-06
status: verified
owner: ai
updated: 2026-12-06
---

# Native chart compiler verification

Subsequent integration in `feature/wb-app-wide-mcp`: the compiler is now exported from diagram-kit, which declares Zod directly. Its native validation supplies a generated ownership record as required by the newer scene contract. The chart output is limited to 1,000 elements and a 900 KiB source-plus-elements command budget. A real MCP→Go→collab test creates a column chart, rejects replacement after a manual mark edit, and succeeds with explicit override. The 40 chart tests and all 120 diagram-kit tests pass on the integrated branch. This extends the isolated compiler scope described below; browser visual/export and capacity benchmarks remain open.

Scope: isolated pure chart compiler authorized by the owner, following the existing [chart/table design](../tickets/WB-PLUS-CHART-TABLE/DETAIL_DESIGN.md). This verifies a compiler slice, not delivery of `create_chart`, durable generated-object metadata, replacement or production parity. No shared entrypoint, contracts, dependencies, writer, UI, API, migration, release or deployment files were edited. Concurrent table/compiler and other agents' changes were retained.

## Changed paths

- `src/packages/diagram-kit/src/generated-chart.ts`: exports `chartSchema` and `compileChart(input: unknown): CompiledChart`.
- `src/packages/diagram-kit/src/generated-chart.schema.ts`: strict Zod discriminated input and semantic validation; exports inferred `ChartInput` and local `CHART_LIMITS`.
- `src/packages/diagram-kit/src/generated-chart.native.ts`: clones the existing validated native templates; editable shapes, polygons, labels, scales and strict output validation.
- `src/packages/diagram-kit/src/generated-chart.types.ts`: exported result, form/mode/frame types and typed errors.
- `src/packages/diagram-kit/src/generated-chart.test.ts`: 40 chart cases, using the real compiler and validator, without mocks.
- This verification note.

## Exact input schema

The `chartSchema` export is Zod 4. Every object below is strict: unknown fields are rejected. `type` is the discriminant; there is no `data` wrapper, `form`, `chartId`, nested `bounds`, `frame` or `orientation` input field. The placement rectangle is supplied by the caller in scene coordinates.

```ts
type ID = string; // /^[A-Za-z0-9_-]+$/, 1..100 characters
type Label = string; // 0..200 UTF-16 code units; rejects C0 controls except tab/LF/CR, and DEL
type Finite = number; // finite only

type Common = {
  objectId: ID;
  frameId: ID | null;
  x: Finite;
  y: Finite;
  width: Finite;  // 320..100000
  height: Finite; // 240..100000
  title?: Label;
  palette?: string[]; // 1..64, each /^#[0-9a-fA-F]{6}$/
  highlight?: ID[];   // at most 1000; series IDs for Cartesian/scatter, value IDs otherwise
  legend?: boolean; // default true in the compiler
  valueLabels?: boolean; // default false
  axes?: {xLabel?: Label; yLabel?: Label; showTicks?: boolean}; // ticks default true
  format?: {prefix?: Label; suffix?: Label; decimals?: number}; // integer decimals 0..12
  annotations?: {id: ID; text: Label; x: Finite; y: Finite}[];
  // at most 20 annotations; x/y are plot fractions in [0,1]
};
type Category = {id: ID; label: Label};
type Series = {id: ID; label: Label; values: Finite[]};
type Value = {id: ID; label: Label; value: Finite};
type Mode = 'grouped' | 'stacked' | 'percent';

type ChartInput = Common & (
  | {type:'column'; categories:Category[]; series:Series[]; mode?:Mode}
  | {type:'bar'; categories:Category[]; series:Series[]; mode?:Mode}
  | {type:'area'; categories:Category[]; series:Series[]; mode?:Mode}
  | {type:'line'; categories:Category[]; series:Series[]; mode?:'grouped'}
  | {type:'scatter'; series:{id:ID; label:Label; points:{id:ID; x:Finite; y:Finite; label?:Label}[]}[]}
  | {type:'pie'; values:Value[]}
  | {type:'donut'; values:Value[]}
  | {type:'funnel'; values:Value[]}
  | {type:'waterfall'; values:(Value & {total?:boolean})[]}
);
```

Array constraints: categories/values/series values/scatter points have 1..1000 entries; series arrays have 1..64 entries. Cartesian category count × series count and total scatter point count must each be ≤1000. Annotation IDs, category IDs, series IDs, value IDs and point IDs within each scatter series must be unique in their respective namespaces. Each series must have exactly one value per category. Modes default to `grouped`; line supports only grouped, and non-Cartesian inputs reject `mode` entirely. Columns are vertical and bars horizontal.

Pie/donut/funnel values must be nonnegative and include a positive value. Percent stacks require nonnegative values and a positive denominator in every category; normalization avoids overflowing raw sums. Signed stacks accumulate positive and negative values independently and reject overflowing sums. Waterfall deltas are signed; `total: true` draws the supplied absolute total from zero and resets subsequent accumulation. Overflowing running totals are rejected. Frame/object IDs must differ. Bounds endpoints must be finite and representable. Empty palettes, unknown highlighted IDs, nonfinite numbers, getters, cyclic or otherwise non-JSON input are rejected.

A schema-valid input may still fail with `CHART_LAYOUT_LIMIT` when labels, legend or the plot do not fit. Guards above are local compiler safety ceilings, not measured public MCP capacity claims.

## Exact output and identity

```ts
type CompiledChart = {
  elements: NativeElement[];
  bounds: {x:number; y:number; width:number; height:number};
  warnings: string[];
};
```

`bounds` is the supplied placement allocation, including axes, legends, labels and annotations. No asset/file payload or raster fallback is returned. Every element is unlocked, native and separately editable. `customData.generatedObjectId` is the input `objectId`, and `customData.generatedKind` is `'chart'`. `customData.chartRole` identifies marks, axes, labels, legend swatches, annotations and connectors. Marks also retain category/series/point IDs where applicable. Semantic IDs use the existing deterministic native ID helper with separately encoded semantic keys. Reordering series/categories or changing values/labels preserves IDs of unchanged semantic marks; another objectId creates a separate namespace. There is no clock, random source, network request or scene write.

Pie/donut/funnel and filled areas use closed editable native line polygons. Donut slices explicitly trace inner and outer arcs; there is no background masking disk. Zero bars and zero radial/funnel segments do not gain a visible minimum-width sliver. Numeric axes include zero and use rounded steps with requested units. Funnel conversion uses the preceding nonzero stage, reports an undefined first rate with a warning, and uses scientific notation for extreme rates rather than Infinity/NaN text.

Errors are `ChartCompilerError` with code `INVALID_CHART`, `CHART_LAYOUT_LIMIT` or `CHART_LIMIT`; output validation additionally uses the existing strict scene validator.

## Evidence

Commands ran in `/Users/dungxbuif/workspace/projects/devtool/src/packages/diagram-kit` unless stated otherwise. All shell invocations used `rtk` / `rtk proxy`.

| Check | Command | Result |
| --- | --- | --- |
| Initial TDD red | `rtk proxy npm test -- --reporter=dot src/generated-chart.test.ts` | Failed against the deliberately unimplemented compiler; revised integration tests then produced 32 failures before implementation. |
| First implementation and fix | Same focused command | First 30/32 passed; identified funnel label allocation and a copied frame template's stale text reference. Corrected both; 32/32 passed. |
| Edge-case TDD red | Same focused command after adding eight regression cases | 35/40 passed; caught no-legend label overflow, extreme funnel Infinity text and insufficient multilingual label allocation. |
| Full package suite | `rtk proxy npm test -- --reporter=dot` | PASS: 6 files, 114 tests, including all 40 chart cases; final run at 04:11:39 local tool clock. |
| TypeScript build | `rtk proxy npm run build` | PASS, exit 0. |
| Whitespace / existing diff | `rtk proxy git diff --check` at repository root | PASS, exit 0. |
| Ownership boundary | `rtk proxy git diff -- src/packages/diagram-kit/src/index.ts src/packages/diagram-kit/package.json` | Empty diff. New concurrent `generated-table*` files were observed and left untouched. |

Tests cover all nine forms, native schema validation, result shape, no images, editable element flags, input immutability, determinism and ID namespace isolation; grouped orientation, signed stacking and percent normalization; line/area path geometry, real donut hole and zero slice omission; scatter numeric positioning, waterfall running deltas/totals, preceding-nonzero funnel conversion; finite extremes, nonfinite/negative/zero cases, ID/shape/label/mode rejection; nice ticks and unit formatting; title, labels, multilingual wrapping, legends, highlights, annotations and frame assignment; every geometry point/text rectangle remains in the declared bounds.

## Integration limits and docs reconciliation

- `index.ts` is intentionally untouched. Integrator must export these symbols from the public entrypoint when appropriate. Consumers inside the workspace can import the new source module directly.
- `zod` currently resolves from the workspace installation via `@collab/contracts` (which declares Zod 4.6.7). The diagram-kit manifest does not declare it directly. The owner of shared manifests should add a direct Zod dependency for independently installed or strictly isolated package resolution; no manifest or lockfile was changed in this slice.
- `frameId` is applied to every emitted element. Because this is a pure source compiler with no scene input, strict `validateSceneContent` uses an ephemeral validation-only native frame with that ID. This is never returned or written. The authoritative writer must verify the actual frame exists, check the supplied rectangle against its safe area, and validate the combined real scene. The test supplies a real native frame and validates the merged output independently.
- Labels use conservative native-font glyph-width budgeting and wrapping, not browser font metrics. Oversized/dense labels or legends fail rather than clip. Annotations and value labels can overlap marks; this is not a collision-free layout engine. Curves are finite polygon approximations; browser rendering, font fidelity and visual acceptance were not tested here.
- Durable source records, per-element fingerprints, manual-edit conflict handling, replacement transactions, MCP schemas/tools, migration/audit changes, collaboration/reload/export, real-stack multi-agent proof and measured capacity remain integration work under the existing design.
- UAT/browser checks are not required for this isolated non-exposed pure compiler slice; they remain required before a user-facing chart tool ships. No production or UI parity is claimed.
- Internal documentation update is isolated to this note as explicitly requested. Context, backlog, validation matrix, architecture, ADRs and release notes were deliberately not edited by this agent. No public/user documentation or AI-agent public surface was changed because no tool/UI/API has shipped; the exact structured compiler input/output is documented here for integration.
- No commit or push was performed.
