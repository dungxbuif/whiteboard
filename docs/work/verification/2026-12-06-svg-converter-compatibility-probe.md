# SVG converter compatibility probe

Status: in progress, isolated dependency check; no product installation or capability claim.

The owner requested viable Excalidraw plugin integration. This probe checks the official [`svg-to-excalidraw`](https://github.com/excalidraw/svg-to-excalidraw) package before adding it to Whiteboard. It will use the exact npm `0.0.2` tarball outside the project, inspect its license/entrypoint, run bounded local SVG fixtures, and validate returned elements against the current native collaboration schema. The decision gate is editable, durable Excalidraw elements with explicit errors for unsupported SVG. If this old converter silently drops geometry or emits an incompatible schema, it should remain an isolated comparator until an adapter is designed and verified.

Initial package metadata on 2026-12-06: npm reports version `0.0.2`, MIT and integrity `sha512-WP+RlvawFaWFqG0fVtQXjh7F+JYnox4vDdHM/iizEKtvjKLB5dih2yF+mcrGrKw7H77XlC8ScXf6zxSCkSGUAg==`. The [upstream README](https://github.com/excalidraw/svg-to-excalidraw/blob/main/README.md) documents `svgToEx.convert(svg)` returning `{hasErrors,errors,content}` and lists runtime tests as TODO. Product docs and machine-readable catalog need updates only if a supported import flow is actually added.

## Isolated result

`npm pack svg-to-excalidraw@0.0.2 --ignore-scripts` produced a five-file tarball (license, bundle, manifest, README, declaration) in `/tmp/wb-svg-converter-probe`; no project manifest or lockfile changed. The bundle is browser-oriented: in Node/jsdom it required globals `self`, `DOMParser`, `document`, `window` and `NodeFilter`. A transformed group additionally required `DOMMatrix`, unavailable in this jsdom setup. The exported API is `default.convert`, not a top-level named `convert` at runtime.

The local fixture runner used 100×100 SVGs and the current built `nativeElementSchema`. Results:

| Input | Converter output | Native schema |
| --- | --- | --- |
| Red 40×30 rectangle | `hasErrors:false`, one `rectangle` | Rejected: obsolete `strokeSharpness`/`boundElementIds` and missing current required fields. |
| Quadratic path | `hasErrors:false`, one `draw` | Rejected: `draw` is not a current native element type. |
| `<text>Hello</text>` | `hasErrors:false`, zero elements | Silent content loss. |
| Transformed group | Throws `ReferenceError: DOMMatrix is not defined` in this Node/jsdom probe | Not evaluated. |
| SVG containing `<script>` plus rectangle | `hasErrors:false`, one rectangle | Script was ignored without an explicit unsupported-content error; still rejected by schema. |

**Decision: no direct product integration of this package.** Its output cannot enter the durable writer, and apparent success can omit meaningful input. A future adapter would need a browser-compatible isolated runtime, explicit SVG subset/rejection policy, current-schema normalization and real browser visual/edit/reload proof. The transformed-group failure is a Node/jsdom compatibility observation, not proof that browser transforms fail. The other shape and silent-text results are enough to block a direct install. This is a checked plugin candidate, not an imported SVG feature.
