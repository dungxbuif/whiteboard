---
artifact_type: bug
id: WB-PRESENTATION-SPACE
status: in_review
owner: shared
updated: 2026-12-05
---

# Space activates the focused presentation control

Source: independent agent review of the [frame-slide acceptance](../../verification/2026-12-04-whiteboard-goal-audit.md). Linked [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), [user guide](../../../user/live-presentation.md), and [unreleased changelog](../../../releases/CHANGELOG.md).

## Expected and observed

With presentation mode open and a visible button focused, Space should activate that button according to its native keyboard behavior. In `excalidraw-wrapper.tsx`, the capture-phase `window` keydown handler excludes text inputs but intercepts Space for every other target. It calls `preventDefault()` and advances the active slide before the focused button can handle Space. This affects slide selection, reorder and Exit. Arrow keys and Space on a noninteractive canvas target should still navigate slides; Escape should still exit.

## Root cause and hypothesis

The presentation shortcut predicate tests only key value and presentation state, not whether the event originated in an interactive control. The listener runs in capture phase, so `preventDefault()` cancels the button's native keyboard click. This is a deterministic UI bug independent of the durable scene writer.

## Plan and proof

1. Add a browser regression: focus a slide button, press Space and assert that its native action runs; focus Exit, press Space and assert presentation exits. Also verify Space on the canvas advances.
2. Run the regression red, then exempt interactive targets from presentation navigation while retaining canvas shortcuts.
3. Run the regression green plus focused presentation unit/browser checks. Reconcile this note, validation matrix and changelog. Production canary remains separate.

Small task exemption: yes
Reason: restore native keyboard activation inside the already approved presentation contract; no new shortcut, API, schema or authority behavior.
Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no

## Red proof — 2026-12-05

The isolated real-stack mobile frame spec was extended to press Space on a focused slide button and focused Exit button while retaining canvas Space navigation. It failed before implementation: after Space on “Slide 1: Opening”, the presentation remained at `2 / 2` instead of moving to `1 / 2`. The failure was in `frame-slides.spec.ts:140` with the current capture handler; the Exit assertion had not yet run. Disposable PostgreSQL and object storage were used, without production data.

## Green proof and change

The first correction left Space/arrow activation to focused interactive controls, including native buttons, links, summary elements and control roles; `SELECT` joined the input exclusion. The isolated mobile real-stack spec passed **1/1** for canvas Space and focused buttons, but a later hosted-audience test exposed the focused-button ArrowRight regression below.

## Focused-button arrow regression — 2026-12-05

Extending the hosted-audience browser test exposed a regression from the broad interactive-target exemption: after the host clicked **Lock view**, that button retained focus, and `ArrowRight` no longer advanced from slide 1 to slide 2. Native buttons need Space for activation; they do not consume ArrowRight as their ordinary click shortcut. Narrow the exemption so Space stays with buttons/links/summary and control roles, while slide arrows continue on those simple controls. Preserve arrow handling in composite menu/list option roles. Rerun both the hosted frame case and mobile Space case. This is the same small shortcut bug, with no API/schema/security/runtime impact.

The host ArrowRight failure was observed red in the isolated browser test (`1 / 2` instead of `2 / 2`). After narrowing the capture condition, the hosted-audience and mobile Space browser cases passed **2/2** together. Focused presentation unit tests passed **7/7** and `npm run build` passed. The host case also checked rendered audience camera restoration after wheel and middle-button pan. Production keyboard and physical-device acceptance remain open.

## Isolated GitLab-main branch — 2026-12-05

The focused keyboard change was extracted from the mixed local worktree into [`feature/wb-presentation-space`](https://gitlab.dungxbuif.com/homelab/devtool/-/merge_requests/3), a draft MR targeting active GitLab `main`. Its browser regression drew two native frames, reloaded the durable scene, and checked focused slide Space, focused slide ArrowRight, canvas ArrowLeft/Space and focused Exit Space. It failed on focused slide Space before the fix (`aria-current` stayed unset), then passed **1/1** after the keyboard predicate changed. A first post-fix attempt reached the later canvas check but clicked Excalidraw's covered static canvas; targeting the interactive canvas corrected the test locator. The isolated branch also passed focused presentation controls **5/5** and the frontend production build. These results are separate from the earlier mixed-worktree 2/2 and 7/7 evidence. The temporary PostgreSQL container and Playwright result files were removed; no production rollout or canary ran. Human user docs and changelog were reconciled in the code MR; this browser shortcut has no agent-readable MCP contract change.
