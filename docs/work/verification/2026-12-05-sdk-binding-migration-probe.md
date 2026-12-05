# Pinned SDK legacy binding migration probe — 2026-12-05

Scope: isolated test against Excalidraw source commit `4372494df0805507ec302026cdc69ae76b9304dc` in `/tmp/whiteboard-excalidraw-4372494d`. No Whiteboard product package, scene, schema, runtime, or deployment is changed. This supports the [staged-write amendment](../tickets/WB-EXCALIDRAW-SDK-NEXT/STAGED_WRITE_AMENDMENT.md), which still requires Rule 6 approval.

Small task exemption: yes. Reason: read-only compatibility investigation using a disposable upstream test fixture. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

Plan: create one rectangle plus a simple bound arrow encoded with legacy `elementId`/`focus`/`gap` binding fields. Call the pinned source's `restoreElements`, then assert that the restored arrow carries `mode`/`fixedPoint` and no legacy fields while preserving the target ID. Repeat with the bound rectangle absent to observe whether the SDK retains or drops the unresolved binding. Run only this new upstream test with the checkout's exact pnpm toolchain, record the command and result, then delete the disposable test file. This proves parser behavior for two small fixtures; it does not prove visual fidelity, move behavior, full scene migration, or reversibility.

## Result and reproduction

The [two-case fixture](fixtures/sdk-legacy-binding-probe.test.ts) was copied into the pinned checkout at `packages/excalidraw/tests/data/whiteboard-legacy-binding-probe.test.ts`, then run at that checkout root with `npx --yes pnpm@11.28.12 exec vitest run packages/excalidraw/tests/data/whiteboard-legacy-binding-probe.test.ts`. Result: **2/2 passed** in 2.45 seconds, using upstream Vitest 3.0.6. The temporary test file was removed after the run; the source checkout otherwise remained intact.

With the rectangle present, `restoreElements` preserved the target ID and returned `mode` plus a two-coordinate `fixedPoint`; legacy `focus` and `gap` were absent. With the rectangle missing, the returned `endBinding` was `null` and upstream logged `Could not repair binding...`. This is a concrete data-loss risk if a server migrates an incomplete projection without validating binding targets first. It supports a fail-closed whole-scene preflight and post-migration binding-ID comparison in the proposed rollout. It does **not** prove the old arrow's appearance or movement behavior survives, and it does not establish a reversible v2-to-v1 mapping.

No public docs changed: this is a compatibility investigation, and the installed Whiteboard editor remains 0.18.1.
