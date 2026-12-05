---
artifact_type: bug
id: WB-IMAGE-TAB-CLOSE
status: blocked
reproduction: reproduced
owner: shared
updated: 2026-12-05
---

# Interrupted image upload fails after tab-close recovery

Source: owner request for current Excalidraw+ functional parity, especially offline edit persistence. See [feature register](../../verification/2026-12-04-excalidraw-plus-parity.md), [backlog](../../BACKLOG.md), [validation matrix](../../VALIDATION_MATRIX.md), and [browser collaboration architecture](../../../architecture/BROWSER_COLLABORATION.md).

Proposed correction and decision gate: [detail design](DETAIL_DESIGN.md).

## Expected and actual

Expected: an editor's image Blob is retained in IndexedDB before a signed PUT. If that PUT is interrupted and the tab closes, reopening the same scene under the same principal should retry the Blob, commit the native image with its authorized asset reference, converge with concurrent owner edits and empty the local recovery queue after durable acknowledgement. If automatic replay is unsafe, the app must retain exact bytes and show explicit export recovery without sending an invalid update.

Actual: a disposable real-stack Playwright case held the first S3 PUT after one Blob was present in `OfflineStore`, aborted it, closed the editor tab, committed a separate owner rectangle, then reopened a new editor tab in the same browser context. Five diagnostic runs did not reach the expected `Saved` state. The fourth identified a missing Yjs struct client; the fifth found an unresolved delete set. The editor showed an `INVALID_UPDATE` alert. This is local fixture evidence, not yet a production observation.

## Reproduction and attempt log

- Test: `src/frontend/e2e/real-stack/recovery.spec.ts`, case `interrupted image PUT retains Blob across tab close and retries after reopen`.
- Command from `src/frontend`: `ACCESS_TEST_DATABASE_URL='postgres://test:test@127.0.0.1:55478/whiteboard_test?sslmode=disable' npm exec -- playwright test --config playwright.collab.config.ts e2e/real-stack/recovery.spec.ts --grep 'interrupted image PUT retains Blob'`, with disposable loopback PostgreSQL 16 and the harness's disposable S3/Go/collab/MCP/Vite stack. Credentials in this command are test-only.
- Run 1: red at `Saved` assertion after Blob count reached zero; UI showed `INVALID_UPDATE`.
- Run 2: red with Blob count still one after 30 seconds. No product code changed; test only added WebSocket error diagnostics.
- Run 3: red with explicit `INVALID_UPDATE: Unresolved update dependencies` from the collaboration socket after Blob count reached zero. No product code changed; test only added draft and control diagnostics.
- Run 4: red with the same rejection. A test-only WebSocket capture matched rejected request ID `eac32d67-2dcf-46a7-8fb8-d99a3c504369` to an update from client `1768653046` (clocks 0–19). Replaying that frame on the durable DB document produced `pendingStructs.missing = {1813400963: 0}` and `pendingDs = true`. The durable state vector contained only clients `880413325` and `3328790698`; the preceding accepted frame came from `880413325`. The rejected frame contains no structs from client `1813400963`, so it depends on history absent from both the server and the attempted write. One Blob remained in this run. These numbers are disposable fixture client IDs, not stable identifiers or production data.
- Run 5: red again, with `INVALID_UPDATE: Unresolved update dependencies` while one Blob remained. The closed tab's latest scoped snapshot contained struct client `64589410`. The rejected frame carried structs from client `2426111942`; the durable vector contained clients `2924762628` and `3125645121`. Applying the rejected frame to the durable candidate yielded `pendingStructs.missing = null` but `pendingDs = true`; the preceding accepted frame from `3125645121` had neither unresolved condition. The exact delete-set target client was not logged. Playwright's retained trace does not contain the binary WebSocket frame for later decoding. These IDs are disposable and have no production meaning. Command from `src/frontend`: `ACCESS_TEST_DATABASE_URL='postgres://test:test@127.0.0.1:55478/whiteboard_test?sslmode=disable' npx playwright test --config playwright.collab.config.ts recovery.spec.ts --grep 'interrupted image PUT retains Blob' --workers=1`; 1/1 failed as expected. The temporary PostgreSQL container was removed and `test.fixme` restored.
- The earlier, separate native-shape tab-close recovery case passed 1/1 against the same fixture. This contrast isolates the failure to the image recovery path rather than session reuse or IndexedDB generally.
- A deterministic, test-only adapter probe in `src/frontend/src/collab/excalidraw-adapter.test.ts` passed 1/1. It fixes client IDs so a cached image map from a closed tab wins over a lower-ID map created by authoritative rebase. A subsequent image-field edit yields an outgoing update that leaves `pendingStructs.missing` for the closed tab's client when applied to the server document. This proves the proposed Yjs mechanism is possible in this exact adapter; it does not alone prove which image callback caused the live fixture's reference.
- A transport-level red regression in `src/frontend/src/collab/transport.test.ts` now exercises the actual queue/sync/rebase/ACK flow with fixed Yjs client IDs. The first causal rebase frame applies cleanly and receives ACK; the next image-field frame leaves `pendingStructs.missing = {4294967294: 0}` on the server candidate. The red test is marked `it.fails` until implementation so the surrounding unit suite can run without masking this known defect. This confirms the stale-map mechanism in the actual transport path; the real-stack fixture's closed-tab client ID has not yet been captured directly.

