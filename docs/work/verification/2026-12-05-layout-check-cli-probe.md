# Official Excalidraw CLI layout-check probe — 2026-12-05

Owner goal: let independent agents inspect and improve Whiteboard scenes, including frame-based slides, without bypassing Whiteboard's scoped read authority. This is a disposable compatibility probe, not an integrated Whiteboard feature or a claim of Excalidraw+ paid exclusivity.

## Result

The pinned probe command was `npx --yes @excalidraw/cli@1.3.0 check`. Its help lists text fit, arrows through shapes, overlapping arrows, and shape/label overlap checks; options include `--frame-id`, `--element-ids`, `--max-issues`, `--strict`, `--fonts-url`, and `--timeout`. Output is JSON with `issues` and `total`; each reported issue includes type, severity, element IDs and a message. `--strict` made warnings return exit code 1 in the observed run. This runs locally without an Excalidraw+ account.

All fixtures were disposable `.excalidraw` files built from the repository's native diagram-kit element shape. Commands used `--fonts-url none` to avoid an external font fetch. A two-element rectangle plus bound-text fixture returned `{"issues":[],"total":0}` and exit 0. Artificially changing that bound text to width 20, height 12 and font size 80 **also** returned no issue. The CLI therefore cannot be assumed to catch every text overflow from this probe.

Adding a second overlapping rectangle and unbound text over the original produced two warnings, `shape_overlap` and `text_overlap`, naming the relevant native element IDs; `--strict` returned exit 1. Placing those four elements in native frame `probe-frame-one` and adding an empty `probe-frame-two` showed `--frame-id probe-frame-one` returned the same two warnings, while `--frame-id probe-frame-two` returned zero issues and exit 0. The frame filter behaved as expected on this small fixture.

The temporary `/tmp/whiteboard-layout-{good,bad,overlap,frames}.excalidraw` files were removed. No package, scene, credential, database, or production runtime was changed. This proves a useful read-only local diagnostic for simple overlaps and frame scoping; it does not establish complete layout accuracy, production font behavior, security isolation, resource bounds, or compatibility with every Whiteboard element.

## Proposed Whiteboard boundary

`check_layout` should consume an authorized scene projection or one native frame through the existing Go/MCP authority path. It should run the pinned CLI in an isolated bounded worker, return structured issues with IDs the caller is entitled to see, and perform no scene mutation. A nonzero `--strict` exit representing findings must be distinguished from worker failure. The [draft design](../tickets/WB-PLUS-LAYOUT-CHECK/DETAIL_DESIGN.md) specifies the proposed revision binding, frame filtering, limits, font/assets policy, cancellation and treatment of false negatives for Rule 6 review. Agents may then use existing writer tools to fix a reported issue and recheck; the checker itself must never write. There is currently **no Whiteboard MCP layout-check tool**.

Related: [integration inventory](2026-12-04-excalidraw-integration-inventory.md), [paid-feature register](2026-12-04-excalidraw-plus-parity.md), [backlog](../BACKLOG.md), [validation matrix](../VALIDATION_MATRIX.md). Official source: [Excalidraw CLI](https://github.com/excalidraw/cli).
