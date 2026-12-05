# Native editable table compiler — 2026-12-06

Subsequent integration in `feature/wb-app-wide-mcp`: diagram-kit now exports this compiler and declares Zod directly. Native validation includes the generated ownership record; the 900 KiB guard measures source plus elements. A real MCP→Go→collab test creates a table with a second agent key and reads its saved source/element IDs. All 31 table tests and 120 diagram-kit tests pass on the integrated branch. The original isolated-slice notes below describe the state before integration; browser RTL/visual/export and capacity proof remain open.

Scope: isolated implementation of the table compiler in [WB-PLUS-CHART-TABLE detail design](../tickets/WB-PLUS-CHART-TABLE/DETAIL_DESIGN.md). The owner explicitly authorized this compiler slice and restricted changes to new `generated-table*.ts`, table tests, and this new verification note. Existing design precedes implementation. This does not mark the broader chart/table ticket or draft public/durable contracts approved or shipped.

## Changed paths and integration boundary

- [generated-table.ts](../../../src/packages/diagram-kit/src/generated-table.ts): exported Zod `tableSchema`, `compileTable(source: unknown)`, `TableInput`, `CompiledTable`, `TableCell`, `TableError`, and `TABLE_LIMITS`.
- [generated-table.test.ts](../../../src/packages/diagram-kit/src/generated-table.test.ts): public compiler/schema seam tests; quarterly Vietnamese fixture follows the old [native primitive probe](2026-12-05-chart-table-native-probe.md) rectangle plus bound-text pattern.
- This verification note only. No index, shared contracts, package manifests, lockfiles, other agents' files, commits, or pushes were changed by this slice.

Import the module directly as `./generated-table.js` inside diagram-kit until the integration owner adds index exports. It imports the workspace's installed Zod 4.6.7. The integration owner must declare Zod directly in diagram-kit's package dependencies before relying on standalone installation; manifest changes are outside this agent's authorized files.

## Exact input schema

The exported schema is a strict Zod object, with strict column, highlight, and frame objects. Unknown fields are rejected at all object levels. No string/number coercion occurs. `TableInput = z.input<typeof tableSchema>` has this shape:

```ts
{
  objectId: string;
  frameId?: string | null;             // default null
  x?: number; y?: number;
  width?: number; height?: number; maxWidth?: number;
  columns: {
    id: string;
    label: string;
    type?: 'string' | 'number';
    align?: 'left' | 'center' | 'right';
    width?: number;
  }[];
  rows: (string | number)[][];
  direction?: 'auto' | 'ltr' | 'rtl';    // default auto
  headerColor?: string;                // default #e5dbff
  backgroundColor?: string;            // default #ffffff
  zebra?: boolean;                     // default false
  highlight?: {
    rows?: number[];
    column?: string;
    color?: string;
  };
  frame?: {
    x: number; y: number; width: number; height: number;
    padding?: number;                  // default 16
  };
}
```

Validation constraints:

- Every identifier (`objectId`, non-null `frameId`, column ID, highlighted column) has 1–100 UTF-16 code units and must contain a non-whitespace character. Column IDs must be unique. `frameId` must differ from `objectId`.
- All numbers must be finite. Coordinates, including frame coordinates, are within −1,000,000 through 1,000,000. Table/frame width, height, and maxWidth are greater than zero and at most 10,000. An explicit column width is 40–10,000. Frame padding is 0–10,000.
- There are 1–24 columns and 0–200 data rows. Every row has exactly one cell per column, with at most 24 cells; sparse arrays, nulls, booleans, objects, NaN and infinities fail. A declared column type applies to data cells, never its header. Empty strings and numeric zero are valid.
- Header labels and individual string cells have at most 2,000 UTF-16 code units. The sum of header labels and stringified data values is at most 40,000 code units. Header plus data cells total at most 500.
- Colors accept exactly `#RRGGBB`, case insensitive; no CSS names, shorthand, alpha or URLs.
- Highlighted row indices are nonnegative integers, zero-based relative to data rows, must exist, and the index list has at most 200 entries. Highlighted column must be a declared column ID. Duplicate highlight indices are harmless and accepted.
- Frame bounds require a non-null `frameId`. A `frameId` alone is accepted: the caller then owns resolution and safe placement using x/y/width/height or maxWidth. The compiler does not read a scene.

Geometry feasibility is checked by the compiler after schema validation. The schema can accept a valid but too narrow/short placement box; compilation then throws `TABLE_DOES_NOT_FIT`.

## Output and behavior

`compileTable(source: unknown): CompiledTable` returns:

```ts
{
  elements: NativeElement[];
  bounds: {x: number; y: number; width: number; height: number};
  warnings: string[];
  cells: {row: number; columnId: string; shapeId: string; textId: string}[];
  tableId: string;     // objectId
  compilerVersion: 1;
  files: [];
}
```

`elements`, `bounds`, and string warnings satisfy the requested integration contract; the additive cell map fulfills the design's per-cell shape/text ID requirement. Header cells use `row: -1`. Every element has exactly the generated metadata `{generatedObjectId: objectId, generatedKind: 'table'}` and the requested `frameId` (or null). Each cell is an independently editable rectangle with reciprocal bound text. No image, external asset, network fetch, browser API, clock, random ID, mutation of caller input, or scene write is involved.

Semantic IDs derive from object ID, logical column ID, header/data row ordinal, and shape/text role. They survive value edits, style changes, direction changes, column reordering, and appending rows. Inserting/reordering rows changes their ordinal identity; callers must not assume source row keys or durable manual-edit protection. IDs are checked for collisions, including collisions with the supplied frame ID.

Sizing and placement:

- Without width, content-sized automatic columns share at most maxWidth, defaulting to 800. Explicit table width sets the exact total, still constrained by maxWidth and frame safe space. Fixed column widths never shrink; other columns share the remaining space according to content demand. Every column must hold at least one estimated glyph plus two 12-pixel insets, and must be at least 40 pixels wide. An all-fixed table must sum to an explicit table width when provided.
- Height is an upper bound for natural wrapped content, not a request to stretch rows. Output width/height are the actual content bounds. Oversized content fails instead of clipping or silently reducing font size. Maximum natural table height is 10,000.
- x/y default to zero, or frame origin plus padding when frame bounds are supplied. Explicit coordinates must lie inside the frame safe area; width and natural height must fit the remaining safe area.
- Every generated element is validated using `validateSceneContent`. For frame references, validation includes a temporary native frame shell that is never returned. The committing writer must validate the result against the actual existing scene/frame; the shell establishes primitive/reference compatibility only.
- Text uses native font family 3 (editor monospace) for LTR and family 2 for RTL; a local PNG comparison showed family 2 joins Arabic glyphs more legibly. Font size is 16 with line height 1.5. Latin advances use 0.6 em; non-Latin fallback advances conservatively use 1.2 em. Word wrapping preserves explicit newlines and blank lines, normalizes CRLF/CR for display, and splits overlong words only between Unicode grapheme clusters. Horizontal whitespace is normalized for display; `originalText` retains the input string. Non-ASCII input yields a string warning about fallback font metrics.
- Alignment precedence is explicit column rule, declared numeric type or actual numeric cell (right), then direction. Auto direction scans headers then data for the first strong letter; Hebrew/Arabic choose RTL, other letters choose LTR, and no letter defaults LTR. RTL reverses physical column positions while retaining logical order and IDs. Native text carries its original script and native alignment; there is no unsupported direction field.
- Fill precedence: highlighted row or column (`#fff3bf` default highlight), header color, odd zero-based data-row zebra (`#f1f5f9`), background color. A highlighted column includes its header; highlighted row indices never target the header.

Errors are `TableError` with code `INVALID_TABLE`, `TABLE_DOES_NOT_FIT`, or `TABLE_LIMIT_EXCEEDED`. Schema failures carry `{code, path, message}` diagnostics. Cell/text/input caps fail schema validation before native emission. Native output is capped at 1,000 elements and serialized source plus elements are capped at 900 KiB (921,600 UTF-8 bytes). The compiler returns no partial result on failure. This leaves envelope headroom below the existing 1 MiB command cap but does not replace writer/envelope validation.

## Verification evidence

Commands run from `src/`:

- **Pass** — `rtk proxy npm test --workspace @collab/diagram-kit -- --run src/generated-table.test.ts`: 31/31 tests.
- **Pass** — `rtk proxy npm run build --workspace @collab/diagram-kit`: TypeScript build and declaration emission.
- **Pass** — `rtk proxy npm test --workspace @collab/diagram-kit`: 114/114 tests across six suites at the time of the run, including concurrently present chart tests and the existing diagram/library/Mermaid/Node-import regressions.
- **Pass** — scoped `rtk proxy git diff --check -- src/packages/diagram-kit/src/generated-table.ts src/packages/diagram-kit/src/generated-table.test.ts` from repository root (new files are untracked; test/build are the substantive checks).

TDD evidence: initial fixture failed because the module did not exist, then passed with native cells. Strict schema matrix failed before validation existed, then passed. Content wrapping/geometry tests failed before sizing existed, then passed. RTL/style/frame tests failed before those behaviors existed, then passed. A final byte-budget test demonstrated that counting only native elements allowed a >1 MiB complete result; it passed after enforcing the budget on the complete returned object.

The 31 tests cover the old Vietnamese quarterly fixture, reciprocal editable bindings and strict scene validation, purity/determinism, stable identity across updates and column reorder, cell typing/shape/width/schema failures, sparse arrays, explicit newlines/blank lines/CRLF, word and grapheme wrapping, numeric and explicit alignment, RTL/auto detection, fill precedence, frame safe area and pre-existing frame validation, exact 500-cell/1,000-element acceptance, text/cell limits, and complete serialized-result rejection.

Local capacity sample: `rtk proxy node --input-type=module -` imported `./packages/diagram-kit/dist/generated-table.js` and compiled 124 data rows plus header × four columns, ten times using `performance.now()`. Node v24.22.1 reported 500 cells, 1,000 elements, 812,128 result bytes, median 15.82 ms, maximum 28.06 ms. This is a local pure-compiler sample, not a production capacity guarantee or memory/worker/lock benchmark.

## Limits and documentation reconciliation

- Browser pixel geometry, real fallback font loading/shaping, RTL bidi export, manual cell editing/reflow, collaboration/reload/version restore, renderer screenshots, and VM100 worker capacity have not been verified by this slice. The conservative fallback metrics and warning are not proof of exact pinned-font/fallback measurement. The broader design's visual/font gates remain open.
- No generatedObjects root, durable source metadata, fingerprint comparison, transactional replacement/tombstones, MCP tool/schema resource, audit/migration, frame lookup or permissions were added. These remain integration work owned elsewhere.
- Internal docs: this isolated note records implementation, exact local API, verification, decisions and limits as requested. Shared context, validation matrix, backlog, architecture and release docs remain for the integration owner; modifying them would violate this task's ownership boundary.
- Public human and AI-agent docs: no update, because no public tool or user flow ships from this isolated compiler module. The integration owner must update both surfaces when tools ship, as required by the design.
- ADR/ERD: no update; this slice introduces no durable schema, database, permission or authority change. User-facing UAT is deferred to integration; pure compiler behavior is covered by automated tests.
