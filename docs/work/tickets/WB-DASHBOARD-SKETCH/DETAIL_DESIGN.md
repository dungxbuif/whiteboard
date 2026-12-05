---
artifact_type: detail_design
id: WB-DASHBOARD-SKETCH
status: draft
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Excalidraw-like strokes for the Sketch dashboard

## Requested behavior and current gap

The owner asked for a dashboard variant with Excalidraw's hand-drawn font and rough strokes. The current selectable Sketch variant already loads Virgil, dotted paper and irregular CSS radii. [Real-stack visual/mobile proof](../../verification/2026-12-05-dashboard-sketch-visual-review.md) passed; the screenshot review found mostly straight CSS border strokes. This design makes prominent surface outlines genuinely hand-drawn while preserving the default dashboard, dashboard function and accessible controls. The [Rough.js spike](../../verification/2026-12-05-dashboard-rough-outline-spike.md) compared fixed border-image assets with an outline generated at actual card dimensions.

## Approaches and choice for review

| Approach | Benefit | Cost/risk |
| --- | --- | --- |
| Keep current CSS | Zero runtime work; current tests pass. | Does not satisfy the requested rough strokes. |
| Pre-rendered Rough.js SVG as nine-slice border image | Small static asset and no runtime observer. | Responsive stretching visibly distorts long edges when the stroke is rough enough to notice. |
| **Recommended: deterministic SVG outline at measured size** | Two-pass Rough.js stroke closely follows each card size, survives responsive resizing, and stays decorative. | Adds a small direct dependency/component and needs ResizeObserver/performance checks. |

Use MIT-licensed `roughjs` 4.6.4 as a pinned direct frontend dependency rather than relying on the current transitive copy. Add `SketchOutline` as a decorative, `aria-hidden`, `focusable=false`, `pointer-events:none` SVG overlay. Generate a rounded-rectangle path matching the card's CSS radius and measured width/height, then render a two-pass Rough.js stroke with a stable seed derived from a non-secret surface ID (for scene cards, scene ID; for empty states/CTA, a fixed semantic ID). The disposable spike drew square-corner rectangles, so corner matching is an implementation gate. Measure with `ResizeObserver`, round dimensions to integer CSS pixels, schedule regeneration at most once per animation frame and stop observing on unmount. Do not regenerate on every React render or change seed on refresh. Render paths as DOM attributes, never raw HTML.

Place the overlay on scene cards, folder cards and empty states first. CTA buttons and search input can use a corresponding bounded rough outline only if wrappers preserve their native focus/label/form semantics and 44px mobile hit target; do not make every icon/button a separate observer by default. Keep the underlying CSS border as the no-JS fallback and existing `:focus-visible` ring above the decorative stroke. Restrict overlays to `.dashboard-theme[data-variant="sketch"]`; do not alter scene canvas elements or the default dashboard. Use `currentColor`/theme tokens for light and dark contrast, not hard-coded black/white assets. Preserve the preference key and local-only scope.

## Affected code and docs

- `src/frontend/src/components/dashboard/dashboard-shell.tsx`, `scene-list.tsx`, `folder-list.tsx` and dashboard empty/CTA surfaces: pass Sketch state or use a narrow dashboard context so only chosen surfaces render overlays.
- New local `SketchOutline` component and focused unit tests: deterministic path, zero-size guard, cleanup, no pointer events, no duplicate observers. `src/frontend/src/styles/dashboard.css`: overlay stacking, theme tokens, focus-ring layering and CSS fallback.
- `src/frontend/package.json` and root `src/package-lock.json`: declare exact Rough.js dependency. Verify the Excalidraw SDK upgrade separately, because its own dependency tree may change.
- After shipping: reconcile `docs/user/dashboard.md` (how to toggle and what changes), agent-readable dashboard reference or `llms.txt` if present, `docs/architecture/SDD.md` only if a lasting component boundary warrants it, changelog, backlog, validation and context. No API, database, authentication or deployment config change is intended.

## Verification and stop conditions

1. Unit-check stable seed/path for repeated dimensions, resize updates, observer cleanup and no body/content mutation. Build frontend and inspect bundle impact from importing Rough.js into the dashboard chunk.
2. Real-stack browser screenshots for desktop light/dark and 390px mobile. Visually compare stroke quality against the [current screenshots](../../verification/2026-12-05-dashboard-sketch-visual-review.md); require no clipped/misaligned edges or overflow at 320/390/1440px. Assert Virgil loads and the mobile scene Open action remains usable.
3. Keyboard and pointer checks: focus outline remains visible, decorative SVG is absent from accessibility tree and cannot intercept click, drag, text selection or menu actions. Check contrast in both themes and page redraw cost with many scene cards.
4. Production-origin canary and owner visual review before marking the Sketch row done. If resizing causes jank or layout shift, cap observers to cards and use an approved static border for secondary controls rather than reducing the requested rough effect on primary surfaces.

This is a user-facing visual change and direct dependency addition. Repository `AGENTS.md` Rule 6 requires approval of this specific design before product implementation. The isolated SVG spike is evidence for the choice, not approval or shipped behavior.
