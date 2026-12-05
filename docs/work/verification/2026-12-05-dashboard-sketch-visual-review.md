# Sketch dashboard visual and mobile navigation review — 2026-12-05

Owner request: a selectable dashboard variant with the irregular Excalidraw hand-drawn font and stroke feel. Existing [dashboard guide](../../user/dashboard.md) describes the Virgil variant; [backlog](../BACKLOG.md) and [validation](../VALIDATION_MATRIX.md) keep production visual acceptance open.

Small task exemption: yes. Reason: focused test-only extension of an existing browser case, with no product implementation or contract change. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

## Observed current UI

On a disposable real stack, `dashboard-sketch.spec.ts` passed **1/1** in 34.1 seconds. Its captured desktop light/dark and 390×844 mobile screenshots were inspected: Virgil-like headings/body, dotted paper, irregular card radii and high-contrast controls are visible; dark mode retains legibility. The mobile screenshot ends partway through the scene card because the page has a scrollable area. This screenshot alone does not prove that its **Open** control is reachable. The currently styled borders are mainly CSS lines with irregular corners; this is a visual approximation, not native Excalidraw rough-stroke rendering.

## Focused verification plan

Extend the same disposable browser case to wait for `document.fonts.ready`, assert that a `Whiteboard Virgil` font face is loaded, scroll the mobile scene card's **Open** button into view, activate it and assert the canvas opens. Retain light/dark/mobile screenshots for manual review. This tests actual font delivery and mobile navigation, not a duplicate check of the `data-variant` attribute. If the control is unreachable, diagnose layout/scroll containment before any product fix. Product styling changes, if needed for a stronger rough-stroke look, require a specific Rule 6 design approval; the existing variant implementation is not altered by this review.

Public docs do not change for this test-only review. After the test, record result and remaining production/owner visual acceptance here.

## Result

`ACCESS_TEST_DATABASE_URL='postgres://test:test@127.0.0.1:55480/whiteboard_test?sslmode=disable' npx playwright test --config playwright.collab.config.ts dashboard-sketch.spec.ts --workers=1` from `src/frontend` passed **1/1 in 32.0 seconds** against an isolated disposable PostgreSQL 16 container; the harness removed its own schema and services, and the database container was stopped. The added assertions confirmed a loaded `Whiteboard Virgil` font face after `document.fonts.ready`, a reachable **Open** control below the mobile fold, navigation to the scene route and a visible Excalidraw canvas. No application source changed.

Captured review images: [light desktop](2026-12-05-dashboard-sketch-light.png), [dark desktop](2026-12-05-dashboard-sketch-dark.png), [mobile](2026-12-05-dashboard-sketch-mobile.png). They support local visual quality only. The actual CSS borders are mostly straight with uneven corner radii; a stronger hand-drawn stroke treatment, owner visual sign-off and production-origin canary remain open. The current test does not prove those.