## Investigation so far

`src/collab/src/document.ts` throws `Unresolved update dependencies` when a candidate Yjs document has `pendingStructs` or `pendingDs` at materialization. `src/frontend/src/collab/transport.ts` replays local updates and rebases safe intents after server sync. The fourth run proves one rejected image write referenced a missing struct client at clock zero. The fifth had a pending delete set without a missing struct map. The isolated probe demonstrates one possible mechanism: the transport applies durable server/rebase updates onto an adapter still containing a cached, unacknowledged Y.Map; if that old map wins the Yjs map-key conflict, a later edit can reference unsent history. The actual fifth-run delete-set target and origin remain unproven.

A separate recovery-byte loss mechanism **is confirmed by code inspection**. In `src/frontend/src/collab/transport.ts`, `flush()` returns after placing a frame on the socket; the `ack` handler later removes the pending update. In `src/frontend/src/components/whiteboard/excalidraw-wrapper.tsx`, `retryUploads()` awaits `flush()` and then invokes `offlineStore.completeImageDraft()`, which deletes the image Blob and draft. Thus a successful socket send can delete the only upload-retry bytes before the server has accepted the scene update. This matches the run in which Blob count became zero before `INVALID_UPDATE`; it does not by itself explain why the Yjs update had unresolved dependencies. The run retaining one Blob shows timing can also prevent cleanup.

Next investigation: identify the exact cached map/closed-tab client in the real fixture, then validate a design that moves post-sync editing onto a causally complete document and gates Blob cleanup on scene-commit acknowledgement. `flush()` alone is insufficient. Preserve the existing `pendingBaseline` safety rule and do not clear Blob recovery on an uncertain write.

Diagnostic-only test instrumentation plan: intercept the reopened page's outgoing collaboration update bytes, reconstruct the server document from its disposable database snapshot and update log after rejection, and record only client clocks and pending dependency metadata. No product code, protocol, persisted schema, or user-facing behavior changes. Small task exemption: yes. Reason: local test diagnostics for an already reproduced failure. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

The final test-only diagnostic read the newest scoped `OfflineStore` snapshot before tab close and listed its struct client IDs beside the rejected update diagnostics. It found `pendingDs` rather than `pendingStructs.missing`, so it did not establish the direct closed-tab origin. Per repository Rule 10's five-cycle guard, stop further fix/test runs on this bug. Required review: approve or revise the [fresh-document and ACK-gated cleanup design](DETAIL_DESIGN.md), and attribute the delete-set target before changing product code. No scene or personal data was logged, only ephemeral client IDs and clocks.

The transport-level red regression has been added under the same small test-only exemption. It must be switched from `it.fails` to an ordinary passing test during the approved fix. No implementation or user-facing behavior change was authorized by this test.

## Impact and verification gate

Affected flow is browser image draft → IndexedDB Blob → signed S3 PUT → Yjs candidate → collaboration durable writer. No API/schema/runtime change has been proposed. A correction needs a confirmed single root cause, a failing regression that reaches the same boundary, review of image move/reopen and concurrent-field paths, then a green local real-stack test and surrounding unit/build gates. Reconcile human and agent-readable image/recovery docs only against verified final behavior. Production-origin interrupted-upload acceptance remains open.

No product fix has been attempted. This bug is not a claim that ordinary image upload or the existing shape recovery path is broken.
