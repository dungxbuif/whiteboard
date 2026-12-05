---
artifact_type: design_amendment
id: WB-EXCALIDRAW-SDK-NEXT-STAGED-WRITE
status: draft
owner: shared
updated: 2026-12-05
approval: pending
---

# Amend the pinned SDK rollout for native v2 writes

## Why the approved rollout must change

The [approved detail design](DETAIL_DESIGN.md) proposed a release A with the new editor but only old-format writes, then release B with new-format writes. [Local integration evidence](../../verification/2026-12-05-upstream-vendor-provenance.md) shows the new editor emits `created`, `baseFontSize`, `labelPosition`, new sticky/ER values, and `mode`/`fixedPoint` bindings. The old durable contract has `focus`/`gap` bindings. After a bound node moves, translating the new binding back to the old one cannot be claimed lossless. Stripping fields to make the old validator pass would violate the approved no-silent-down-conversion rule. The temporary dependency switch was reverted and normal builds pass again.

The pinned upstream [`restore.ts` binding repair at this exact commit](https://github.com/excalidraw/excalidraw/blob/4372494df0805507ec302026cdc69ae76b9304dc/packages/excalidraw/data/restore.ts#L356-L480) explicitly migrates legacy v1 arrow bindings **toward** v2 by deriving `mode` and `fixedPoint` from arrow endpoint geometry and the bound element. It does not use `focus`/`gap` as a reversible encoding or provide a reverse v2→v1 conversion. This supports a tested one-way scene migration, not a safe release A that writes v1 after editing with the new SDK. The visual before/after bound-arrow test below remains necessary because code inspection alone does not prove geometry parity for Whiteboard fixtures.

An [isolated pinned-source test](../../verification/2026-12-05-sdk-binding-migration-probe.md) confirms a small v1 bound arrow restores to `mode`/`fixedPoint` and discards `focus`/`gap`. When its target rectangle is omitted, upstream restore silently returns a null binding after logging an error. Therefore the A0/B migration must reject incomplete scene projections and compare every non-null source binding target with the migrated result before committing any v2 data. A generic schema pass alone does not catch a dropped binding.

A second [Whiteboard-generated scene probe](../../verification/2026-12-05-sdk-arrow-visual-migration.md) passed 1/1 against the pinned source: two legacy binding IDs survived, the initial straight arrow looked connected in both current and new SVG renders, and its endpoint followed a destination rectangle moved 80 px. This is a narrow positive fixture, not the required full visual corpus or a substitute for production-like migration rehearsal.

## Proposed contract and stages

1. **Dual-reader server release (A0):** Keep the published 0.18.1 browser and MCP renderer writing existing v1 scenes. Deploy strict v1/v2 scene validators in Go and Node, version-aware Yjs projection/restore, and storage of a top-level `nativeFormatVersion` discriminator: absent or `1` means existing v1; `2` means pinned-source native v2. No v2 scene may be written while any server reader cannot read v2. Reject unknown versions and malformed type-specific fields. Back up a production-like database for rehearsal.
2. **Read-only pinned-editor release (A1):** Update all browser and MCP render instances to the same verified eight-package source bundle and prove they read/export both formats. The server rejects *all* scene edits from this client build while the new-format write gate is off; show a clear maintenance/read-only state. Require a protocol capability on every browser, agent mutation and offline replay. Old clients are fenced from v2 scenes, including cached tabs; retain their local unsent recovery data and offer an explicit export, never silently drop it. This stage is deliberately read-only because the new editor cannot write v1 faithfully. It should be a short, announced cutover window after staging tests pass.
3. **Native-write release (B):** Enable v2 scene writes only after every reader/renderer is A1-capable and old clients are fenced. On first edit of a v1 scene, create a recovery checkpoint, convert the whole scene to typed v2 with the pinned editor's restore algorithm, validate binding geometry, then atomically commit the v2 scene and discriminator. Subsequent mutations must use v2 element schemas. `add_elements` keeps its tool name and scoped/idempotent receipt behavior but publishes versioned schema resources and rejects v1 elements in a v2 scene with a typed format error; the agent must read the scene format and construct the matching native elements. No mixed-format scene.
4. **Rollback:** Disable writes first, then return B to the A1 image, which reads/exports v2 and stays read-only while diagnosing. Never roll back to the pre-upgrade 0.18.1 browser or server after the first v2 write. Retain immutable v2-compatible images, backups and the first-v2-write timestamp. Rehearse A0→A1→B→A1 on restored production-like data with no scene/file loss.

## Required proof before any production tag

- Exact bundled tarball hashes, MIT notice, clean npm/Docker builds for all three images, font loading and bundle/RSS limits.
- Strict old and new fixtures: text, images, arrows, old/new bindings, frames, sticky notes, ER optional cardinalities, library import/duplicate, version restore, Yjs collaboration, exports and audit.
- Two browsers plus two keyed agents across migration, stale/offline client denial and explicit recovery export. A read-only A1 frontend must not accidentally mutate app state into scene storage.
- Preflight every v1 scene's binding target closure; after conversion require the same bound-arrow/target ID pairs or abort without writing v2. Visually compare old bound-arrow geometry before/after v1→v2 conversion and after moving nodes. A failed semantic comparison blocks B; do not coerce the value.
- Production-like migration/rollback rehearsal, health/readiness and immutable rollback target.

## Decision requested

Approve or revise this **new staged writer/maintenance-window contract** under repository `AGENTS.md` Rule 6. The prior approval covered the artifact source and original A/B scheme; it did not authorize a read-only cutover, a new scene discriminator, protocol fencing or first-edit migration. Until this amendment is approved, the pinned SDK remains vendored but unused by product manifests. `add_elements` on the current 0.18.1 editor remains independently testable and release-candidate ready.
